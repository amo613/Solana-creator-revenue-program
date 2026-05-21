use anchor_lang::prelude::*;

#[account]
pub struct DividendConfig {
    pub admin: Pubkey,
    pub bump: u8,
}

impl DividendConfig {
    pub const LEN: usize = 8 + 32 + 1 + 32; // discriminator + admin + bump + reserved (future expansion)
}

pub const DD_CONFIG_SEED: &[u8] = b"dd_config";

#[account]
pub struct DividendDistributor {
    // From saber base
    pub mint: Pubkey,              // USDC mint
    pub merkle_root: [u8; 32],
    pub max_total_claim: u64,
    pub max_num_nodes: u64,
    pub total_amount_claimed: u64,
    pub num_nodes_claimed: u64,

    // Creator Economy additions
    pub creator_mint: Pubkey,      // Creator share token mint
    pub creator_wallet: Pubkey,    // For reclaim_expired
    pub claim_start: i64,
    pub claim_end: i64,
    pub round: u8,                 // Quarter (1-4)
    pub year: u16,
    pub period_start: i64,
    pub period_end: i64,
    pub verified_revenue_usdc: u64,
    pub payout_pct: u8,
    pub is_funded: bool,
    pub bump: u8,
    /// 0 = creator-funded USDC (default), 1 = default-funded SOL (wSOL).
    /// Existing accounts read 0 from zero-padding → unchanged behaviour.
    pub funding_source: u8,
}

impl DividendDistributor {
    pub const LEN: usize = 8   // discriminator
        + 32  // mint
        + 32  // merkle_root
        + 8   // max_total_claim
        + 8   // max_num_nodes
        + 8   // total_amount_claimed
        + 8   // num_nodes_claimed
        + 32  // creator_mint
        + 32  // creator_wallet
        + 8   // claim_start
        + 8   // claim_end
        + 1   // round
        + 2   // year
        + 8   // period_start
        + 8   // period_end
        + 8   // verified_revenue_usdc
        + 1   // payout_pct
        + 1   // is_funded
        + 1   // bump
        + 1   // funding_source
        + 63; // padding (was 64; total unchanged → no realloc for existing accounts)
}

#[account]
pub struct ClaimStatus {
    pub is_claimed: bool,
    pub claimant: Pubkey,
    pub claimed_at: i64,
    pub amount: u64,
    pub bump: u8,
}

impl ClaimStatus {
    pub const LEN: usize = 8  // discriminator
        + 1   // is_claimed
        + 32  // claimant
        + 8   // claimed_at
        + 8   // amount
        + 1;  // bump
}
