use anchor_lang::prelude::*;

declare_id!("GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6");

pub mod constants;
pub mod errors;
pub mod state;
pub mod instructions;

pub use instructions::create_creator_token::*;
pub use instructions::set_ipo_price::*;
pub use instructions::mint_offered_shares::*;
pub use instructions::finalize_token::*;

#[program]
pub mod token_factory {
    use super::*;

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
}
