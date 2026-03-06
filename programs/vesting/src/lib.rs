use anchor_lang::prelude::*;

pub mod errors;
pub mod instructions;
pub mod state;

use instructions::{
    initialize_vesting::*,
    initialize_vesting_config::*,
    release_dividend_tranche::*,
};

declare_id!("97ApgradvGz4agEnAJoBswGt5L95wrboEnsoTZYcLnt");

#[program]
pub mod vesting {
    use super::*;

    /// Initialize the vesting program config (admin-only, called once at deployment).
    pub fn initialize_vesting_config(
        ctx: Context<InitializeVestingConfig>,
    ) -> Result<()> {
        instructions::initialize_vesting_config::handler(ctx)
    }

    /// Initialize a vesting account for a creator and lock their retained_shares in the vault.
    /// Called by admin backend after `create_creator_token` succeeds on-chain.
    /// `retained_shares_amount` must equal the retained_shares from CreatorProfile.
    pub fn initialize_vesting(
        ctx: Context<InitializeVesting>,
        retained_shares_amount: u64,
    ) -> Result<()> {
        instructions::initialize_vesting::handler(ctx, retained_shares_amount)
    }

    /// Release one vesting tranche (5% of total_locked_amount) to the creator.
    /// Called by admin backend after a dividend round is marked FUNDED.
    /// Replay-protection: creating the VestingRelease PDA fails if already initialized.
    pub fn release_dividend_tranche(
        ctx: Context<ReleaseDividendTranche>,
        round: u8,
        year: u16,
    ) -> Result<()> {
        instructions::release_dividend_tranche::handler(ctx, round, year)
    }
}
