use anchor_lang::prelude::*;

pub mod errors;
pub mod instructions;
pub mod state;

use instructions::{
    burn::*,
    initialize_vesting::*,
    initialize_vesting_config::*,
    release_dividend_tranche::*,
    release_milestone_tranche::*,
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

    /// Release a vesting tranche as a milestone reward (NOT dividend-gated). See
    /// instructions/release_milestone_tranche.rs.
    pub fn release_milestone_tranche(
        ctx: Context<ReleaseMilestoneTranche>,
        round: u8,
        year: u16,
    ) -> Result<()> {
        instructions::release_milestone_tranche::handler(ctx, round, year)
    }

    /// Burn one vesting tranche (default path, incremental). Requires that NO funded
    /// creator-USDC dividend exists for (round, year). Replay-protected per round.
    pub fn burn_tranche(ctx: Context<BurnVesting>, round: u8, year: u16) -> Result<()> {
        instructions::burn::burn_tranche_handler(ctx, round, year)
    }

    /// Burn ALL remaining locked tokens (A5 escalation, e.g. 3rd consecutive default).
    pub fn burn_remaining(ctx: Context<BurnVesting>, round: u8, year: u16) -> Result<()> {
        instructions::burn::burn_remaining_handler(ctx, round, year)
    }
}
