use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::errors::DividendError;
use crate::state::{DividendConfig, DividendDistributor, DD_CONFIG_SEED};

/// Repurposes an existing UNFUNDED, creator-USDC distributor (one that was `/prepared`
/// but the creator never funded) into a default-funded wSOL distributor — at the SAME
/// canonical PDA. This is the Finding-1 fix sub-case (b): it avoids the
/// `AccountAlreadyInitialized` collision that `new_distributor` would hit on a PDA that
/// already exists. `claim`/`reclaim` stay unchanged (canonical seed preserved).
#[derive(Accounts)]
pub struct RepurposeToDefault<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [DD_CONFIG_SEED],
        bump = config.bump,
        constraint = config.admin == admin.key() @ DividendError::Unauthorized,
    )]
    pub config: Account<'info, DividendConfig>,

    #[account(
        mut,
        // Can only repurpose an unfunded, creator-USDC distributor.
        constraint = !distributor.is_funded @ DividendError::AlreadyFunded,
        constraint = distributor.funding_source == 0 @ DividendError::WrongFundingSource,
    )]
    pub distributor: Account<'info, DividendDistributor>,

    /// New payout mint (wSOL) — the distributor switches from USDC to this.
    pub new_mint: Account<'info, Mint>,
}

pub fn handler(
    ctx: Context<RepurposeToDefault>,
    new_root: [u8; 32],
    new_max: u64,
    new_max_nodes: u64,
) -> Result<()> {
    let d = &mut ctx.accounts.distributor;

    d.mint = ctx.accounts.new_mint.key();
    d.merkle_root = new_root;
    d.max_total_claim = new_max;
    d.max_num_nodes = new_max_nodes;
    d.total_amount_claimed = 0;
    d.num_nodes_claimed = 0;
    d.is_funded = false;
    d.claim_start = 0;
    d.claim_end = 0;
    d.funding_source = 1;

    msg!(
        "Distributor repurposed to default (wSOL) for Q{}/{} — new max {} lamports, {} nodes",
        d.round,
        d.year,
        new_max,
        new_max_nodes
    );

    Ok(())
}
