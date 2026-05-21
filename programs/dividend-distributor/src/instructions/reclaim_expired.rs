use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::DividendError;
use crate::state::DividendDistributor;

#[derive(Accounts)]
pub struct ReclaimExpired<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        mut,
        constraint = distributor.creator_wallet == creator.key() @ DividendError::Unauthorized,
        // Default-funded (SOL) distributors must NOT be reclaimable by the creator —
        // their unclaimed remainder forfeits and stays locked. (New-Distribution Finding A.)
        constraint = distributor.funding_source == 0 @ DividendError::Unauthorized,
        close = creator,
    )]
    pub distributor: Account<'info, DividendDistributor>,

    #[account(mut)]
    pub vault_usdc_ata: Account<'info, TokenAccount>,

    #[account(
        mut,
        constraint = creator_usdc_ata.owner == creator.key() @ DividendError::OwnerMismatch,
    )]
    pub creator_usdc_ata: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<ReclaimExpired>) -> Result<()> {
    let distributor = &ctx.accounts.distributor;
    let clock = Clock::get()?;

    require!(
        clock.unix_timestamp > distributor.claim_end,
        DividendError::ClaimWindowNotExpired
    );

    let remaining = distributor
        .max_total_claim
        .checked_sub(distributor.total_amount_claimed)
        .ok_or(DividendError::MathOverflow)?;

    if remaining > 0 {
        let year_bytes = distributor.year.to_le_bytes();
        let seeds = &[
            DISTRIBUTOR_SEED,
            distributor.creator_mint.as_ref(),
            &[distributor.round],
            year_bytes.as_ref(),
            &[distributor.bump],
        ];

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.vault_usdc_ata.to_account_info(),
                    to: ctx.accounts.creator_usdc_ata.to_account_info(),
                    authority: ctx.accounts.distributor.to_account_info(),
                },
            )
            .with_signer(&[seeds]),
            remaining,
        )?;
    }

    msg!(
        "Reclaimed {} unclaimed USDC back to creator {}",
        remaining,
        ctx.accounts.creator.key()
    );

    Ok(())
}
