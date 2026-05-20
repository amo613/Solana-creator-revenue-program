use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::LpThresholdSetEvent;
use crate::state::{GlobalConfig, LpVaultState, PoolState};

#[derive(Accounts)]
pub struct SetLpThreshold<'info> {
    pub admin: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = global_config.admin == admin.key() @ MarketError::NotAuthorized,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    #[account(
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
    )]
    pub pool_state: Box<Account<'info, PoolState>>,

    #[account(
        mut,
        seeds = [LP_VAULT_SEED, pool_state.key().as_ref()],
        bump = lp_vault_state.bump,
        constraint = lp_vault_state.pool_state == pool_state.key() @ MarketError::LpVaultPoolMismatch,
    )]
    pub lp_vault_state: Box<Account<'info, LpVaultState>>,
}

/// Admin-only. Sets the per-pool LP weight-curve inflection point (lamports).
///
/// `threshold_lam == 0` is allowed (resets to the 40 SOL default). Any non-zero
/// value must fall within [LP_THRESHOLD_MIN_LAM, LP_THRESHOLD_MAX_LAM].
///
/// Locked once the first LP position exists (`lp_count > 0`) so changing the curve
/// can never retroactively dilute LPs who already deposited under the old shape.
pub fn handler(ctx: Context<SetLpThreshold>, threshold_lam: u64) -> Result<()> {
    require!(
        threshold_lam == 0
            || (threshold_lam >= LP_THRESHOLD_MIN_LAM && threshold_lam <= LP_THRESHOLD_MAX_LAM),
        MarketError::LpThresholdOutOfRange
    );

    require!(
        ctx.accounts.lp_vault_state.lp_count == 0,
        MarketError::LpThresholdLocked
    );

    ctx.accounts.lp_vault_state.lp_threshold_lam = threshold_lam;

    emit!(LpThresholdSetEvent {
        pool_state: ctx.accounts.pool_state.key(),
        threshold_lam,
        timestamp: Clock::get()?.unix_timestamp,
    });

    msg!(
        "LP threshold set to {} lamports for pool {}",
        threshold_lam,
        ctx.accounts.pool_state.key()
    );

    Ok(())
}
