use anchor_lang::prelude::*;

declare_id!("5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED");

pub mod constants;
pub mod errors;
pub mod events;
pub mod state;
pub mod instructions;
pub mod utils;

pub use instructions::admin::initialize_global::*;
pub use instructions::admin::update_params::*;
pub use instructions::admin::set_lp_threshold::*;
pub use instructions::user::initialize_creator::*;
pub use instructions::user::buy_presale::*;
pub use instructions::user::end_presale::*;
pub use instructions::user::activate_amm::*;
pub use instructions::user::buy::*;
pub use instructions::user::sell::*;
pub use instructions::user::get_spot_price::*;
pub use instructions::user::deposit_liquidity::*;
pub use instructions::user::claim_lp_fees::*;
pub use instructions::user::withdraw_liquidity::*;
pub use instructions::user::release_creator_funds::*;
pub use instructions::user::sweep_default_to_distributor::*;
pub use instructions::user::refund_presale::*;

#[program]
pub mod creator_market_v2 {
    use super::*;

    /// One-time admin setup. No Raydium treasury needed.
    pub fn initialize_global(
        ctx: Context<InitializeGlobal>,
        fee_basis_points: u64,
    ) -> Result<()> {
        instructions::admin::initialize_global::handler(ctx, fee_basis_points)
    }

    pub fn update_params(
        ctx: Context<UpdateParams>,
        fee_basis_points: Option<u64>,
        paused: Option<bool>,
    ) -> Result<()> {
        instructions::admin::update_params::handler(ctx, fee_basis_points, paused)
    }

    /// Admin-only. Sets the per-pool LP weight-curve inflection point (lamports).
    /// Must be called before the first LP deposit; locked thereafter.
    pub fn set_lp_threshold(ctx: Context<SetLpThreshold>, threshold_lam: u64) -> Result<()> {
        instructions::admin::set_lp_threshold::handler(ctx, threshold_lam)
    }

    /// Admin-only. Creates PoolState and pool_vault ATA for a new creator.
    pub fn initialize_creator(
        ctx: Context<InitializeCreator>,
        presale_start_ts: i64,
        presale_end_ts: i64,
    ) -> Result<()> {
        require!(presale_start_ts > 0, crate::errors::MarketError::InvalidPresaleTimestamps);
        require!(presale_end_ts > presale_start_ts, crate::errors::MarketError::InvalidPresaleTimestamps);
        instructions::user::initialize_creator::handler(ctx, presale_start_ts, presale_end_ts)
    }

    /// Buy shares during the fixed-price presale / IPO phase.
    pub fn buy_presale(ctx: Context<BuyPresale>, tokens_to_buy: u64) -> Result<()> {
        instructions::user::buy_presale::handler(ctx, tokens_to_buy)
    }

    /// Admin-gated. Distributes presale SOL (95%/2.5%/2.5%-stays), keeping `retained_lamports`
    /// of the creator's 95% in escrow for IPO-retention. Must be called before activate_amm.
    pub fn end_presale(ctx: Context<EndPresale>, retained_lamports: u64) -> Result<()> {
        instructions::user::end_presale::handler(ctx, retained_lamports)
    }

    /// Permissionless. Reads pool_vault token balance + pool_state SOL liquidity,
    /// sets AMM reserves, and flips amm_live = true.
    pub fn activate_amm(ctx: Context<ActivateAmm>) -> Result<()> {
        instructions::user::activate_amm::handler(ctx)
    }

    /// Buy shares on the own constant-product AMM. Requires amm_live = true.
    pub fn buy<'info>(
        ctx: Context<'_, '_, '_, 'info, Buy<'info>>,
        amount: u64,
        max_sol_cost: u64,
        min_tokens_out: u64,
    ) -> Result<()> {
        instructions::user::buy::handler(ctx, amount, max_sol_cost, min_tokens_out)
    }

    /// Sell shares on the own constant-product AMM. Requires amm_live = true.
    pub fn sell<'info>(
        ctx: Context<'_, '_, '_, 'info, Sell<'info>>,
        amount: u64,
        min_sol_output: u64,
    ) -> Result<()> {
        instructions::user::sell::handler(ctx, amount, min_sol_output)
    }

    /// View instruction — returns current price in lamports per share (× 1_000_000).
    pub fn get_spot_price(ctx: Context<GetSpotPrice>) -> Result<u64> {
        instructions::user::get_spot_price::handler(ctx)
    }

    /// Deposit SOL into the LP pool. Mints a Token-2022 NFT representing the position.
    pub fn deposit_liquidity(ctx: Context<DepositLiquidity>, sol_amount: u64) -> Result<()> {
        instructions::user::deposit_liquidity::handler(ctx, sol_amount)
    }

    /// Claim accumulated LP fees for a position. Caller must hold the LP NFT.
    pub fn claim_lp_fees(ctx: Context<ClaimLpFees>) -> Result<()> {
        instructions::user::claim_lp_fees::handler(ctx)
    }

    /// Withdraw deposited SOL and auto-claim pending fees. Burns the LP NFT.
    /// Requires the 7-day lock to have expired.
    pub fn withdraw_liquidity(ctx: Context<WithdrawLiquidity>) -> Result<()> {
        instructions::user::withdraw_liquidity::handler(ctx)
    }

    /// A2 + A4: on a paid dividend round, release the creator's fee escrow + one IPO-retention
    /// tranche to their wallet. Gated on a funded creator-USDC distributor.
    pub fn release_creator_funds(
        ctx: Context<ReleaseCreatorFunds>,
        round: u8,
        year: u16,
        tranche_lamports: u64,
    ) -> Result<()> {
        instructions::user::release_creator_funds::handler(ctx, round, year, tranche_lamports)
    }

    /// Default path: sweep the creator's fee escrow (+ one IPO tranche) into the default wSOL
    /// distributor vault and sync_native. Idempotent (top-up to max_total_claim).
    pub fn sweep_default_to_distributor(
        ctx: Context<SweepDefaultToDistributor>,
        round: u8,
        year: u16,
        tranche_lamports: u64,
    ) -> Result<()> {
        instructions::user::sweep_default_to_distributor::handler(ctx, round, year, tranche_lamports)
    }

    /// Permissionless investor refund for a FAILED presale (below MIN_RAISE_BPS at expiry).
    /// Buyer returns `tokens_to_return` presale tokens and reclaims tokens × presale_price SOL.
    pub fn refund_presale(ctx: Context<RefundPresale>, tokens_to_return: u64) -> Result<()> {
        instructions::user::refund_presale::handler(ctx, tokens_to_return)
    }
}
