use anchor_lang::prelude::*;

declare_id!("8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU");

pub mod constants;
pub mod errors;
pub mod state;
pub mod instructions;
pub mod merkle_proof;

pub use instructions::initialize_config::*;
pub use instructions::new_distributor::*;
pub use instructions::fund_distributor::*;
pub use instructions::claim::*;
pub use instructions::reclaim_expired::*;
pub use instructions::repurpose_to_default::*;
pub use instructions::mark_funded::*;

#[program]
pub mod dividend_distributor {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeDdConfig>) -> Result<()> {
        instructions::initialize_config::handler(ctx)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn new_distributor(
        ctx: Context<NewDistributor>,
        root: [u8; 32],
        max_total_claim: u64,
        max_num_nodes: u64,
        round: u8,
        year: u16,
        period_start: i64,
        period_end: i64,
        verified_revenue_usdc: u64,
        payout_pct: u8,
        funding_source: u8,
    ) -> Result<()> {
        instructions::new_distributor::handler(
            ctx,
            root,
            max_total_claim,
            max_num_nodes,
            round,
            year,
            period_start,
            period_end,
            verified_revenue_usdc,
            payout_pct,
            funding_source,
        )
    }

    pub fn fund_distributor(ctx: Context<FundDistributor>) -> Result<()> {
        instructions::fund_distributor::handler(ctx)
    }

    /// Repurpose an unfunded creator-USDC distributor into a default-funded wSOL one
    /// (same canonical PDA). See instructions/repurpose_to_default.rs.
    pub fn repurpose_to_default(
        ctx: Context<RepurposeToDefault>,
        new_root: [u8; 32],
        new_max: u64,
        new_max_nodes: u64,
    ) -> Result<()> {
        instructions::repurpose_to_default::handler(ctx, new_root, new_max, new_max_nodes)
    }

    /// Open the claim window for a default (wSOL) distributor once its vault is funded.
    pub fn mark_funded(ctx: Context<MarkFunded>) -> Result<()> {
        instructions::mark_funded::handler(ctx)
    }

    pub fn claim(
        ctx: Context<Claim>,
        amount: u64,
        proof: Vec<[u8; 32]>,
    ) -> Result<()> {
        instructions::claim::handler(ctx, amount, proof)
    }

    pub fn reclaim_expired(ctx: Context<ReclaimExpired>) -> Result<()> {
        instructions::reclaim_expired::handler(ctx)
    }
}
