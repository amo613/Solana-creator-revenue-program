use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::DealOpenedEvent;
use crate::state::{Campaign, Deal, EscrowConfig};

#[derive(Accounts)]
pub struct OpenDeal<'info> {
    /// Phase 1: admin-signed (the backend calls this automatically after the
    /// off-chain accept — application OR invite — converged; see §5.1).
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [ESCROW_CONFIG_SEED],
        bump = escrow_config.bump,
        constraint = escrow_config.admin == admin.key() @ EscrowError::Unauthorized,
        // Pause blocks NEW business (this ix) — money-out paths stay open.
        constraint = !escrow_config.paused @ EscrowError::Paused,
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
        constraint = campaign.mode == MODE_DEAL @ EscrowError::WrongMode,
        // 1:1 — exactly one deal per campaign (review fix: over-commit impossible).
        constraint = !campaign.deal_opened @ EscrowError::DealAlreadyOpened,
    )]
    pub campaign: Box<Account<'info, Campaign>>,

    /// CHECK: the creator wallet this deal pays out to; stored on the deal and
    /// later used to derive the ONLY allowed release destination (their ATA).
    pub creator: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        space = Deal::LEN,
        seeds = [DEAL_SEED, campaign.key().as_ref(), creator.key().as_ref()],
        bump,
    )]
    pub deal: Box<Account<'info, Deal>>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<OpenDeal>, milestone_amounts: Vec<u64>) -> Result<()> {
    let count = milestone_amounts.len();
    require!(
        count >= 1 && count <= MAX_MILESTONES,
        EscrowError::InvalidMilestoneCount
    );

    let mut total: u64 = 0;
    for amount in &milestone_amounts {
        require!(*amount > 0, EscrowError::ZeroMilestoneAmount);
        total = total
            .checked_add(*amount)
            .ok_or(EscrowError::MathOverflow)?;
    }

    let campaign = &mut ctx.accounts.campaign;
    let available = campaign
        .total_amount
        .checked_sub(campaign.released_amount)
        .ok_or(EscrowError::MathOverflow)?;
    require!(total <= available, EscrowError::MilestoneSumExceedsTotal);

    let deal = &mut ctx.accounts.deal;
    deal.campaign = campaign.key();
    deal.creator = ctx.accounts.creator.key();
    deal.milestone_count = count as u8;
    let mut amounts = [0u64; MAX_MILESTONES];
    amounts[..count].copy_from_slice(&milestone_amounts);
    deal.milestone_amounts = amounts;
    deal.released_count = 0;
    deal.total = total;
    deal.released_total = 0;
    deal.bump = ctx.bumps.deal;

    campaign.deal_opened = true;

    emit!(DealOpenedEvent {
        campaign: campaign.key(),
        creator: deal.creator,
        milestone_count: deal.milestone_count,
        total,
        timestamp: Clock::get()?.unix_timestamp,
    });

    msg!(
        "deal opened on campaign {} for creator {}: {} milestones, total {}",
        campaign.key(),
        deal.creator,
        count,
        total
    );
    Ok(())
}
