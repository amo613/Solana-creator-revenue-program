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

/// Returns the current price in lamports per share (scaled by 1_000_000).
/// During presale: returns the fixed IPO price.
/// After AMM is live: computes from real reserves (sol / tokens * 1_000_000).
pub fn handler(ctx: Context<GetSpotPrice>) -> Result<u64> {
    let state = &ctx.accounts.pool_state;

    if !state.amm_live {
        // Presale price (fixed)
        return Ok(state.presale_price_lamports);
    }

    // AMM spot price: lamports per share × 1_000_000 for precision
    let price = state
        .real_sol_reserves
        .checked_mul(1_000_000)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(state.real_token_reserves)
        .ok_or(MarketError::DivisionByZero)?;

    Ok(price)
}
