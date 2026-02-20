use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::DividendError;
use crate::state::DividendDistributor;

#[derive(Accounts)]
pub struct FundDistributor<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        mut,
        constraint = distributor.creator_wallet == creator.key() @ DividendError::Unauthorized,
        constraint = !distributor.is_funded @ DividendError::AlreadyFunded,
    )]
    pub distributor: Account<'info, DividendDistributor>,

    #[account(
        mut,
        constraint = creator_usdc_ata.owner == creator.key() @ DividendError::OwnerMismatch,
    )]
    pub creator_usdc_ata: Account<'info, TokenAccount>,

    #[account(mut)]
    pub vault_usdc_ata: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<FundDistributor>) -> Result<()> {
    let distributor = &mut ctx.accounts.distributor;
    let clock = Clock::get()?;

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.creator_usdc_ata.to_account_info(),
                to: ctx.accounts.vault_usdc_ata.to_account_info(),
                authority: ctx.accounts.creator.to_account_info(),
            },
        ),
        distributor.max_total_claim,
    )?;

    distributor.is_funded = true;
    distributor.claim_start = clock.unix_timestamp;
    distributor.claim_end = clock
        .unix_timestamp
        .checked_add(CLAIM_WINDOW_SECONDS)
        .ok_or(DividendError::MathOverflow)?;

    msg!(
        "Distributor funded with {} USDC. Claim window: {} -> {}",
        distributor.max_total_claim,
        distributor.claim_start,
        distributor.claim_end
    );

    Ok(())
}
