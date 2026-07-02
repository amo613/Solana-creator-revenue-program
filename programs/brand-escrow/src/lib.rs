use anchor_lang::prelude::*;

declare_id!("4wk5snimHXu4XYNWTQTnwX4ktb9Rx4goPpT4iHwsSizG");

pub mod constants;
pub mod errors;
pub mod events;
pub mod instructions;
pub mod merkle_proof;
pub mod state;

pub use instructions::claim_quest::*;
pub use instructions::create_campaign::*;
pub use instructions::initialize_config::*;
pub use instructions::open_deal::*;
pub use instructions::reclaim_quest_expired::*;
pub use instructions::refund::*;
pub use instructions::release_milestone::*;
pub use instructions::resolve_dispute::*;
pub use instructions::set_paused::*;
pub use instructions::set_quest_winners::*;
pub use instructions::set_deal_agency::*;

/// brand-escrow — Brand ↔ Creator campaign marketplace escrow (MARKETPLACE-ESCROW.md).
///
/// Two modes per campaign: Deal (1:1 milestone escrow) and Quest (pool ÷ winners,
/// merkle claim). USDC only (mint pinned in config). Phase 1: fund-moving admin
/// instructions are admin-signed and driven by the backend after off-chain
/// verification; Phase 2 makes release/refund permissionless vs on-chain conditions.
///
/// Pause semantics (deliberate, KNOWN-ISSUES 28A lesson): `paused` blocks NEW
/// business only (create_campaign, open_deal). Every money-out path stays open.
#[program]
pub mod brand_escrow {
    use super::*;

    /// One-time global config: admin + treasury + pinned USDC mint + fixed fee (L7).
    pub fn initialize_config(ctx: Context<InitializeConfig>, fee_bps: u16) -> Result<()> {
        instructions::initialize_config::handler(ctx, fee_bps)
    }

    /// Emergency brake (new business only — money-out stays open).
    pub fn set_paused(ctx: Context<SetPaused>, paused: bool) -> Result<()> {
        instructions::set_paused::handler(ctx, paused)
    }

    /// Brand funds a campaign: pool → vault, fee (on top) → treasury.
    /// Campaign index is allocated on-chain (brand_state counter).
    pub fn create_campaign(ctx: Context<CreateCampaign>, mode: u8, total_amount: u64) -> Result<()> {
        instructions::create_campaign::handler(ctx, mode, total_amount)
    }

    /// Binds ONE creator + the milestone split to a Deal campaign (1:1 enforced).
    pub fn open_deal(ctx: Context<OpenDeal>, milestone_amounts: Vec<u64>) -> Result<()> {
        instructions::open_deal::handler(ctx, milestone_amounts)
    }

    /// Pins the agency + commission for an already-opened Deal (sidecar PDA).
    /// Admin-signed, one-shot, immutable — only for represented creators.
    pub fn set_deal_agency(ctx: Context<SetDealAgency>, commission_bps: u16) -> Result<()> {
        instructions::set_deal_agency::handler(ctx, commission_bps)
    }

    /// Pays out one milestone (amount read from on-chain state) to the deal's
    /// creator ATA. Replay-guarded by the milestone_release PDA.
    pub fn release_milestone(ctx: Context<ReleaseMilestone>, milestone_index: u8) -> Result<()> {
        instructions::release_milestone::handler(ctx, milestone_index)
    }

    /// Splits a DISPUTED milestone brand/creator per the admin verdict (L4/L15).
    /// Shares the milestone_release PDA with release_milestone → mutually exclusive.
    pub fn resolve_dispute(
        ctx: Context<ResolveDispute>,
        milestone_index: u8,
        split_bps: u16,
    ) -> Result<()> {
        instructions::resolve_dispute::handler(ctx, milestone_index, split_bps)
    }

    /// Returns UNRELEASED pool to the brand (no-show / unfilled expiry — od-a).
    /// Admin-only; the deadline gate is off-chain (AD-6). No brand cancel (L11).
    pub fn refund(ctx: Context<Refund>, amount: u64) -> Result<()> {
        instructions::refund::handler(ctx, amount)
    }

    /// Commits the quest winners' merkle root + dual caps (one-shot per campaign).
    pub fn set_quest_winners(
        ctx: Context<SetQuestWinners>,
        merkle_root: [u8; 32],
        max_total_claim: u64,
        max_num_nodes: u64,
        claim_window_end: i64,
    ) -> Result<()> {
        instructions::set_quest_winners::handler(
            ctx,
            merkle_root,
            max_total_claim,
            max_num_nodes,
            claim_window_end,
        )
    }

    /// Winner pulls their share with a merkle proof (permissionless, replay-guarded).
    pub fn claim_quest(ctx: Context<ClaimQuest>, amount: u64, proof: Vec<[u8; 32]>) -> Result<()> {
        instructions::claim_quest::handler(ctx, amount, proof)
    }

    /// Brand reclaims everything unclaimed after the window (L12 — never forfeits).
    pub fn reclaim_quest_expired(ctx: Context<ReclaimQuestExpired>) -> Result<()> {
        instructions::reclaim_quest_expired::handler(ctx)
    }
}
