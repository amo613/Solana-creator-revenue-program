// ── PDA seeds ────────────────────────────────────────────────────────────────
pub const ESCROW_CONFIG_SEED: &[u8] = b"escrow_config";
pub const BRAND_STATE_SEED: &[u8] = b"brand";
pub const CAMPAIGN_SEED: &[u8] = b"campaign";
pub const DEAL_SEED: &[u8] = b"deal";
pub const MILESTONE_RELEASE_SEED: &[u8] = b"ms_rel";
pub const QUEST_SEED: &[u8] = b"quest";
pub const QUEST_CLAIM_SEED: &[u8] = b"quest_claim";
pub const DEAL_AGENCY_SEED: &[u8] = b"deal_agency";

// ── Business constants (MARKETPLACE-ESCROW.md) ──────────────────────────────
/// Maximum milestones per deal. Fixed array on the Deal account (no realloc).
pub const MAX_MILESTONES: usize = 10;

/// Minimum campaign size: $50 USDC (6 decimals). L16.
pub const MIN_CAMPAIGN_USDC: u64 = 50_000_000;

/// Basis-point denominator.
pub const BPS_DENOMINATOR: u64 = 10_000;

/// Sanity ceiling for the platform fee (20%). The real fee is 500 (5%, L7) and
/// is set at initialize_config; this cap only prevents a fat-fingered init.
pub const MAX_FEE_BPS: u16 = 2_000;

// Campaign modes
pub const MODE_DEAL: u8 = 0;
pub const MODE_QUEST: u8 = 1;
