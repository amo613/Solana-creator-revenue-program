use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::PresaleEndedEvent;
use crate::state::{GlobalConfig, PoolState};
use crate::utils::transfer::sol_transfer_with_signer;

#[derive(Accounts)]
pub struct EndPresale<'info> {
    /// Admin-gated: end_presale now takes a trusted `retained_lamports` arg (IPO retention),
    /// so it must be the platform admin (the only real caller, ipoMonitorJob). The stuck-IPO
    /// fallback is the monitor's 30s retry loop.
    pub caller: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = global_config.admin == caller.key() @ MarketError::NotAuthorized,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    /// CHECK: Platform treasury receives 2.5% of presale SOL
    #[account(
        mut,
        constraint = platform_treasury.key() == global_config.platform_treasury @ MarketError::IncorrectFeeRecipient,
    )]
    pub platform_treasury: UncheckedAccount<'info>,

    /// CHECK: Creator wallet receives 95% of presale SOL
    #[account(mut)]
    pub creator_wallet: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
        constraint = pool_state.creator_wallet == creator_wallet.key() @ MarketError::NotAuthorized,
    )]
    pub pool_state: Account<'info, PoolState>,

    pub system_program: Program<'info, System>,
}

/// Distributes presale SOL (95% creator / 2.5% platform / 2.5% stays in pool as AMM seed).
/// After this call the backend invokes activate_amm to set reserves and open trading.
///
/// NOTE: The 2.5% AMM seed SOL is NOT transferred anywhere — it stays as lamports in
/// pool_state PDA. activate_amm reads pool_state.lamports() - rent_exempt_min as the
/// initial real_sol_reserves.
pub fn handler(ctx: Context<EndPresale>, retained_lamports: u64) -> Result<()> {
    let clock = Clock::get()?;

    let presale_complete = ctx.accounts.pool_state.presale_complete;
    let presale_end = ctx.accounts.pool_state.presale_end_ts;
    let presale_sold = ctx.accounts.pool_state.presale_shares_sold;
    let presale_total = ctx.accounts.pool_state.presale_total_shares;
    let total_raised = ctx.accounts.pool_state.presale_sol_raised;
    let mint_key = ctx.accounts.pool_state.mint;
    let pool_bump = ctx.accounts.pool_state.bump;

    require!(!presale_complete, MarketError::PresaleAlreadyCompleted);
    require!(
        clock.unix_timestamp > presale_end || presale_sold == presale_total,
        MarketError::PresaleStillActive
    );

    // Soft cap (NEW-IPO.md): a time-expired presale must have reached MIN_RAISE_BPS of its
    // offered shares to be allowed to pay out + list. A full sell-out always passes
    // (presale_sold == presale_total ⇒ 100% ≥ any cap). Below the cap, end_presale is
    // rejected: the presale stays presale_complete=false, the AMM never activates, and
    // buyers reclaim their SOL via refund_presale. ipoMonitorJob already refuses to call
    // this on a sub-cap raise; this guard is the on-chain backstop so no buggy or rogue
    // caller can ever force a payout on a failed IPO.
    let soft_cap_shares = (presale_total as u128)
        .checked_mul(MIN_RAISE_BPS as u128)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(MarketError::DivisionByZero)? as u64;
    require!(
        presale_sold == presale_total || presale_sold >= soft_cap_shares,
        MarketError::PresaleBelowSoftCap
    );

    let mut amm_sol_liquidity: u64 = 0;

    if total_raised > 0 {
        let rent = Rent::get()?;
        let pool_data_len = ctx.accounts.pool_state.to_account_info().data_len();
        let rent_exempt_min = rent.minimum_balance(pool_data_len);
        let pool_lamports = ctx.accounts.pool_state.to_account_info().lamports();

        let distributable = pool_lamports
            .checked_sub(rent_exempt_min)
            .ok_or(MarketError::MathOverflow)?
            .min(total_raised);

        // 2.5% stays in pool_state as seed SOL for the AMM
        amm_sol_liquidity = distributable
            .checked_mul(PRESALE_AMM_LIQUIDITY_BPS)
            .ok_or(MarketError::MathOverflow)?
            .checked_div(10_000)
            .ok_or(MarketError::DivisionByZero)?;

        // 2.5% to platform treasury
        let platform_share = distributable
            .checked_mul(PRESALE_PLATFORM_SHARE_BPS)
            .ok_or(MarketError::MathOverflow)?
            .checked_div(10_000)
            .ok_or(MarketError::DivisionByZero)?;

        // 95% to creator (remainder after the two 2.5% cuts — rounding dust stays with creator)
        let creator_share = distributable
            .checked_sub(amm_sol_liquidity)
            .ok_or(MarketError::MathOverflow)?
            .checked_sub(platform_share)
            .ok_or(MarketError::MathOverflow)?;

        // IPO-Retain: high-trust creators keep `retained_lamports` of their 95% in escrow
        // (released 25%/quarter on dividend payment, or swept to holders on default). The
        // backend passes retained_lamports = creator_share * 50% for high-trust, 0 for low-trust.
        require!(retained_lamports <= creator_share, MarketError::InvalidAllocation);
        let creator_payout = creator_share
            .checked_sub(retained_lamports)
            .ok_or(MarketError::MathOverflow)?;

        let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];

        sol_transfer_with_signer(
            &ctx.accounts.pool_state.to_account_info(),
            &ctx.accounts.platform_treasury.to_account_info(),
            &ctx.accounts.system_program.to_account_info(),
            pool_seeds,
            platform_share,
        )?;

        sol_transfer_with_signer(
            &ctx.accounts.pool_state.to_account_info(),
            &ctx.accounts.creator_wallet.to_account_info(),
            &ctx.accounts.system_program.to_account_info(),
            pool_seeds,
            creator_payout,
        )?;
        // amm_sol_liquidity AND retained_lamports stay in pool_state — no transfer needed.
        // activate_amm subtracts retained_ipo_lamports so it is NOT counted as AMM liquidity.
    }

    let unsold = presale_total.checked_sub(presale_sold).ok_or(MarketError::MathOverflow)?;

    let pool = &mut ctx.accounts.pool_state;
    pool.presale_complete = true;

    // Record retained IPO escrow (0 if nothing was raised). activate_amm subtracts this so it
    // is not swept into AMM reserves; release/sweep instructions draw it down later.
    pool.retained_ipo_lamports = if total_raised > 0 { retained_lamports } else { 0 };

    // Store unsold token count — activate_amm will set this as real_token_reserves
    // (activate_amm reads the live token balance instead, this is informational)
    if unsold > 0 {
        pool.real_token_reserves = unsold;
    }

    emit!(PresaleEndedEvent {
        mint: mint_key,
        total_sol_raised: total_raised,
        total_shares_sold: presale_sold,
        amm_sol_liquidity,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Presale ended. Raised: {} lamports. Sold: {} shares. Unsold→AMM: {}. SOL→AMM: {}",
        total_raised,
        presale_sold,
        unsold,
        amm_sol_liquidity,
    );

    Ok(())
}
