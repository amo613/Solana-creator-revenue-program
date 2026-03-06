pub const GLOBAL_SEED: &[u8] = b"global";
pub const POOL_STATE_SEED: &[u8] = b"pool_state";
pub const POOL_VAULT_SEED: &[u8] = b"pool_vault";

pub const INITIAL_VIRTUAL_TOKEN_RESERVES: u64 = 1_073_000_000;
pub const INITIAL_VIRTUAL_SOL_RESERVES: u64 = 30_000_000_000; // 30 SOL in lamports
pub const TOKEN_DECIMAL: u8 = 0;

pub const PRESALE_CREATOR_SHARE_BPS: u64 = 9500;  // 95% to creator
pub const PRESALE_PLATFORM_SHARE_BPS: u64 = 250;  // 2.5% to platform
pub const PRESALE_RAYDIUM_SHARE_BPS: u64 = 250;   // 2.5% to Raydium liquidity treasury
// Invariant: 9500 + 250 + 250 = 10000 BPS

pub const TRADING_FEE_PLATFORM_SHARE_BPS: u64 = 5000; // 50% of trading fee
pub const TRADING_FEE_CREATOR_SHARE_BPS: u64 = 5000;  // 50% of trading fee
