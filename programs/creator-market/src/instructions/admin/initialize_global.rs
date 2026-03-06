use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::state::GlobalConfig;

pub const MAX_FEE_BPS: u64 = 1_000; // 10%
pub const MAX_MIGRATION_FEE: u64 = 1_000_000_000; // 1 SOL

#[derive(Accounts)]
pub struct InitializeGlobal<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    /// CHECK: Platform treasury wallet
    pub platform_treasury: UncheckedAccount<'info>,

    /// CHECK: Raydium liquidity treasury — receives 2.5% of presale SOL for Raydium pool seeding
    pub raydium_liquidity_treasury: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        space = GlobalConfig::LEN,
        seeds = [GLOBAL_SEED],
        bump,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<InitializeGlobal>,
    fee_basis_points: u64,
    migration_fee_lamports: u64,
) -> Result<()> {
    require!(fee_basis_points <= MAX_FEE_BPS, MarketError::FeeTooHigh);
    require!(migration_fee_lamports <= MAX_MIGRATION_FEE, MarketError::FeeTooHigh);

    let config = &mut ctx.accounts.global_config;
    config.admin = ctx.accounts.admin.key();
    config.platform_treasury = ctx.accounts.platform_treasury.key();
    config.raydium_liquidity_treasury = ctx.accounts.raydium_liquidity_treasury.key();
    config.fee_basis_points = fee_basis_points;
    config.migration_fee_lamports = migration_fee_lamports;
    config.paused = false;
    config.bump = ctx.bumps.global_config;

    msg!("Global config initialized with {} bps fee", fee_basis_points);

    Ok(())
}
