use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::state::GlobalConfig;

pub const MAX_FEE_BPS: u64 = 1_000; // 10% max trading fee

#[derive(Accounts)]
pub struct InitializeGlobal<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    /// CHECK: Platform treasury wallet — receives 2.5% presale fee + 50% trading fee
    pub platform_treasury: UncheckedAccount<'info>,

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
) -> Result<()> {
    require!(fee_basis_points <= MAX_FEE_BPS, MarketError::FeeTooHigh);

    let config = &mut ctx.accounts.global_config;
    config.admin = ctx.accounts.admin.key();
    config.platform_treasury = ctx.accounts.platform_treasury.key();
    config.fee_basis_points = fee_basis_points;
    config.paused = false;
    config.bump = ctx.bumps.global_config;

    msg!("GlobalConfig v2 initialized with {} bps fee", fee_basis_points);

    Ok(())
}
