use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::RefundEvent;
use crate::state::{Campaign, EscrowConfig};

#[derive(Accounts)]
pub struct Refund<'info> {
    /// Admin-signed ONLY (Phase 1). A brand can NOT self-call — that would be a
    /// cancel backdoor (L11). The deadline/no-show gate is OFF-CHAIN: only
    /// campaignMonitorJob calls this, after deadline + grace (AD-6).
    /// NOT paused-gated: returning money is a money-out path (28A philosophy).
    pub admin: Signer<'info>,

    #[account(
        seeds = [ESCROW_CONFIG_SEED],
        bump = escrow_config.bump,
        constraint = escrow_config.admin == admin.key() @ EscrowError::Unauthorized,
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
    )]
    pub campaign: Box<Account<'info, Campaign>>,

    /// For QUEST campaigns a refund is only allowed while NO quest distributor
    /// exists (unfilled/aborted quest). Once winners are set, money moves only
    /// via claim_quest / reclaim_quest_expired — refund could otherwise pull
    /// winners' committed funds. (Deal campaigns: the released-accounting and
    /// the off-chain deadline gate protect milestones.)
    /// CHECK: PDA derivation enforced by seeds; emptiness checked in handler.
    #[account(
        seeds = [QUEST_SEED, campaign.key().as_ref()],
        bump,
    )]
    pub quest_distributor: UncheckedAccount<'info>,

    /// The pinned vault — a single pubkey compare (no inlined ATA derivation).
    #[account(
        mut,
        constraint = campaign_vault.key() == campaign.vault @ EscrowError::Unauthorized,
    )]
    pub campaign_vault: Box<Account<'info, TokenAccount>>,

    /// Refund destination is HARD-BOUND to the campaign's brand — a USDC account
    /// owned by exactly `campaign.brand` (never caller-chosen).
    #[account(
        mut,
        constraint = brand_usdc.owner == campaign.brand @ EscrowError::OwnerMismatch,
        constraint = brand_usdc.mint == escrow_config.usdc_mint @ EscrowError::MintMismatch,
    )]
    pub brand_usdc: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}

pub fn handler(ctx: Context<Refund>, amount: u64) -> Result<()> {
    require!(amount > 0, EscrowError::ZeroAmount);

    let campaign = &ctx.accounts.campaign;

    // Quest guard: no refunds once winners are committed (see account docs).
    if campaign.mode == MODE_QUEST {
        require!(
            ctx.accounts.quest_distributor.data_is_empty(),
            EscrowError::QuestAlreadySet
        );
    }

    // Only the UNRELEASED part can ever be refunded — already-paid milestones
    // stay paid (od-a), claimed quest funds stay claimed.
    let available = campaign
        .total_amount
        .checked_sub(campaign.released_amount)
        .ok_or(EscrowError::MathOverflow)?;
    require!(amount <= available, EscrowError::ExceedsAvailable);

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
        amount,
    )?;

    let campaign = &mut ctx.accounts.campaign;
    campaign.released_amount = campaign
        .released_amount
        .checked_add(amount)
        .ok_or(EscrowError::MathOverflow)?;

    let clock = Clock::get()?;
    emit!(RefundEvent {
        campaign: campaign.key(),
        brand: campaign.brand,
        amount,
        timestamp: clock.unix_timestamp,
    });

    msg!("refunded {} USDC to brand {}", amount, campaign.brand);
    Ok(())
}
