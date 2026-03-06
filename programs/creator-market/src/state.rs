use anchor_lang::prelude::*;

#[account]
pub struct GlobalConfig {
    pub admin: Pubkey,
    pub platform_treasury: Pubkey,
    pub fee_basis_points: u64,
    pub migration_fee_lamports: u64,
    pub paused: bool,
    pub bump: u8,
    /// SOL treasury that receives the 2.5% Raydium liquidity share from presale proceeds.
    /// Stored on-chain to prevent arbitrary account substitution in end_presale.
    pub raydium_liquidity_treasury: Pubkey,
}

impl GlobalConfig {
    pub const LEN: usize = 8  // discriminator
        + 32  // admin
        + 32  // platform_treasury
        + 8   // fee_basis_points
        + 8   // migration_fee_lamports
        + 1   // paused
        + 1   // bump
        + 32; // raydium_liquidity_treasury (replaces former padding — same byte count)
}

#[account]
pub struct PoolState {
    // Identifiers
    pub creator_profile: Pubkey,
    pub mint: Pubkey,

    // Presale / IPO Phase
    pub presale_price_lamports: u64,
    pub presale_total_shares: u64,
    pub presale_shares_sold: u64,
    pub presale_sol_raised: u64,
    pub presale_start_ts: i64,
    pub presale_end_ts: i64,
    pub presale_complete: bool,

    // AMM / Bonding Curve Phase (from m8s)
    pub virtual_token_reserves: u64,
    pub virtual_sol_reserves: u64,
    pub real_token_reserves: u64,
    pub real_sol_reserves: u64,
    pub token_total_supply: u64,

    // Fee Routing
    pub creator_revenue_accumulated: u64,

    // Status
    pub curve_active: bool,
    pub migrated_to_raydium: bool,
    pub raydium_pool_id: Option<Pubkey>,

    // Misc
    pub creator_wallet: Pubkey,
    pub bump: u8,
    /// Deprecated: vault is now an ATA derived from pool_state PDA.
    /// Retained for backwards-compatible account layout; do not use.
    pub vault_bump: u8,
}

impl PoolState {
    pub const LEN: usize = 8   // discriminator
        + 32  // creator_profile
        + 32  // mint
        + 8   // presale_price_lamports
        + 8   // presale_total_shares
        + 8   // presale_shares_sold
        + 8   // presale_sol_raised
        + 8   // presale_start_ts
        + 8   // presale_end_ts
        + 1   // presale_complete
        + 8   // virtual_token_reserves
        + 8   // virtual_sol_reserves
        + 8   // real_token_reserves
        + 8   // real_sol_reserves
        + 8   // token_total_supply
        + 8   // creator_revenue_accumulated
        + 1   // curve_active
        + 1   // migrated_to_raydium
        + 33  // raydium_pool_id (Option<Pubkey>)
        + 32  // creator_wallet
        + 1   // bump
        + 1   // vault_bump
        + 64; // padding
}
