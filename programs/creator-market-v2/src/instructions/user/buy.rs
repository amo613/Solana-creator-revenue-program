use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::TradeEvent;
use crate::state::{GlobalConfig, LpVaultState, PoolState};
use crate::utils::calc::calc_amount_out;
use crate::utils::transfer::{sol_transfer_from_user, token_transfer_with_signer};

const ZERO_KEY: Pubkey = Pubkey::new_from_array([0u8; 32]);

#[derive(Accounts)]
pub struct Buy<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = !global_config.paused @ MarketError::PlatformPaused,
    )]
    pub global_config: Box<Account<'info, GlobalConfig>>,

    /// CHECK: Platform treasury receives 50% of trading fee
    #[account(
        mut,
        constraint = global_config.platform_treasury == fee_recipient.key() @ MarketError::IncorrectFeeRecipient,
    )]
    pub fee_recipient: AccountInfo<'info>,

    /// CHECK: Creator wallet receives 30% of trading fee
    #[account(
        mut,
        constraint = pool_state.creator_wallet == creator_wallet.key() @ MarketError::NotAuthorized,
    )]
    pub creator_wallet: AccountInfo<'info>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
    )]
    pub pool_state: Box<Account<'info, PoolState>>,

    // init_if_needed: creates the LP vault for pools that predate the LP upgrade.
    // Seeds are deterministic so no authorization is needed.
    #[account(
        init_if_needed,
        payer = user,
        space = LpVaultState::LEN,
        seeds = [LP_VAULT_SEED, pool_state.key().as_ref()],
        bump,
    )]
    pub lp_vault_state: Account<'info, LpVaultState>,

    /// CHECK: SPL Token-2022 mint, validated against pool_state
    #[account(
        constraint = mint.key() == pool_state.mint @ MarketError::InvalidMint,
    )]
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Pool vault — must be ATA of pool_state PDA for this mint
    #[account(
        mut,
        constraint = pool_vault.key() == anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &pool_state.key(),
            &pool_state.mint,
            &spl_token_2022::ID,
        ) @ MarketError::InvalidTokenAccount,
    )]
    pub pool_vault: UncheckedAccount<'info>,

    /// CHECK: User's ATA for the creator token
    #[account(
        mut,
        constraint = user_token_account.key() == anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &user.key(),
            &pool_state.mint,
            &spl_token_2022::ID,
        ) @ MarketError::InvalidTokenAccount,
    )]
    pub user_token_account: UncheckedAccount<'info>,

    /// CHECK: Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler<'info>(
    ctx: Context<'_, '_, '_, 'info, Buy<'info>>,
    amount: u64,
    max_sol_cost: u64,
    min_tokens_out: u64,
) -> Result<()> {
    let clock = Clock::get()?;

    // Bootstrap LP vault for pools that predate the LP upgrade (pool_state = default means fresh init).
    if ctx.accounts.lp_vault_state.pool_state == ZERO_KEY {
        let vault = &mut ctx.accounts.lp_vault_state;
        vault.pool_state = ctx.accounts.pool_state.key();
        vault.next_l_value = 0;
        vault.total_lp_sol_deposited = 0;
        vault.total_lp_fees_ever = 0;
        vault.total_weight_in_pool = 0;
        vault.lp_fee_bps = LP_DEFAULT_FEE_BPS;
        vault.lp_count = 0;
        vault.lp_threshold_lam = 0; // pre-upgrade pool → default 40 SOL curve
        vault.bump = ctx.bumps.lp_vault_state;
    }

    let amm_live = ctx.accounts.pool_state.amm_live;
    let v_sol = ctx.accounts.pool_state.virtual_sol_reserves;
    let v_tok = ctx.accounts.pool_state.virtual_token_reserves;
    let r_sol = ctx.accounts.pool_state.real_sol_reserves;
    let r_tok = ctx.accounts.pool_state.real_token_reserves;
    let mint_key = ctx.accounts.pool_state.mint;
    let pool_bump = ctx.accounts.pool_state.bump;
    let old_creator_rev = ctx.accounts.pool_state.creator_revenue_accumulated;
    let old_fee_escrow = ctx.accounts.pool_state.creator_fee_escrow_lamports;
    let old_lp_fees = ctx.accounts.pool_state.lp_fees_claimable;
    let old_acc = ctx.accounts.pool_state.reward_per_weight_acc;
    let fee_bps = ctx.accounts.global_config.fee_basis_points;
    let total_weight = ctx.accounts.lp_vault_state.total_weight_in_pool;

    // Single gating check — AMM must be live (presale complete + activate_amm called)
    require!(amm_live, MarketError::AmmNotLive);

    // Buy: fee-on-input (deducted from SOL before AMM calculation)
    let (tokens_out, total_fee) = calc_amount_out(amount, v_sol, v_tok, fee_bps)?;
    require!(tokens_out > 0, MarketError::ReturnAmountTooSmall);
    require!(tokens_out >= min_tokens_out, MarketError::ReturnAmountTooSmall);
    require!(amount <= max_sol_cost, MarketError::MaxSolCostExceeded);

    let sol_after_fee = amount.checked_sub(total_fee).ok_or(MarketError::MathOverflow)?;

    // Fee split: 35% platform, 30% creator, 35% LP pool
    let platform_fee = total_fee
        .checked_mul(TRADING_FEE_PLATFORM_SHARE_BPS)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(MarketError::DivisionByZero)?;
    let creator_fee = total_fee
        .checked_mul(TRADING_FEE_CREATOR_SHARE_BPS)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(MarketError::DivisionByZero)?;
    let lp_fee = total_fee
        .checked_sub(platform_fee)
        .ok_or(MarketError::MathOverflow)?
        .checked_sub(creator_fee)
        .ok_or(MarketError::MathOverflow)?;

    // SOL in: user → pool_state PDA (net + lp_fee + creator_fee). A1: the creator's 30% fee is
    // NO LONGER paid to creator_wallet — it stays in the pool (tracked by creator_fee_escrow_lamports)
    // and is released on dividend payment or swept to holders on default. Only the platform fee leaves.
    sol_transfer_from_user(
        &ctx.accounts.user,
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        sol_after_fee
            .checked_add(lp_fee)
            .ok_or(MarketError::MathOverflow)?
            .checked_add(creator_fee)
            .ok_or(MarketError::MathOverflow)?,
    )?;
    sol_transfer_from_user(
        &ctx.accounts.user,
        &ctx.accounts.fee_recipient,
        &ctx.accounts.system_program.to_account_info(),
        platform_fee,
    )?;

    // Tokens out: pool_vault → user (signed by pool_state PDA)
    let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];
    token_transfer_with_signer(
        &ctx.accounts.pool_vault.to_account_info(),
        &ctx.accounts.mint.to_account_info(),
        &ctx.accounts.user_token_account.to_account_info(),
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.token_program.to_account_info(),
        pool_seeds,
        tokens_out,
        TOKEN_DECIMAL,
    )?;

    // LP accumulator update — uses LP_PRECISION=10^12 for maximum fee precision
    let (new_acc, new_lp_fees, lp_fee_to_reserves) = if total_weight > 0 {
        let acc_delta = (lp_fee as u128)
            .checked_mul(LP_PRECISION)
            .ok_or(MarketError::MathOverflow)?
            .checked_div(total_weight)
            .ok_or(MarketError::DivisionByZero)?;
        (
            old_acc.checked_add(acc_delta).ok_or(MarketError::MathOverflow)?,
            old_lp_fees.checked_add(lp_fee).ok_or(MarketError::MathOverflow)?,
            0u64,
        )
    } else {
        // No LPs: lp_fee deepens the pool instead of sitting unclaimed
        (old_acc, old_lp_fees, lp_fee)
    };

    // Update AMM reserves
    let pool = &mut ctx.accounts.pool_state;
    pool.virtual_sol_reserves = v_sol.checked_add(sol_after_fee).ok_or(MarketError::MathOverflow)?;
    pool.virtual_token_reserves = v_tok.checked_sub(tokens_out).ok_or(MarketError::MathOverflow)?;
    pool.real_sol_reserves = r_sol
        .checked_add(sol_after_fee)
        .ok_or(MarketError::MathOverflow)?
        .checked_add(lp_fee_to_reserves) // 0 when LPs active, lp_fee when no LPs
        .ok_or(MarketError::MathOverflow)?;
    pool.real_token_reserves = r_tok.checked_sub(tokens_out).ok_or(MarketError::MathOverflow)?;
    pool.creator_revenue_accumulated = old_creator_rev
        .checked_add(creator_fee)
        .ok_or(MarketError::MathOverflow)?;
    // A1: the creator fee now accrues in-pool as a real, releasable/sweepable balance.
    pool.creator_fee_escrow_lamports = old_fee_escrow
        .checked_add(creator_fee)
        .ok_or(MarketError::MathOverflow)?;
    pool.lp_fees_claimable = new_lp_fees;
    pool.reward_per_weight_acc = new_acc;

    // Update vault fee stats when LPs are active
    if total_weight > 0 {
        ctx.accounts.lp_vault_state.total_lp_fees_ever =
            ctx.accounts.lp_vault_state.total_lp_fees_ever.saturating_add(lp_fee);
    }

    // Scale price by 1_000_000 to match get_spot_price precision (lamports × 1_000_000 / token).
    // tokens_out > 0 is guaranteed by require! above. Saturate to u64::MAX on overflow
    // rather than emitting 0 (preserves signal for indexers).
    let price = amount
        .checked_mul(1_000_000)
        .and_then(|scaled| scaled.checked_div(tokens_out))
        .unwrap_or(u64::MAX);

    emit!(TradeEvent {
        trader: ctx.accounts.user.key(),
        mint: mint_key,
        is_buy: true,
        token_amount: tokens_out,
        sol_amount: amount,
        price_per_token: price,
        timestamp: clock.unix_timestamp,
    });

    Ok(())
}
