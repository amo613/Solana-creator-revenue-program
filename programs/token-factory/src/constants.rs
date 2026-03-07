pub const TOTAL_SUPPLY: u64 = 1_000_000_000;
pub const PLATFORM_TRANSFER_FEE_BPS: u16 = 100; // 1%
pub const MIN_OFFERED_PCT: u8 = 5;
pub const MAX_OFFERED_PCT: u8 = 50;
pub const TOKEN_DECIMALS: u8 = 0;

/// 5% of total supply reserved for Raydium migration liquidity (minted to reserve vault, not liquid)
pub const RAYDIUM_RESERVE_BPS: u64 = 500;

pub const CREATOR_PROFILE_SEED: &[u8] = b"creator_profile";
pub const MINT_SEED: &[u8] = b"mint";
/// Seed for deriving the Raydium reserve vault ATA owned by the TokenFactoryConfig PDA
pub const RAYDIUM_RESERVE_SEED: &[u8] = b"raydium_reserve";

/// Vesting program ID string — parsed at runtime to derive vesting_account PDA.
pub const VESTING_PROGRAM_ID_STR: &str = "97ApgradvGz4agEnAJoBswGt5L95wrboEnsoTZYcLnt";

/// Seed matching programs/vesting/src/state.rs VESTING_ACCOUNT_SEED
pub const VESTING_ACCOUNT_SEED: &[u8] = b"vesting";
