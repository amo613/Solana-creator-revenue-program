use anchor_lang::prelude::*;

pub const VESTING_CONFIG_SEED: &[u8] = b"vesting_config";
pub const VESTING_ACCOUNT_SEED: &[u8] = b"vesting";
pub const VESTING_RELEASE_SEED: &[u8] = b"vesting_release";
pub const VESTING_BURN_SEED: &[u8] = b"vesting_burn";

/// Global config for the vesting program. Initialized once by admin.
#[account]
pub struct VestingConfig {
    /// Platform admin — the only authority allowed to call release_dividend_tranche.
    pub admin: Pubkey,
    pub bump: u8,
}

impl VestingConfig {
    pub const LEN: usize = 8  // discriminator
        + 32  // admin
        + 1   // bump
        + 31; // padding
}

/// Per-creator vesting schedule. One account per (creator_wallet, mint) pair.
#[account]
pub struct VestingAccount {
    /// Creator wallet that will ultimately receive unlocked tokens.
    pub creator: Pubkey,
    /// Creator token mint (Token-2022).
    pub mint: Pubkey,
    /// Vault ATA owned by this VestingAccount PDA (Token-2022 program).
    pub vault: Pubkey,
    /// Total tokens locked at initialization (= retained_shares from CreatorProfile).
    pub total_locked_amount: u64,
    /// Cumulative tokens released so far.
    pub released_amount: u64,
    /// BPS of total_locked_amount released per funded dividend round (default: 500 = 5%).
    pub tranche_bps: u16,
    pub bump: u8,
    /// Cumulative tokens BURNED on default (released + burned never exceeds total_locked).
    /// Existing accounts read 0 from zero-padding → unchanged.
    pub burned_amount: u64,
}

impl VestingAccount {
    pub const LEN: usize = 8  // discriminator
        + 32  // creator
        + 32  // mint
        + 32  // vault
        + 8   // total_locked_amount
        + 8   // released_amount
        + 2   // tranche_bps
        + 1   // bump
        + 8   // burned_amount
        + 33; // padding (was 41; total unchanged → no realloc)
}

/// Created once per funded dividend round to provide replay protection.
/// If this PDA exists for a given (vesting_account, round, year), the tranche
/// for that round has already been released and cannot be released again.
#[account]
pub struct VestingRelease {
    /// Parent vesting account.
    pub vesting_account: Pubkey,
    /// Dividend quarter (1–4).
    pub round: u8,
    /// Dividend year (e.g. 2025).
    pub year: u16,
    /// Unix timestamp when this tranche was released.
    pub released_at: i64,
    /// Tokens transferred in this release.
    pub amount: u64,
    pub bump: u8,
}

impl VestingRelease {
    pub const LEN: usize = 8  // discriminator
        + 32  // vesting_account
        + 1   // round
        + 2   // year
        + 8   // released_at
        + 8   // amount
        + 1   // bump
        + 12; // padding
}

/// Created once per burned round (default path) for replay protection. Mirrors VestingRelease.
#[account]
pub struct VestingBurn {
    pub vesting_account: Pubkey,
    pub round: u8,
    pub year: u16,
    pub burned_at: i64,
    pub amount: u64,
    pub bump: u8,
}

impl VestingBurn {
    pub const LEN: usize = 8  // discriminator
        + 32  // vesting_account
        + 1   // round
        + 2   // year
        + 8   // burned_at
        + 8   // amount
        + 1   // bump
        + 12; // padding
}
