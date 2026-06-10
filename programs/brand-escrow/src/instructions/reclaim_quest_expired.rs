use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::QuestReclaimEvent;
use crate::state::{Campaign, EscrowConfig, QuestDistributor};

#[derive(Accounts)]
pub struct ReclaimQuestExpired<'info> {
    /// BRAND-signed (L12): after the claim window, the unclaimed remainder goes
    /// back to the brand — never forfeits to the treasury. NOT paused-gated.
    pub brand: Signer<'info>,

    #[account(
        seeds = [ESCROW_CONFIG_SEED],
        bump = escrow_config.bump,
    )]
    pub escrow_config: Box<Account<'info, EscrowConfig>>,

    #[account(
        mut,
        seeds = [
            CAMPAIGN_SEED,
            campaign.brand.as_ref(),
            &campaign.index.to_le_bytes(),
        ],
        bump = campaign.bump,
        constraint = campaign.brand == brand.key() @ EscrowError::Unauthorized,
    )]
    pub campaign: Box<Account<'info, Campaign>>,

    #[account(
        seeds = [QUEST_SEED, campaign.key().as_ref()],
        bump = quest_distributor.bump,
        constraint = quest_distributor.campaign == campaign.key() @ EscrowError::Unauthorized,
    )]
    pub quest_distributor: Box<Account<'info, QuestDistributor>>,

    /// The pinned vault — a single pubkey compare (no inlined ATA derivation).
    #[account(
        mut,
        constraint = campaign_vault.key() == campaign.vault @ EscrowError::Unauthorized,
    )]
    pub campaign_vault: Box<Account<'info, TokenAccount>>,

    /// Reclaim destination is HARD-BOUND to the brand (the signer) — a USDC
    /// account owned by exactly `brand`.
    #[account(
        mut,
        constraint = brand_usdc.owner == brand.key() @ EscrowError::OwnerMismatch,
        constraint = brand_usdc.mint == escrow_config.usdc_mint @ EscrowError::MintMismatch,
    )]
    pub brand_usdc: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<ReclaimQuestExpired>) -> Result<()> {
    let distributor = &ctx.accounts.quest_distributor;
    let clock = Clock::get()?;
    require!(
        clock.unix_timestamp > distributor.claim_window_end,
        EscrowError::ClaimWindowNotExpired
    );

    // EVERYTHING still in the vault goes back to the brand: the unclaimed
    // winner remainder AND any never-allocated rest (pool/winnerCount dust,
    // valid < winnerCount, max_total_claim < pool). Pool only — the upfront
    // fee was never in the vault (L18).
    let campaign = &ctx.accounts.campaign;
    let remaining = campaign
        .total_amount
        .checked_sub(campaign.released_amount)
        .ok_or(EscrowError::MathOverflow)?;
    require!(remaining > 0, EscrowError::ZeroAmount);

    let brand_key = campaign.brand;
    let index_bytes = campaign.index.to_le_bytes();
    let seeds: &[&[u8]] = &[
        CAMPAIGN_SEED,
        brand_key.as_ref(),
        &index_bytes,
        &[campaign.bump],
    ];

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.campaign_vault.to_account_info(),
                to: ctx.accounts.brand_usdc.to_account_info(),
                authority: ctx.accounts.campaign.to_account_info(),
            },
        )
        .with_signer(&[seeds]),
        remaining,
    )?;

    let campaign = &mut ctx.accounts.campaign;
    campaign.released_amount = campaign
        .released_amount
        .checked_add(remaining)
        .ok_or(EscrowError::MathOverflow)?;

    emit!(QuestReclaimEvent {
        campaign: campaign.key(),
        brand: campaign.brand,
        amount: remaining,
        timestamp: clock.unix_timestamp,
    });

    msg!("quest reclaim: {} USDC -> brand {}", remaining, campaign.brand);
    Ok(())
}
