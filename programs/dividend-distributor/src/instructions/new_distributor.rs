use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::constants::*;
use crate::errors::DividendError;
use crate::state::{DividendConfig, DividendDistributor, DD_CONFIG_SEED};

#[derive(Accounts)]
#[instruction(root: [u8; 32], max_total_claim: u64, max_num_nodes: u64, round: u8, year: u16)]
pub struct NewDistributor<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [DD_CONFIG_SEED],
        bump = config.bump,
        constraint = config.admin == admin.key() @ DividendError::Unauthorized,
    )]
    pub config: Account<'info, DividendConfig>,

    /// CHECK: Creator wallet stored for reclaim
    pub creator_wallet: UncheckedAccount<'info>,

    /// CHECK: Creator share token mint (Token-2022), only pubkey used for PDA seed
    pub creator_mint: UncheckedAccount<'info>,

    /// USDC mint
    pub usdc_mint: Account<'info, Mint>,

    #[account(
        init,
        payer = admin,
        space = DividendDistributor::LEN,
        seeds = [
            DISTRIBUTOR_SEED,
            creator_mint.key().as_ref(),
            &[round],
            &year.to_le_bytes(),
        ],
        bump,
    )]
    pub distributor: Account<'info, DividendDistributor>,

    pub system_program: Program<'info, System>,
}

#[allow(clippy::too_many_arguments)]
pub fn handler(
    ctx: Context<NewDistributor>,
    root: [u8; 32],
    max_total_claim: u64,
    max_num_nodes: u64,
    round: u8,
    year: u16,
    period_start: i64,
    period_end: i64,
    verified_revenue_usdc: u64,
    payout_pct: u8,
    funding_source: u8,
) -> Result<()> {
    let distributor = &mut ctx.accounts.distributor;

    distributor.mint = ctx.accounts.usdc_mint.key();
    distributor.merkle_root = root;
    distributor.max_total_claim = max_total_claim;
    distributor.max_num_nodes = max_num_nodes;
    distributor.total_amount_claimed = 0;
    distributor.num_nodes_claimed = 0;

    distributor.creator_mint = ctx.accounts.creator_mint.key();
    distributor.creator_wallet = ctx.accounts.creator_wallet.key();
    distributor.claim_start = 0; // Set when funded
    distributor.claim_end = 0;   // Set when funded
    distributor.round = round;
    distributor.year = year;
    distributor.period_start = period_start;
    distributor.period_end = period_end;
    distributor.verified_revenue_usdc = verified_revenue_usdc;
    distributor.payout_pct = payout_pct;
    distributor.is_funded = false;
    distributor.bump = ctx.bumps.distributor;
    distributor.funding_source = funding_source;

    msg!(
        "Dividend distributor created for Q{}/{} — {} USDC total payout",
        round,
        year,
        max_total_claim
    );

    Ok(())
}
