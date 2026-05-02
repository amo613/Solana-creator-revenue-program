use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::state::PoolState;

#[derive(Accounts)]
pub struct GetSpotPrice<'info> {
    #[account(
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
    )]
    pub pool_state: Account<'info, PoolState>,
}

/// Returns the current price always scaled by 1_000_000 (lamports × 1_000_000 per share).
/// Divide the result by 1_000_000 to get raw lamports per share.
/// During presale: returns presale_price_lamports × 1_000_000.
/// After AMM is live: computes from real reserves (sol × 1_000_000 / tokens).
pub fn handler(ctx: Context<GetSpotPrice>) -> Result<u64> {
    let state = &ctx.accounts.pool_state;

    if !state.amm_live {
        // Presale price scaled × 1_000_000 for consistency with AMM path
        return Ok(state
            .presale_price_lamports
            .checked_mul(1_000_000)
            .ok_or(MarketError::MathOverflow)?);
    }

    // Guard: virtual token reserves must be non-zero
    require!(state.virtual_token_reserves > 0, MarketError::DivisionByZero);

    // AMM spot price from virtual reserves — matches the price used by buy/sell
    let price = state
        .virtual_sol_reserves
        .checked_mul(1_000_000)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(state.virtual_token_reserves)
        .ok_or(MarketError::DivisionByZero)?;

    Ok(price)
}
