use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::PresaleRefundEvent;
use crate::state::{GlobalConfig, PoolState};
use crate::utils::transfer::{sol_transfer_with_signer, token_transfer_user};

/// Permissionless investor refund for a FAILED presale (NEW-IPO.md, Weg A).
///
/// A presale is "failed" when its window has expired, it was never successfully ended
/// (presale_complete == false), the AMM never activated, and fewer than MIN_RAISE_BPS of
/// the offered shares were sold (and it did not sell out). In that state the creator's
/// SOL is still sitting untouched in the pool_state PDA (end_presale never ran), so we let
/// each buyer return their presale tokens and reclaim `tokens × presale_price` lamports.
///
/// Fixed-price presale ⇒ the token balance is the receipt. The instruction is self-
/// balancing: Σ(returnable tokens) × price ≤ presale_sol_raised, so the pool cannot be
/// drained, and the rent-exempt minimum is explicitly protected.
#[derive(Accounts)]
pub struct RefundPresale<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
    )]
    pub global_config: Box<Account<'info, GlobalConfig>>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
    )]
    pub pool_state: Box<Account<'info, PoolState>>,

    /// CHECK: SPL Token-2022 mint, validated against pool_state
    #[account(
        constraint = mint.key() == pool_state.mint @ MarketError::InvalidMint,
    )]
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Pool vault — must be the ATA of the pool_state PDA for this mint
    #[account(
        mut,
        constraint = pool_vault.key() == anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &pool_state.key(),
            &pool_state.mint,
            &spl_token_2022::ID,
        ) @ MarketError::InvalidTokenAccount,
    )]
    pub pool_vault: UncheckedAccount<'info>,

    /// CHECK: Buyer's ATA for the creator token (source of the returned tokens)
    #[account(
        mut,
        constraint = buyer_token_account.key() == anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &buyer.key(),
            &pool_state.mint,
            &spl_token_2022::ID,
        ) @ MarketError::InvalidTokenAccount,
    )]
    pub buyer_token_account: UncheckedAccount<'info>,

    /// CHECK: Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<RefundPresale>, tokens_to_return: u64) -> Result<()> {
    require!(tokens_to_return > 0, MarketError::ZeroAmount);

    let clock = Clock::get()?;

    let presale_complete = ctx.accounts.pool_state.presale_complete;
    let amm_live = ctx.accounts.pool_state.amm_live;
    let presale_end = ctx.accounts.pool_state.presale_end_ts;
    let presale_total = ctx.accounts.pool_state.presale_total_shares;
    let presale_sold = ctx.accounts.pool_state.presale_shares_sold;
    let presale_price = ctx.accounts.pool_state.presale_price_lamports;
    let mint_key = ctx.accounts.pool_state.mint;
    let pool_bump = ctx.accounts.pool_state.bump;

    // ── Refund is valid ONLY on a failed presale ──────────────────────────────
    require!(clock.unix_timestamp > presale_end, MarketError::PresaleStillActive);
    require!(!presale_complete, MarketError::PresaleAlreadyCompleted); // it succeeded → no refund
    require!(!amm_live, MarketError::AmmAlreadyLive);

    let soft_cap_shares = (presale_total as u128)
        .checked_mul(MIN_RAISE_BPS as u128)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(MarketError::DivisionByZero)? as u64;
    require!(
        presale_sold < soft_cap_shares && presale_sold != presale_total,
        MarketError::PresaleNotFailed
    );

    // Refund amount = returned tokens × fixed presale price.
    let refund_lamports: u64 = (tokens_to_return as u128)
        .checked_mul(presale_price as u128)
        .ok_or(MarketError::MathOverflow)?
        .try_into()
        .map_err(|_| MarketError::MathOverflow)?;

    // ── Tokens in: buyer → pool_vault (buyer signs; SPL checks buyer has the balance) ──
    token_transfer_user(
        &ctx.accounts.buyer_token_account.to_account_info(),
        &ctx.accounts.mint.to_account_info(),
        &ctx.accounts.pool_vault.to_account_info(),
        &ctx.accounts.buyer,
        &ctx.accounts.token_program.to_account_info(),
        tokens_to_return,
        TOKEN_DECIMAL,
    )?;

    // ── SOL out: pool_state PDA → buyer. NEVER spend the rent-exempt minimum. ──
    let rent = Rent::get()?;
    let pool_data_len = ctx.accounts.pool_state.to_account_info().data_len();
    let rent_exempt_min = rent.minimum_balance(pool_data_len);
    let pool_lamports = ctx.accounts.pool_state.to_account_info().lamports();
    let available = pool_lamports
        .checked_sub(rent_exempt_min)
        .ok_or(MarketError::MathOverflow)?;
    require!(refund_lamports <= available, MarketError::InsufficientSolLiquidity);

    let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];
    sol_transfer_with_signer(
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.buyer.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        pool_seeds,
        refund_lamports,
    )?;

    // ── Bookkeeping: keep the aggregates honest as tokens come back. ───────────
    let pool = &mut ctx.accounts.pool_state;
    pool.presale_shares_sold = presale_sold.saturating_sub(tokens_to_return);
    pool.presale_sol_raised = pool.presale_sol_raised.saturating_sub(refund_lamports);

    emit!(PresaleRefundEvent {
        buyer: ctx.accounts.buyer.key(),
        mint: mint_key,
        tokens_returned: tokens_to_return,
        sol_refunded: refund_lamports,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "Refunded {} lamports to {} for {} returned tokens",
        refund_lamports,
        ctx.accounts.buyer.key(),
        tokens_to_return
    );

    Ok(())
}
