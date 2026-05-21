use anchor_lang::prelude::*;
use anchor_spl::token::TokenAccount;

use crate::constants::*;
use crate::errors::DividendError;
use crate::state::DividendDistributor;

/// Flips a default-funded (wSOL) distributor to claimable once its vault holds
/// >= max_total_claim. The default path funds the vault by a creator-market-v2
/// `sweep_default_to_distributor` (which moves escrow SOL → wSOL ATA + sync_native),
/// then anyone may call this to open the claim window. The creator-USDC path keeps
/// using `fund_distributor` (untouched).
#[derive(Accounts)]
pub struct MarkFunded<'info> {
    pub caller: Signer<'info>,

    #[account(
        mut,
        constraint = !distributor.is_funded @ DividendError::AlreadyFunded,
        constraint = distributor.funding_source == 1 @ DividendError::WrongFundingSource,
    )]
    pub distributor: Account<'info, DividendDistributor>,

    /// The distributor's payout vault (ATA of the distributor PDA for distributor.mint = wSOL).
    #[account(
        constraint = vault.mint == distributor.mint @ DividendError::OwnerMismatch,
        constraint = vault.owner == distributor.key() @ DividendError::OwnerMismatch,
    )]
    pub vault: Account<'info, TokenAccount>,
}

pub fn handler(ctx: Context<MarkFunded>) -> Result<()> {
    let clock = Clock::get()?;
    let vault_amount = ctx.accounts.vault.amount;

    let d = &mut ctx.accounts.distributor;
    require!(vault_amount >= d.max_total_claim, DividendError::VaultUnderfunded);

    d.is_funded = true;
    d.claim_start = clock.unix_timestamp;
    d.claim_end = clock
        .unix_timestamp
        .checked_add(CLAIM_WINDOW_SECONDS)
        .ok_or(DividendError::MathOverflow)?;

    msg!(
        "Default distributor marked funded — vault {} >= max {}. Claim window: {} -> {}",
        vault_amount,
        d.max_total_claim,
        d.claim_start,
        d.claim_end
    );

    Ok(())
}
