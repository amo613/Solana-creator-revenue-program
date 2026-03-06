use anchor_lang::prelude::*;

#[account]
pub struct TokenFactoryConfig {
    pub admin: Pubkey,
    pub bump: u8,
}

impl TokenFactoryConfig {
    pub const LEN: usize = 8 + 32 + 1 + 32; // discriminator + admin + bump + reserved (future expansion)
}

pub const TF_CONFIG_SEED: &[u8] = b"tf_config";

#[account]
pub struct CreatorProfile {
    pub creator_wallet: Pubkey,
    pub mint: Pubkey,
    pub total_supply: u64,
    pub offered_shares: u64,
    pub retained_shares: u64,
    pub offered_pct: u8,
    pub transfer_fee_bps: u16,
    pub ipo_price_lamports: u64,
    pub status: CreatorStatus,
    pub bump: u8,
    pub mint_bump: u8,
    pub offered_shares_minted: bool,
    /// 5% of total supply minted to the Raydium reserve vault (TokenFactoryConfig PDA's ATA).
    /// Used as dual-source liquidity during Raydium migration. Zero for legacy creators.
    pub raydium_reserve_shares: u64,
    /// True for creators created after the vesting upgrade; false for legacy creators
    /// whose retained_shares are already liquid in their treasury ATA.
    pub has_vesting: bool,
}

impl CreatorProfile {
    pub const LEN: usize = 8  // discriminator
        + 32  // creator_wallet
        + 32  // mint
        + 8   // total_supply
        + 8   // offered_shares
        + 8   // retained_shares
        + 1   // offered_pct
        + 2   // transfer_fee_bps
        + 8   // ipo_price_lamports
        + 1   // status
        + 1   // bump
        + 1   // mint_bump
        + 1   // offered_shares_minted
        + 8   // raydium_reserve_shares
        + 1   // has_vesting
        + 55; // remaining padding (was 64, used 9 bytes for new fields)
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub enum CreatorStatus {
    PendingVerification,
    VerifiedReadyForIpo,
    IpoActive,
    Listed,
    Suspended,
}
