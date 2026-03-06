use anchor_lang::prelude::*;

declare_id!("GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6");

pub mod constants;
pub mod errors;
pub mod state;
pub mod instructions;

pub use instructions::initialize_config::*;
pub use instructions::create_creator_token::*;
pub use instructions::set_ipo_price::*;
pub use instructions::mint_offered_shares::*;
pub use instructions::finalize_token::*;
pub use instructions::update_creator_status::*;
pub use instructions::release_reserve_vault::*;
pub use state::CreatorStatus;

#[program]
pub mod token_factory {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>) -> Result<()> {
        instructions::initialize_config::handler(ctx)
    }

    pub fn create_creator_token(
        ctx: Context<CreateCreatorToken>,
        handle: String,
        symbol: String,
        uri: String,
        offered_pct: u8,
    ) -> Result<()> {
        instructions::create_creator_token::handler(ctx, handle, symbol, uri, offered_pct)
    }

    pub fn set_ipo_price(
        ctx: Context<SetIpoPrice>,
        ipo_price_lamports: u64,
    ) -> Result<()> {
        instructions::set_ipo_price::handler(ctx, ipo_price_lamports)
    }

    pub fn mint_offered_shares(ctx: Context<MintOfferedShares>) -> Result<()> {
        instructions::mint_offered_shares::handler(ctx)
    }

    pub fn finalize_token(ctx: Context<FinalizeToken>) -> Result<()> {
        instructions::finalize_token::handler(ctx)
    }

    pub fn update_creator_status(
        ctx: Context<UpdateCreatorStatus>,
        new_status: CreatorStatus,
    ) -> Result<()> {
        instructions::update_creator_status::handler(ctx, new_status)
    }

    /// Releases the 5% Raydium reserve vault tokens (owned by tf_config PDA) to a destination.
    /// Admin calls this BEFORE migrateToRaydium so the payer holds all creator tokens
    /// (pool vault tokens + reserve tokens) when seeding the Raydium pool.
    pub fn release_reserve_vault(ctx: Context<ReleaseReserveVault>) -> Result<()> {
        instructions::release_reserve_vault::handler(ctx)
    }
}
