use anchor_lang::prelude::*;

declare_id!("CEKhhXWgi1pKrEpkr5MC8jpv1xn3FmWBRyeveYarTDrT");

pub mod constants;
pub mod errors;
pub mod events;
pub mod state;
pub mod instructions;
pub mod utils;

pub use instructions::admin::initialize_global::*;
pub use instructions::admin::update_params::*;
pub use instructions::user::initialize_creator::*;
pub use instructions::user::buy_presale::*;
pub use instructions::user::end_presale::*;
pub use instructions::user::buy::*;
pub use instructions::user::sell::*;
pub use instructions::user::get_spot_price::*;
pub use instructions::user::migrate::*;

#[program]
pub mod creator_market {
    use super::*;

    pub fn initialize_global(
        ctx: Context<InitializeGlobal>,
        fee_basis_points: u64,
        migration_fee_lamports: u64,
    ) -> Result<()> {
        instructions::admin::initialize_global::handler(ctx, fee_basis_points, migration_fee_lamports)
    }

    pub fn update_params(
        ctx: Context<UpdateParams>,
        fee_basis_points: Option<u64>,
        migration_fee_lamports: Option<u64>,
        paused: Option<bool>,
        raydium_liquidity_treasury: Option<Pubkey>,
    ) -> Result<()> {
        instructions::admin::update_params::handler(ctx, fee_basis_points, migration_fee_lamports, paused, raydium_liquidity_treasury)
    }

    pub fn initialize_creator(
        ctx: Context<InitializeCreator>,
        presale_start_ts: i64,
        presale_end_ts: i64,
    ) -> Result<()> {
        instructions::user::initialize_creator::handler(ctx, presale_start_ts, presale_end_ts)
    }

    pub fn buy_presale(
        ctx: Context<BuyPresale>,
        tokens_to_buy: u64,
    ) -> Result<()> {
        instructions::user::buy_presale::handler(ctx, tokens_to_buy)
    }

    pub fn end_presale(ctx: Context<EndPresale>) -> Result<()> {
        instructions::user::end_presale::handler(ctx)
    }

    pub fn buy<'info>(
        ctx: Context<'_, '_, '_, 'info, Buy<'info>>,
        amount: u64,
        max_sol_cost: u64,
    ) -> Result<()> {
        instructions::user::buy::handler(ctx, amount, max_sol_cost)
    }

    pub fn sell<'info>(
        ctx: Context<'_, '_, '_, 'info, Sell<'info>>,
        amount: u64,
        min_sol_output: u64,
    ) -> Result<()> {
        instructions::user::sell::handler(ctx, amount, min_sol_output)
    }

    pub fn get_spot_price(ctx: Context<GetSpotPrice>) -> Result<u64> {
        instructions::user::get_spot_price::handler(ctx)
    }

    pub fn migrate_to_raydium(
        ctx: Context<MigrateToRaydium>,
        sol_for_liquidity: u64,
        open_time: u64,
    ) -> Result<()> {
        instructions::user::migrate::handler(ctx, sol_for_liquidity, open_time)
    }
}
