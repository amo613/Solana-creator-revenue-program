pub const GLOBAL_SEED: &[u8] = b"global_v2";
pub const POOL_STATE_SEED: &[u8] = b"pool_state_v2";
pub const POOL_VAULT_SEED: &[u8] = b"pool_vault_v2";
pub const LP_VAULT_SEED: &[u8] = b"lp_vault_v2";
pub const LP_NFT_POSITION_SEED: &[u8] = b"lp_pos_v2";

pub const INITIAL_VIRTUAL_TOKEN_RESERVES: u64 = 1_073_000_000;
pub const TOKEN_DECIMAL: u8 = 0;

// Presale SOL distribution (must sum to 10_000)
pub const PRESALE_CREATOR_SHARE_BPS: u64 = 9500;       // 95% → creator wallet
pub const PRESALE_PLATFORM_SHARE_BPS: u64 = 250;        // 2.5% → platform treasury
pub const PRESALE_AMM_LIQUIDITY_BPS: u64 = 250;         // 2.5% stays in pool as AMM seed SOL
// Invariant: 9500 + 250 + 250 = 10000 BPS

// Trading fee split (must sum to 10_000)
pub const TRADING_FEE_PLATFORM_SHARE_BPS: u64 = 3500;  // 35% → platform treasury
pub const TRADING_FEE_CREATOR_SHARE_BPS: u64  = 3000;  // 30% → creator wallet
pub const TRADING_FEE_LP_SHARE_BPS: u64       = 3500;  // 35% → LP fee pool
// Invariant: 3500 + 3000 + 3500 = 10000 BPS

// LP system — hyperbolic weight model
pub const LP_PRECISION: u128           = 1_000_000_000_000;           // 10^12 — fee accumulator precision
pub const LP_WEIGHT_PRECISION: u128    = 1_000_000_000;               // 10^9  — weight formula scale
pub const LP_THRESHOLD_LAM: i128       = 40_000_000_000;              // 40 SOL inflection point
pub const LP_WEIGHT_B_SCALED: u128     = 250_000_000_000_000_000_000; // B×10^18 for integer isqrt
pub const LP_MIN_DEPOSIT_LAMPORTS: u64 = 100_000_000;                 // 0.1 SOL minimum deposit
pub const LP_MIN_POOL_SOL_FLOOR: u64   = 1_000_000_000;               // 1 SOL minimum pool depth after withdrawal
pub const LP_LOCK_SECONDS: i64         = 7 * 24 * 60 * 60;            // 7-day withdrawal lock
pub const LP_NFT_DECIMALS: u8          = 0;
pub const LP_NFT_SUPPLY: u64           = 1;
pub const LP_DEFAULT_FEE_BPS: u16      = 3500;                        // 35% of trading fee → LP pool
