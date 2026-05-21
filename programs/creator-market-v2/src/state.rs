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

    // LP fee accumulator (Synthetix-style — never decremented).
    // MUST remain at end: pre-LP on-chain accounts have 40 bytes of zero padding
    // here, so old accounts deserialize with reward_per_weight_acc=0 / lp_fees_claimable=0.
    pub reward_per_weight_acc: u128,  // 16
    pub lp_fees_claimable: u64,       // 8  — SOL in pool earmarked for LP claims

    // Dividend-enforcement escrow (New-Distribution A1 + IPO-Retain). Appended at the very
    // end, consuming the former 16-byte padding. Existing accounts read both as 0 → no escrow,
    // no retention = unchanged behaviour. NO realloc (LEN stays 243).
    pub creator_fee_escrow_lamports: u64, // 8 — creator's 30% trade fee, held instead of paid out
    pub retained_ipo_lamports: u64,       // 8 — retained IPO SOL still in escrow (remaining)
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
        + 16  // reward_per_weight_acc
        + 8   // lp_fees_claimable
        + 8   // creator_fee_escrow_lamports
        + 8   // retained_ipo_lamports
        + 0;  // padding (was 16; consumed by the two escrow fields — LEN unchanged, no realloc)
}

/// Replay marker created once per (mint, round, year) when the creator's funds are released
/// on a paid dividend round. `init` fails on a second release for the same round.
#[account]
pub struct CreatorReleaseRecord {
    pub pool_state: Pubkey,   // 32
    pub round: u8,            // 1
    pub year: u16,            // 2
    pub released_at: i64,     // 8
    pub fee_amount: u64,      // 8  — fee escrow released
    pub retained_amount: u64, // 8  — IPO retention tranche released
    pub bump: u8,             // 1
}

impl CreatorReleaseRecord {
    pub const LEN: usize = 8   // discriminator
        + 32  // pool_state
        + 1   // round
        + 2   // year
        + 8   // released_at
        + 8   // fee_amount
        + 8   // retained_amount
        + 1   // bump
        + 8;  // padding
}

#[account]
pub struct LpVaultState {
    pub pool_state: Pubkey,           // 32 — owning pool
    pub next_l_value: u64,            // 8  — monotonic counter; only increases on deposit
    pub total_lp_sol_deposited: u64,  // 8
    pub total_lp_fees_ever: u64,      // 8  — cumulative lp fees accumulated (informational)
    pub total_weight_in_pool: u128,   // 16
    pub lp_fee_bps: u16,              // 2
    pub lp_count: u32,                // 4
    pub bump: u8,                     // 1
    // Per-pool inflection point for the weight curve (lamports).
    // 0 = sentinel → calc_weight falls back to LP_THRESHOLD_DEFAULT_LAM (40 SOL).
    // Placed in the former padding region so pre-existing zero-padded accounts
    // deserialize with lp_threshold_lam=0 → identical behavior to before.
    pub lp_threshold_lam: u64,        // 8  — was first 8 bytes of old _padding
    pub _padding: [u8; 33],           // 33 — was 41, now 41-8
}
// Seeds: [LP_VAULT_SEED, pool_state.key()]
// Space: 8 + 32+8+8+8+16+2+4+1+8+33 = 128 (unchanged — no realloc)

impl LpVaultState {
    pub const LEN: usize = 8   // discriminator
        + 32  // pool_state
        + 8   // next_l_value
        + 8   // total_lp_sol_deposited
        + 8   // total_lp_fees_ever
        + 16  // total_weight_in_pool
        + 2   // lp_fee_bps
        + 4   // lp_count
        + 1   // bump
        + 8   // lp_threshold_lam
        + 33; // padding (total = 128, same as before)
}

#[account]
pub struct LpNftPosition {
    pub nft_mint: Pubkey,             // 32 — the SPL Token-2022 NFT mint (supply = 1)
    pub pool_state: Pubkey,           // 32 — owning pool (for cross-validation)
    pub sol_amount: u64,              // 8  — lamports deposited
    pub l_value: u64,                 // 8  — snapshot of next_l_value at deposit (immutable)
    pub fixed_weight: u128,           // 16 — from calc_weight() (immutable)
    pub reward_checkpoint: u128,      // 16 — accumulator value at last claim
    pub fees_claimed: u64,            // 8  — lifetime fees claimed (informational)
    pub locked_until: i64,            // 8  — unix timestamp; withdrawal blocked before this
    pub bump: u8,                     // 1
    pub _padding: [u8; 7],            // 7
}
// Seeds: [LP_NFT_POSITION_SEED, nft_mint.key()]
// Space: 8 + 32+32+8+8+16+16+8+8+1+7 = 144

impl LpNftPosition {
    pub const LEN: usize = 8   // discriminator
        + 32  // nft_mint
        + 32  // pool_state
        + 8   // sol_amount
        + 8   // l_value
        + 16  // fixed_weight
        + 16  // reward_checkpoint
        + 8   // fees_claimed
        + 8   // locked_until
        + 1   // bump
        + 7;  // padding
}
