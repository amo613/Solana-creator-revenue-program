use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    program::invoke,
    instruction::{Instruction, AccountMeta},
};
use anchor_spl::associated_token::AssociatedToken;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::PresaleBuyEvent;
use crate::state::{GlobalConfig, PoolState};
use crate::utils::transfer::{sol_transfer_from_user, token_transfer_with_signer};

#[derive(Accounts)]
pub struct BuyPresale<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = !global_config.paused @ MarketError::PlatformPaused,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
    )]
    pub pool_state: Account<'info, PoolState>,

    /// CHECK: The SPL Token-2022 mint, validated against pool_state
    #[account(
        constraint = mint.key() == pool_state.mint @ MarketError::InvalidMint,
    )]
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Pool vault — must be the ATA of pool_state PDA for this mint
    #[account(
        mut,
        constraint = pool_vault.key() == anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &pool_state.key(),
            &pool_state.mint,
            &spl_token_2022::ID,
        ) @ MarketError::InvalidTokenAccount,
    )]
    pub pool_vault: UncheckedAccount<'info>,

    /// CHECK: Buyer's ATA for the creator token, validated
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

    pub associated_token_program: Program<'info, AssociatedToken>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<BuyPresale>, tokens_to_buy: u64) -> Result<()> {
    let clock = Clock::get()?;

    // Read all values upfront to avoid borrow conflicts
    let presale_complete = ctx.accounts.pool_state.presale_complete;
    let curve_active = ctx.accounts.pool_state.curve_active;
    let presale_start = ctx.accounts.pool_state.presale_start_ts;
    let presale_end = ctx.accounts.pool_state.presale_end_ts;
    let presale_total = ctx.accounts.pool_state.presale_total_shares;
    let presale_sold = ctx.accounts.pool_state.presale_shares_sold;
    let presale_price = ctx.accounts.pool_state.presale_price_lamports;
    let mint_key = ctx.accounts.pool_state.mint;
    let pool_bump = ctx.accounts.pool_state.bump;

    require!(!presale_complete, MarketError::PresaleAlreadyCompleted);
    require!(!curve_active, MarketError::CurveAlreadyCompleted);
    require!(clock.unix_timestamp >= presale_start, MarketError::PresaleNotStarted);
    require!(clock.unix_timestamp <= presale_end, MarketError::PresaleAlreadyEnded);

    let remaining = presale_total.checked_sub(presale_sold).ok_or(MarketError::MathOverflow)?;
    require!(tokens_to_buy <= remaining, MarketError::ExceedsPresaleAllocation);

    let cost = (tokens_to_buy as u128)
        .checked_mul(presale_price as u128)
        .ok_or(MarketError::MathOverflow)?;
    let cost: u64 = cost.try_into().map_err(|_| MarketError::MathOverflow)?;

    // Create buyer ATA if it doesn't exist (idempotent)
    let create_ata_ix = Instruction {
        program_id: *ctx.accounts.associated_token_program.key,
        accounts: vec![
            AccountMeta::new(ctx.accounts.buyer.key(), true),
            AccountMeta::new(ctx.accounts.buyer_token_account.key(), false),
            AccountMeta::new_readonly(ctx.accounts.buyer.key(), false),
            AccountMeta::new_readonly(ctx.accounts.mint.key(), false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(spl_token_2022::ID, false),
        ],
        data: vec![1],
    };
    invoke(
        &create_ata_ix,
        &[
            ctx.accounts.buyer.to_account_info(),
            ctx.accounts.buyer_token_account.to_account_info(),
            ctx.accounts.buyer.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    // Transfer SOL from buyer → pool_state PDA
    sol_transfer_from_user(
        &ctx.accounts.buyer,
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        cost,
    )?;

    // Transfer tokens from pool_vault → buyer ATA (signed by pool_state PDA)
    let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];

    token_transfer_with_signer(
        &ctx.accounts.pool_vault.to_account_info(),
        &ctx.accounts.mint.to_account_info(),
        &ctx.accounts.buyer_token_account.to_account_info(),
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.token_program.to_account_info(),
        pool_seeds,
        tokens_to_buy,
        TOKEN_DECIMAL,
    )?;

    // Now mutate state
    let pool = &mut ctx.accounts.pool_state;
    pool.presale_shares_sold = presale_sold
        .checked_add(tokens_to_buy)
        .ok_or(MarketError::MathOverflow)?;
    pool.presale_sol_raised = pool
        .presale_sol_raised
        .checked_add(cost)
        .ok_or(MarketError::MathOverflow)?;

    let new_remaining = presale_total
        .checked_sub(pool.presale_shares_sold)
        .ok_or(MarketError::MathOverflow)?;

    emit!(PresaleBuyEvent {
        buyer: ctx.accounts.buyer.key(),
        mint: mint_key,
        tokens_bought: tokens_to_buy,
        sol_paid: cost,
        remaining_presale_shares: new_remaining,
        timestamp: clock.unix_timestamp,
    });

    if pool.presale_shares_sold == presale_total {
        msg!("Presale sold out — call end_presale to distribute SOL and activate curve");
    }

    Ok(())
}
