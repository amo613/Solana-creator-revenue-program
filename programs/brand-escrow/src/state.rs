use anchor_lang::prelude::*;

use crate::constants::MAX_MILESTONES;

/// Global program config. PDA ["escrow_config"].
#[account]
pub struct EscrowConfig {
    pub admin: Pubkey,
    pub platform_treasury: Pubkey,
    /// The ONLY accepted payment mint (USDC). Pinned at init — prevents fake-mint games.
    pub usdc_mint: Pubkey,
    /// Fixed platform fee in bps, charged ON TOP of the pool at create_campaign (L7).
    pub fee_bps: u16,
    /// Emergency brake. Blocks NEW business (create_campaign / open_deal) only.
    /// Money-out paths (release, refund, claim, reclaim, resolve) deliberately stay
    /// open — users must always be able to reach their funds (KNOWN-ISSUES 28A lesson).
    pub paused: bool,
    pub bump: u8,
}

impl EscrowConfig {
    pub const LEN: usize = 8 + 32 + 32 + 32 + 2 + 1 + 1 + 32; // + reserved
}

/// Per-brand campaign counter. PDA ["brand", brand_pubkey]. Lazily created on the
/// brand's first campaign; the index is allocated + incremented ON-CHAIN so two
/// concurrent creates can never collide on the same campaign PDA (review fix #2).
#[account]
pub struct BrandState {
    pub brand: Pubkey,
    pub next_campaign_index: u64,
    pub bump: u8,
}

impl BrandState {
    pub const LEN: usize = 8 + 32 + 8 + 1 + 16; // + reserved
}

/// One campaign (Deal or Quest). PDA ["campaign", brand, index_le].
/// The campaign PDA is also the authority of its USDC vault (ATA).
#[account]
pub struct Campaign {
    pub brand: Pubkey,
    pub index: u64,
    /// The campaign's USDC vault (the campaign PDA's token account). Pinned ONCE
    /// at create_campaign (validated there: owner == campaign PDA, mint == USDC),
    /// then every money-out path checks `campaign_vault.key() == campaign.vault` —
    /// a single pubkey compare instead of an inlined ATA derivation (keeps the
    /// program lean; the derivation is the bloat). Still anti-wrongful-seizure:
    /// only this exact account is ever the source, and only the program (signing
    /// as the campaign PDA) can move funds out of it.
    pub vault: Pubkey,
    /// 0 = Deal (1:1 milestone escrow), 1 = Quest (pool ÷ winners, merkle claim)
    pub mode: u8,
    /// The pool (fee NOT included — the fee went straight to the treasury).
    pub total_amount: u64,
    /// Everything that has LEFT the vault: milestone releases, dispute splits,
    /// refunds, quest claims, reclaims. INVARIANT (INV-escrow):
    /// vault.amount == total_amount - released_amount at all times.
    pub released_amount: u64,
    /// Fee paid to the treasury at creation (audit trail; non-refundable, L18).
    pub fee_paid: u64,
    /// 1:1 guard — set once by open_deal; a second open_deal reverts (review fix #2).
    pub deal_opened: bool,
    pub bump: u8,
}

impl Campaign {
    pub const LEN: usize = 8 + 32 + 8 + 32 + 1 + 8 + 8 + 8 + 1 + 1; // vault consumes the former 32B reserve
}

/// Deal mode: binds ONE creator + the milestone split. PDA ["deal", campaign, creator].
#[account]
pub struct Deal {
    pub campaign: Pubkey,
    pub creator: Pubkey,
    pub milestone_count: u8,
    /// Amounts are persisted ON-CHAIN at open_deal; release_milestone reads from
    /// here (NOT from a caller arg) → over-release is impossible (review fix #1).
    pub milestone_amounts: [u64; MAX_MILESTONES],
    pub released_count: u8,
    /// Σ milestone_amounts (≤ campaign.total_amount).
    pub total: u64,
    /// Σ paid out via release_milestone + resolve_dispute for this deal.
    pub released_total: u64,
    pub bump: u8,
}

impl Deal {
    pub const LEN: usize = 8 + 32 + 32 + 1 + (8 * MAX_MILESTONES) + 1 + 8 + 8 + 1 + 16; // + reserved
}

/// Per-milestone replay guard + receipt. PDA ["ms_rel", deal, [index]].
/// Created by EITHER release_milestone OR resolve_dispute — the shared PDA makes
/// the two mutually exclusive and each a one-shot (replay-safe).
#[account]
pub struct MilestoneRelease {
    pub deal: Pubkey,
    pub index: u8,
    pub amount_to_creator: u64,
    pub amount_to_brand: u64,
    pub timestamp: i64,
    pub bump: u8,
}

impl MilestoneRelease {
    pub const LEN: usize = 8 + 32 + 1 + 8 + 8 + 8 + 1 + 8; // + reserved
}

/// Quest mode: merkle distributor over the campaign vault. PDA ["quest", campaign].
/// Mirrors dividend-distributor's dual caps (max_total_claim AND max_num_nodes).
#[account]
pub struct QuestDistributor {
    pub campaign: Pubkey,
    pub merkle_root: [u8; 32],
    pub max_total_claim: u64,
    pub max_num_nodes: u64,
    pub total_amount_claimed: u64,
    pub num_nodes_claimed: u64,
    pub claim_window_end: i64,
    pub bump: u8,
}

impl QuestDistributor {
    pub const LEN: usize = 8 + 32 + 32 + 8 + 8 + 8 + 8 + 8 + 1 + 16; // + reserved
}

/// Per-winner replay guard. PDA ["quest_claim", quest_distributor, claimant].
#[account]
pub struct QuestClaimStatus {
    pub claimant: Pubkey,
    pub amount: u64,
    pub claimed_at: i64,
    pub bump: u8,
}

impl QuestClaimStatus {
    pub const LEN: usize = 8 + 32 + 8 + 8 + 1 + 8; // + reserved
}

/// Agency commission sidecar. PDA ["deal_agency", deal]. OPTIONAL per deal:
/// created by set_deal_agency ONLY when the creator is represented by an agency.
/// Immutable after creation (no setter). Kept OFF the Deal account on purpose so
/// the Deal layout is byte-identical → existing open deals need ZERO migration.
#[account]
pub struct DealAgency {
    pub deal: Pubkey,
    pub agency: Pubkey,
    pub commission_bps: u16,
    pub bump: u8,
}

impl DealAgency {
    pub const LEN: usize = 8 + 32 + 32 + 2 + 1 + 16; // disc + deal + agency + bps + bump + reserved
}
