use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::DealAgencySetEvent;
use crate::state::{Deal, DealAgency, EscrowConfig};

/// Pins the agency + commission for an already-opened Deal. Admin-signed; the
/// BACKEND calls this right after open_deal when the creator is represented.
/// One-shot per deal (sidecar PDA `init` makes a second call revert). Immutable.
/// NOT pause-gated (open_deal already did the pause check).
#[derive(Accounts)]
pub struct SetDealAgency<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [ESCROW_CONFIG_SEED],
        bump = escrow_config.bump,
        constraint = escrow_config.admin == admin.key() @ EscrowError::Unauthorized,
    )]
    pub escrow_config: Box<Account<'info, EscrowConfig>>,

    #[account(
        seeds = [DEAL_SEED, deal.campaign.as_ref(), deal.creator.as_ref()],
        bump = deal.bump,
    )]
    pub deal: Box<Account<'info, Deal>>,

    /// CHECK: agency wallet; OWNER binding enforced at release_milestone.
    pub agency: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        space = DealAgency::LEN,
        seeds = [DEAL_AGENCY_SEED, deal.key().as_ref()],
        bump,
    )]
    pub deal_agency: Box<Account<'info, DealAgency>>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<SetDealAgency>, commission_bps: u16) -> Result<()> {
    require!(
        (commission_bps as u64) <= BPS_DENOMINATOR,
        EscrowError::InvalidSplit
    );
    // An agency may only be pinned BEFORE any milestone has paid out (review fix): adding it
    // after a release would leave already-paid milestones uncut while later ones split —
    // inconsistent. (The backend always pins right after open_deal, so this never trips there.)
    require!(
        ctx.accounts.deal.released_count == 0,
        EscrowError::PayoutsAlreadyStarted
    );

    let sidecar = &mut ctx.accounts.deal_agency;
    sidecar.deal = ctx.accounts.deal.key();
    sidecar.agency = ctx.accounts.agency.key();
    sidecar.commission_bps = commission_bps;
    sidecar.bump = ctx.bumps.deal_agency;

    emit!(DealAgencySetEvent {
        deal: ctx.accounts.deal.key(),
        agency: sidecar.agency,
        commission_bps,
        timestamp: Clock::get()?.unix_timestamp,
    });
    Ok(())
}
