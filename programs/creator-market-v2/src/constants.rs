pub const GLOBAL_SEED: &[u8] = b"global_v2";
pub const POOL_STATE_SEED: &[u8] = b"pool_state_v2";
pub const POOL_VAULT_SEED: &[u8] = b"pool_vault_v2";

pub const INITIAL_VIRTUAL_TOKEN_RESERVES: u64 = 1_073_000_000;
pub const INITIAL_VIRTUAL_SOL_RESERVES: u64 = 30_000_000_000; // 30 SOL in lamports
pub const TOKEN_DECIMAL: u8 = 0;

// Presale SOL distribution (must sum to 10_000)
pub const PRESALE_CREATOR_SHARE_BPS: u64 = 9500;       // 95% → creator wallet
pub const PRESALE_PLATFORM_SHARE_BPS: u64 = 250;        // 2.5% → platform treasury
pub const PRESALE_AMM_LIQUIDITY_BPS: u64 = 250;         // 2.5% stays in pool as AMM seed SOL
// Invariant: 9500 + 250 + 250 = 10000 BPS

// Trading fee split
pub const TRADING_FEE_PLATFORM_SHARE_BPS: u64 = 5000;  // 50% of trading fee → platform
pub const TRADING_FEE_CREATOR_SHARE_BPS: u64 = 5000;   // 50% of trading fee → creator
