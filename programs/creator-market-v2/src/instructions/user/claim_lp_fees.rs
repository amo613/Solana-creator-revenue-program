use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::LpFeeClaimEvent;
use crate::state::{GlobalConfig, LpNftPosition, PoolState};
use crate::utils::lp_math::calc_pending_fees;
use crate::utils::transfer::sol_transfer_with_signer;

#[derive(Accounts)]
pub struct ClaimLpFees<'info> {
    #[account(mut)]
    pub claimant: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = !global_config.paused @ MarketError::PlatformPaused,
    )]
    pub global_config: Box<Account<'info, GlobalConfig>>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
        constraint = pool_state.amm_live @ MarketError::AmmNotLive,
    )]
    pub pool_state: Box<Account<'info, PoolState>>,

    #[account(
        mut,
        seeds = [LP_NFT_POSITION_SEED, lp_nft_position.nft_mint.as_ref()],
        bump = lp_nft_position.bump,
        constraint = lp_nft_position.pool_state == pool_state.key() @ MarketError::LpVaultPoolMismatch,
    )]
    pub lp_nft_position: Box<Account<'info, LpNftPosition>>,

    /// CHECK: Claimant's ATA for the LP NFT — balance verified in handler to prove ownership
    #[account(
        constraint = claimant_nft_ata.key() == anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &claimant.key(),
            &lp_nft_position.nft_mint,
            &spl_token_2022::ID,
        ) @ MarketError::LpNotNftOwner,
    )]
    pub claimant_nft_ata: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<ClaimLpFees>) -> Result<()> {
    let clock = Clock::get()?;

    // Verify claimant holds the LP NFT (raw Token-2022 account: amount at offset 64)
    {
        let ata_data = ctx.accounts.claimant_nft_ata.data.borrow();
        require!(ata_data.len() >= 72, MarketError::InvalidTokenAccount);
        let balance = u64::from_le_bytes(
            ata_data[64..72]
                .try_into()
                .map_err(|_| MarketError::MathOverflow)?,
        );
        require!(balance >= 1, MarketError::LpNotNftOwner);
    }

    let current_acc = ctx.accounts.pool_state.reward_per_weight_acc;
    let checkpoint = ctx.accounts.lp_nft_position.reward_checkpoint;
    let fixed_weight = ctx.accounts.lp_nft_position.fixed_weight;

    let pending = calc_pending_fees(fixed_weight, current_acc, checkpoint)?;
    require!(pending > 0, MarketError::LpNoFeesToClaim);

    let mint_key = ctx.accounts.pool_state.mint;
    let pool_bump = ctx.accounts.pool_state.bump;
    let nft_mint_key = ctx.accounts.lp_nft_position.nft_mint;
    let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];

    // Transfer pending SOL from pool_state PDA to claimant
    sol_transfer_with_signer(
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.claimant.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        pool_seeds,
        pending,
    )?;

    // Update pool and position state
    let old_lp_fees = ctx.accounts.pool_state.lp_fees_claimable;
    ctx.accounts.pool_state.lp_fees_claimable = old_lp_fees
        .checked_sub(pending)
        .ok_or(MarketError::MathOverflow)?;

    let pos = &mut ctx.accounts.lp_nft_position;
    pos.reward_checkpoint = current_acc;
    pos.fees_claimed = pos.fees_claimed
        .checked_add(pending)
        .ok_or(MarketError::MathOverflow)?;

    emit!(LpFeeClaimEvent {
        claimant: ctx.accounts.claimant.key(),
        mint: mint_key,
        nft_mint: nft_mint_key,
        amount: pending,
        timestamp: clock.unix_timestamp,
    });

    Ok(())
}
