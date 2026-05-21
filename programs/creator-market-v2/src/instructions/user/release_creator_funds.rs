use anchor_lang::prelude::*;

use dividend_distributor::constants::DISTRIBUTOR_SEED;
use dividend_distributor::state::DividendDistributor;

use crate::constants::*;
use crate::errors::MarketError;
use crate::state::{CreatorReleaseRecord, GlobalConfig, PoolState};
use crate::utils::transfer::sol_transfer_with_signer;

/// Normal path (A2 + A4): once the creator funds a USDC dividend for (round, year), release
/// their held trading-fee escrow (all of it) plus one IPO-retention tranche to their wallet.
/// Gated on a funded, creator-USDC distributor; replay-protected per (round, year).
#[derive(Accounts)]
#[instruction(round: u8, year: u16)]
pub struct ReleaseCreatorFunds<'info> {
    #[account(mut)]
    pub caller: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = global_config.admin == caller.key() @ MarketError::NotAuthorized,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
    )]
    pub pool_state: Account<'info, PoolState>,

    /// CHECK: creator wallet — must match pool_state; receives the released SOL.
    #[account(
        mut,
        constraint = creator_wallet.key() == pool_state.creator_wallet @ MarketError::NotAuthorized,
    )]
    pub creator_wallet: UncheckedAccount<'info>,

    /// A4 gate: the creator must have funded a USDC dividend for (round, year).
    /// Owner checked by Anchor; seeds pin it to this mint/round/year.
    #[account(
        seeds = [DISTRIBUTOR_SEED, pool_state.mint.as_ref(), &[round], &year.to_le_bytes()],
        bump = distributor.bump,
        seeds::program = dividend_distributor::ID,
        constraint = distributor.is_funded @ MarketError::DividendNotFunded,
        constraint = distributor.funding_source == 0 @ MarketError::DividendNotFunded,
    )]
    pub distributor: Account<'info, DividendDistributor>,

    /// Replay protection per (round, year). init fails if already released for this round.
    #[account(
        init,
        payer = caller,
        space = CreatorReleaseRecord::LEN,
        seeds = [CREATOR_RELEASE_SEED, pool_state.mint.as_ref(), &[round], &year.to_le_bytes()],
        bump,
    )]
    pub release_record: Account<'info, CreatorReleaseRecord>,

    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<ReleaseCreatorFunds>,
    round: u8,
    year: u16,
    tranche_lamports: u64,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let mint_key = ctx.accounts.pool_state.mint;
    let pool_bump = ctx.accounts.pool_state.bump;
    let pool_key = ctx.accounts.pool_state.key();

    let fee_amount = ctx.accounts.pool_state.creator_fee_escrow_lamports;
    let retained_avail = ctx.accounts.pool_state.retained_ipo_lamports;
    let retained_amount = tranche_lamports.min(retained_avail);
    let total = fee_amount
        .checked_add(retained_amount)
        .ok_or(MarketError::MathOverflow)?;
    require!(total > 0, MarketError::NothingToRelease);

    let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];
    sol_transfer_with_signer(
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.creator_wallet.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        pool_seeds,
        total,
    )?;

    let pool = &mut ctx.accounts.pool_state;
    pool.creator_fee_escrow_lamports = 0;
    pool.retained_ipo_lamports = retained_avail
        .checked_sub(retained_amount)
        .ok_or(MarketError::MathOverflow)?;

    let rec = &mut ctx.accounts.release_record;
    rec.pool_state = pool_key;
    rec.round = round;
    rec.year = year;
    rec.released_at = now;
    rec.fee_amount = fee_amount;
    rec.retained_amount = retained_amount;
    rec.bump = ctx.bumps.release_record;

    msg!(
        "Released {} lamports to creator (fee {} + retained {}) for round {}/{}",
        total,
        fee_amount,
        retained_amount,
        round,
        year
    );

    Ok(())
}
