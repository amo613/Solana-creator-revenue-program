use anchor_lang::prelude::*;
use anchor_lang::solana_program::program::invoke;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::LpWithdrawEvent;
use crate::state::{GlobalConfig, LpNftPosition, LpVaultState, PoolState};
use crate::utils::lp_math::calc_pending_fees;
use crate::utils::transfer::sol_transfer_with_signer;

#[derive(Accounts)]
pub struct WithdrawLiquidity<'info> {
    #[account(mut)]
    pub withdrawer: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = !global_config.paused @ MarketError::PlatformPaused,
    )]
    pub global_config: Box<Account<'info, GlobalConfig>>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
        constraint = pool_state.amm_live @ MarketError::AmmNotLive,
    )]
    pub pool_state: Box<Account<'info, PoolState>>,

    #[account(
        mut,
        seeds = [LP_VAULT_SEED, pool_state.key().as_ref()],
        bump = lp_vault_state.bump,
        constraint = lp_vault_state.pool_state == pool_state.key() @ MarketError::LpVaultPoolMismatch,
    )]
    pub lp_vault_state: Box<Account<'info, LpVaultState>>,

    #[account(
        mut,
        seeds = [LP_NFT_POSITION_SEED, lp_nft_position.nft_mint.as_ref()],
        bump = lp_nft_position.bump,
        constraint = lp_nft_position.pool_state == pool_state.key() @ MarketError::LpVaultPoolMismatch,
        close = withdrawer,
    )]
    pub lp_nft_position: Box<Account<'info, LpNftPosition>>,

    /// CHECK: Withdrawer's ATA for the LP NFT — balance verified in handler
    #[account(
        mut,
        constraint = withdrawer_nft_ata.key() == anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &withdrawer.key(),
            &lp_nft_position.nft_mint,
            &spl_token_2022::ID,
        ) @ MarketError::LpNotNftOwner,
    )]
    pub withdrawer_nft_ata: UncheckedAccount<'info>,

    /// CHECK: The LP NFT mint — validated against position in handler
    #[account(
        mut,
        constraint = nft_mint.key() == lp_nft_position.nft_mint @ MarketError::InvalidMint,
    )]
    pub nft_mint: UncheckedAccount<'info>,

    /// CHECK: Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<WithdrawLiquidity>) -> Result<()> {
    let clock = Clock::get()?;

    // Enforce 7-day lock
    require!(
        clock.unix_timestamp >= ctx.accounts.lp_nft_position.locked_until,
        MarketError::LpWithdrawLocked
    );

    // Verify withdrawer holds the LP NFT (raw Token-2022 account: amount at offset 64)
    {
        let ata_data = ctx.accounts.withdrawer_nft_ata.data.borrow();
        require!(ata_data.len() >= 72, MarketError::InvalidTokenAccount);
        let balance = u64::from_le_bytes(
            ata_data[64..72]
                .try_into()
                .map_err(|_| MarketError::MathOverflow)?,
        );
        require!(balance >= 1, MarketError::LpNotNftOwner);
    }

    let mint_key = ctx.accounts.pool_state.mint;
    let pool_bump = ctx.accounts.pool_state.bump;
    let nft_mint_key = ctx.accounts.lp_nft_position.nft_mint;
    let sol_amount = ctx.accounts.lp_nft_position.sol_amount;
    let fixed_weight = ctx.accounts.lp_nft_position.fixed_weight;
    let current_acc = ctx.accounts.pool_state.reward_per_weight_acc;
    let checkpoint = ctx.accounts.lp_nft_position.reward_checkpoint;

    // Check pool has enough real SOL and remains above the 1 SOL floor after withdrawal
    let reserves_after = ctx.accounts.pool_state.real_sol_reserves
        .checked_sub(sol_amount)
        .ok_or(MarketError::LpPoolFloorBreached)?;
    require!(reserves_after >= LP_MIN_POOL_SOL_FLOOR, MarketError::LpPoolFloorBreached);

    // Auto-claim any pending fees before closing position
    let pending_fees = calc_pending_fees(fixed_weight, current_acc, checkpoint)?;

    let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];

    // Transfer pending fees (if any)
    if pending_fees > 0 {
        sol_transfer_with_signer(
            &ctx.accounts.pool_state.to_account_info(),
            &ctx.accounts.withdrawer.to_account_info(),
            &ctx.accounts.system_program.to_account_info(),
            pool_seeds,
            pending_fees,
        )?;
        let old_lp_fees = ctx.accounts.pool_state.lp_fees_claimable;
        ctx.accounts.pool_state.lp_fees_claimable = old_lp_fees
            .checked_sub(pending_fees)
            .ok_or(MarketError::MathOverflow)?;
    }

    // --- Burn the LP NFT (withdrawer signs as token account authority) ---
    invoke(
        &spl_token_2022::instruction::burn(
            &spl_token_2022::ID,
            ctx.accounts.withdrawer_nft_ata.key,
            ctx.accounts.nft_mint.key,
            ctx.accounts.withdrawer.key,
            &[],
            1,
        )?,
        &[
            ctx.accounts.withdrawer_nft_ata.to_account_info(),
            ctx.accounts.nft_mint.to_account_info(),
            ctx.accounts.withdrawer.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    // Return deposited SOL to withdrawer
    sol_transfer_with_signer(
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.withdrawer.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        pool_seeds,
        sol_amount,
    )?;

    // Update pool_state reserves
    let old_r_sol = ctx.accounts.pool_state.real_sol_reserves;
    ctx.accounts.pool_state.real_sol_reserves = old_r_sol
        .checked_sub(sol_amount)
        .ok_or(MarketError::MathOverflow)?;

    // Update LP vault totals
    let vault = &mut ctx.accounts.lp_vault_state;
    vault.total_lp_sol_deposited = vault.total_lp_sol_deposited
        .checked_sub(sol_amount)
        .ok_or(MarketError::MathOverflow)?;
    vault.total_weight_in_pool = vault.total_weight_in_pool
        .checked_sub(fixed_weight)
        .ok_or(MarketError::MathOverflow)?;
    vault.lp_count = vault.lp_count
        .checked_sub(1)
        .ok_or(MarketError::MathOverflow)?;
    // next_l_value is monotonic — never decremented

    emit!(LpWithdrawEvent {
        withdrawer: ctx.accounts.withdrawer.key(),
        mint: mint_key,
        nft_mint: nft_mint_key,
        sol_returned: sol_amount,
        fees_auto_claimed: pending_fees,
        timestamp: clock.unix_timestamp,
    });

    Ok(())
}
