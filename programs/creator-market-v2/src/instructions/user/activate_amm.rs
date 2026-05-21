use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::AmmActivatedEvent;
use crate::state::PoolState;

#[derive(Accounts)]
pub struct ActivateAmm<'info> {
    /// Permissionless — anyone can call after presale_complete = true
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
    )]
    pub pool_state: Account<'info, PoolState>,

    /// CHECK: Pool vault ATA (token account) — we read its token balance at offset 64.
    /// Constraint validates it is the correct ATA for pool_state.
    #[account(
        constraint = pool_vault.key() == anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &pool_state.key(),
            &pool_state.mint,
            &spl_token_2022::ID,
        ) @ MarketError::InvalidTokenAccount,
    )]
    pub pool_vault: UncheckedAccount<'info>,
}

/// Reads the current token balance of pool_vault and the SOL sitting in pool_state,
/// then sets real reserves and flips amm_live = true.
///
/// Call flow (backend):
///   end_presale → (optional: move extra tokens to pool_vault) → activate_amm
///
/// SOL liquidity:  pool_state.lamports() − rent_exempt_min
///                 (the 2.5% left by end_presale stays here as AMM seed SOL)
/// Token liquidity: pool_vault token balance (unsold presale shares)
pub fn handler(ctx: Context<ActivateAmm>) -> Result<()> {
    let clock = Clock::get()?;

    require!(ctx.accounts.pool_state.presale_complete, MarketError::PresaleNotCompleted);
    require!(!ctx.accounts.pool_state.amm_live, MarketError::AmmAlreadyLive);

    // Read token balance from raw Token-2022 account data.
    // SPL Token layout: mint (32) | owner (32) | amount (8) | ...
    // amount is at byte offset 64 in both Token and Token-2022 base state.
    let token_balance: u64 = {
        let vault_data = ctx.accounts.pool_vault.data.borrow();
        require!(vault_data.len() >= 72, MarketError::InvalidTokenAccount);
        u64::from_le_bytes(
            vault_data[64..72]
                .try_into()
                .map_err(|_| MarketError::MathOverflow)?,
        )
    };

    require!(token_balance > 0, MarketError::NoTokensInVault);

    // Read SOL liquidity: pool_state lamports minus the rent-exempt minimum.
    // This is the 2.5% AMM seed SOL left by end_presale.
    let rent = Rent::get()?;
    let pool_data_len = ctx.accounts.pool_state.to_account_info().data_len();
    let rent_exempt_min = rent.minimum_balance(pool_data_len);
    let pool_lamports = ctx.accounts.pool_state.to_account_info().lamports();

    // Retained IPO escrow physically sits in pool_state too — it must NOT count as AMM liquidity.
    let retained_ipo = ctx.accounts.pool_state.retained_ipo_lamports;
    let sol_liquidity = pool_lamports
        .checked_sub(rent_exempt_min)
        .ok_or(MarketError::MathOverflow)?
        .checked_sub(retained_ipo)
        .ok_or(MarketError::MathOverflow)?;

    // Snapshot presale price before mutable borrow of pool_state.
    let presale_price = ctx.accounts.pool_state.presale_price_lamports;

    // Set virtual SOL reserves so that initial AMM price = presale price.
    // v_sol / v_tok = presale_price_lamports → price continuity at AMM activation.
    let v_tok = INITIAL_VIRTUAL_TOKEN_RESERVES;
    let v_sol_u128 = (presale_price as u128)
        .checked_mul(v_tok as u128)
        .ok_or(MarketError::MathOverflow)?;
    require!(v_sol_u128 <= u64::MAX as u128, MarketError::MathOverflow);

    let pool = &mut ctx.accounts.pool_state;
    pool.real_token_reserves = token_balance;
    pool.real_sol_reserves = sol_liquidity;
    pool.virtual_token_reserves = v_tok;
    pool.virtual_sol_reserves = v_sol_u128 as u64;
    pool.amm_live = true;

    emit!(AmmActivatedEvent {
        mint: pool.mint,
        real_token_reserves: token_balance,
        real_sol_reserves: sol_liquidity,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "AMM activated for mint {}. Tokens: {}. SOL: {} lamports.",
        pool.mint,
        token_balance,
        sol_liquidity,
    );

    Ok(())
}
