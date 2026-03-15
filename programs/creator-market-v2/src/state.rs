use anchor_lang::prelude::*;

#[account]
pub struct GlobalConfig {
    pub admin: Pubkey,               // 32 — platform admin
    pub platform_treasury: Pubkey,   // 32 — receives 2.5% presale + 50% trading fee
    pub fee_basis_points: u64,       // 8  — trading fee (e.g. 100 = 1%)
    pub paused: bool,                // 1  — emergency pause
    pub bump: u8,                    // 1
}

impl GlobalConfig {
    pub const LEN: usize = 8    // discriminator
        + 32  // admin
        + 32  // platform_treasury
        + 8   // fee_basis_points
        + 1   // paused
        + 1   // bump
        + 64; // padding for future fields
}

#[account]
pub struct PoolState {
    // Identifiers
    pub creator_profile: Pubkey,      // 32
    pub mint: Pubkey,                 // 32

    // Presale / IPO phase
    pub presale_price_lamports: u64,  // 8
    pub presale_total_shares: u64,    // 8
    pub presale_shares_sold: u64,     // 8
    pub presale_sol_raised: u64,      // 8
    pub presale_start_ts: i64,        // 8
    pub presale_end_ts: i64,          // 8
    pub presale_complete: bool,       // 1

    // AMM reserves (constant-product x*y=k)
    pub virtual_token_reserves: u64,  // 8
    pub virtual_sol_reserves: u64,    // 8
    pub real_token_reserves: u64,     // 8
    pub real_sol_reserves: u64,       // 8
    pub token_total_supply: u64,      // 8

    // Fee accounting
    pub creator_revenue_accumulated: u64, // 8

    // Status — single bool replaces V1's curve_active + migrated_to_raydium + raydium_pool_id
    pub amm_live: bool,               // 1

    // Misc
    pub creator_wallet: Pubkey,       // 32
    pub bump: u8,                     // 1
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
        + 1   // amm_live
        + 32  // creator_wallet
        + 1   // bump
        + 64; // padding
}
