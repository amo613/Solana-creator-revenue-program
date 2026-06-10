use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::PausedSetEvent;
use crate::state::EscrowConfig;

#[derive(Accounts)]
pub struct SetPaused<'info> {
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [ESCROW_CONFIG_SEED],
        bump = escrow_config.bump,
        constraint = escrow_config.admin == admin.key() @ EscrowError::Unauthorized,
    )]
    pub escrow_config: Box<Account<'info, EscrowConfig>>,
}

/// Emergency brake. DELIBERATE SEMANTICS (KNOWN-ISSUES 28A lesson, decided
/// 2026-06-09): pause blocks NEW business only (create_campaign, open_deal).
/// Money-out paths — release_milestone, refund, resolve_dispute, claim_quest,
/// reclaim_quest_expired — stay open so nobody's funds are ever trapped.
pub fn handler(ctx: Context<SetPaused>, paused: bool) -> Result<()> {
    ctx.accounts.escrow_config.paused = paused;
    emit!(PausedSetEvent {
        paused,
        timestamp: Clock::get()?.unix_timestamp,
    });
    msg!("brand-escrow paused = {}", paused);
    Ok(())
}
