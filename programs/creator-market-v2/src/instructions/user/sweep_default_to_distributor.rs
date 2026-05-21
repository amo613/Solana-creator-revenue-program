use anchor_lang::prelude::*;
use anchor_spl::token::{sync_native, SyncNative, Token, TokenAccount};

use dividend_distributor::constants::DISTRIBUTOR_SEED;
use dividend_distributor::state::DividendDistributor;

use crate::constants::*;
use crate::errors::MarketError;
use crate::state::{GlobalConfig, PoolState};
use crate::utils::transfer::sol_transfer_with_signer;

/// Default path (Default-Pay): move the creator's held fee escrow (+ one IPO-retention tranche)
/// into the default distributor's wSOL vault, then sync_native so it becomes claimable wSOL.
///
/// Idempotent by construction (no replay-marker account): the amount moved is capped to
/// `max_total_claim − vault.amount` (top-up). A second call sees `need == 0` and is a no-op,
/// so escrow/retained are never double-drained. The fee-escrow part is also self-zeroing.
#[derive(Accounts)]
#[instruction(round: u8, year: u16)]
pub struct SweepDefaultToDistributor<'info> {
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

    /// The default (wSOL) distributor for (mint, round, year). Anti-seizure: must be a default
    /// distributor (funding_source == 1) — never a creator-funded USDC one. Owner checked by Anchor.
    #[account(
        seeds = [DISTRIBUTOR_SEED, pool_state.mint.as_ref(), &[round], &year.to_le_bytes()],
        bump = distributor.bump,
        seeds::program = dividend_distributor::ID,
        constraint = distributor.funding_source == 1 @ MarketError::NotDefaultDistributor,
    )]
    pub distributor: Account<'info, DividendDistributor>,

    /// The distributor's wSOL vault (ATA of distributor PDA for distributor.mint = wSOL).
    /// Constrained so the swept SOL can only land in the distributor's own vault.
    #[account(
        mut,
        constraint = vault_wsol_ata.owner == distributor.key() @ MarketError::InvalidTokenAccount,
        constraint = vault_wsol_ata.mint == distributor.mint @ MarketError::InvalidTokenAccount,
    )]
    pub vault_wsol_ata: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<SweepDefaultToDistributor>,
    round: u8,
    _year: u16,
    tranche_lamports: u64,
) -> Result<()> {
    let mint_key = ctx.accounts.pool_state.mint;
    let pool_bump = ctx.accounts.pool_state.bump;

    let max_total = ctx.accounts.distributor.max_total_claim;
    let vault_amount = ctx.accounts.vault_wsol_ata.amount;
    let need = max_total.saturating_sub(vault_amount);

    // Idempotent: vault already topped up to max_total_claim → nothing to do.
    if need == 0 {
        return Ok(());
    }

    let escrow = ctx.accounts.pool_state.creator_fee_escrow_lamports;
    let retained = ctx.accounts.pool_state.retained_ipo_lamports;

    let from_escrow = escrow.min(need);
    let remaining_need = need.checked_sub(from_escrow).ok_or(MarketError::MathOverflow)?;
    let retained_cap = tranche_lamports.min(retained);
    let from_retained = remaining_need.min(retained_cap);
    let to_move = from_escrow
        .checked_add(from_retained)
        .ok_or(MarketError::MathOverflow)?;
    require!(to_move > 0, MarketError::NothingToRelease);

    // Fund the vault, then sync_native so its token `amount` reflects the lamports.
    //
    // A program may not credit lamports to an account it doesn't own and then make a CPI — the
    // runtime rejects that at the CPI boundary (the UnbalancedInstruction we hit). So order matters:
    //   1. The admin (caller — system-owned and a signer) fronts the SOL into the vault via a
    //      System-Program transfer, then sync_native. Both CPIs run while caller is untouched → legal.
    //   2. Reimburse the admin from pool_state by direct manipulation AFTER all CPIs — nothing
    //      follows, so it's only checked at instruction exit, exactly how sell.rs pays out SOL.
    // The admin nets zero; the whole instruction is atomic.
    let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];
    anchor_lang::system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.to_account_info(),
            anchor_lang::system_program::Transfer {
                from: ctx.accounts.caller.to_account_info(),
                to: ctx.accounts.vault_wsol_ata.to_account_info(),
            },
        ),
        to_move,
    )?;
    sync_native(CpiContext::new(
        ctx.accounts.token_program.to_account_info(),
        SyncNative {
            account: ctx.accounts.vault_wsol_ata.to_account_info(),
        },
    ))?;
    sol_transfer_with_signer(
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.caller.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        pool_seeds,
        to_move,
    )?;

    let pool = &mut ctx.accounts.pool_state;
    pool.creator_fee_escrow_lamports = escrow
        .checked_sub(from_escrow)
        .ok_or(MarketError::MathOverflow)?;
    pool.retained_ipo_lamports = retained
        .checked_sub(from_retained)
        .ok_or(MarketError::MathOverflow)?;

    msg!(
        "Swept {} lamports (escrow {} + retained {}) to default distributor vault for round {}",
        to_move,
        from_escrow,
        from_retained,
        round
    );

    Ok(())
}
