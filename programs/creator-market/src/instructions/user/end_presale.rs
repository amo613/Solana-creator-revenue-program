use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::PresaleEndedEvent;
use crate::state::{GlobalConfig, PoolState};
use crate::utils::transfer::sol_transfer_with_signer;

#[derive(Accounts)]
pub struct EndPresale<'info> {
    #[account(mut)]
    pub caller: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    /// CHECK: Platform treasury receives 2.5% presale fee
    #[account(
        mut,
        constraint = platform_treasury.key() == global_config.platform_treasury @ MarketError::IncorrectFeeRecipient,
    )]
    pub platform_treasury: UncheckedAccount<'info>,

    /// CHECK: Raydium liquidity treasury receives 2.5% for pool seeding
    #[account(
        mut,
        constraint = raydium_liquidity_treasury.key() == global_config.raydium_liquidity_treasury @ MarketError::IncorrectFeeRecipient,
    )]
    pub raydium_liquidity_treasury: UncheckedAccount<'info>,

    /// CHECK: Creator wallet receives 95% presale proceeds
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

/// NOTE: This instruction does NOT update CreatorProfile.status in token-factory.
/// The backend's IpoMonitorJob handles the full flow:
///   end_presale → migrate_to_raydium → DB status = LISTED
/// A CPI to token-factory would add cross-program complexity for V1;
/// revisit if on-chain status queries become critical.
pub fn handler(ctx: Context<EndPresale>) -> Result<()> {
    let clock = Clock::get()?;

    // Read values upfront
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

    if total_raised > 0 {
        let rent = Rent::get()?;
        let pool_data_len = ctx.accounts.pool_state.to_account_info().data_len();
        let rent_exempt_min = rent.minimum_balance(pool_data_len);
        let pool_lamports = ctx.accounts.pool_state.to_account_info().lamports();

        let distributable = pool_lamports
            .checked_sub(rent_exempt_min)
            .ok_or(MarketError::MathOverflow)?
            .min(total_raised);

        // 95 / 2.5 / 2.5 split. Rounding dust goes to creator (last transfer).
        let raydium_share = distributable
            .checked_mul(PRESALE_RAYDIUM_SHARE_BPS)
            .ok_or(MarketError::MathOverflow)?
            .checked_div(10_000)
            .ok_or(MarketError::DivisionByZero)?;
        let platform_share = distributable
            .checked_mul(PRESALE_PLATFORM_SHARE_BPS)
            .ok_or(MarketError::MathOverflow)?
            .checked_div(10_000)
            .ok_or(MarketError::DivisionByZero)?;
        let creator_share = distributable
            .checked_sub(raydium_share)
            .ok_or(MarketError::MathOverflow)?
            .checked_sub(platform_share)
            .ok_or(MarketError::MathOverflow)?;

        let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];

        sol_transfer_with_signer(
            &ctx.accounts.pool_state.to_account_info(),
            &ctx.accounts.raydium_liquidity_treasury.to_account_info(),
            &ctx.accounts.system_program.to_account_info(),
            pool_seeds,
            raydium_share,
        )?;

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
            creator_share,
        )?;
    }

    let unsold = presale_total.checked_sub(presale_sold).ok_or(MarketError::MathOverflow)?;

    let pool = &mut ctx.accounts.pool_state;
    pool.presale_complete = true;

    if unsold > 0 {
        pool.real_token_reserves = unsold;
        // curve_active stays false — migrate_to_raydium will handle post-IPO trading
    }

    emit!(PresaleEndedEvent {
        mint: mint_key,
        total_sol_raised: total_raised,
        total_shares_sold: presale_sold,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Presale ended. SOL raised: {}. Shares sold: {}. Unsold (→ curve): {}",
        total_raised,
        presale_sold,
        unsold
    );

    Ok(())
}
