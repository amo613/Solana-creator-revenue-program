use anchor_lang::prelude::*;

use crate::constants::*;
use crate::state::GlobalConfig;

#[derive(Accounts)]
pub struct InitializeGlobal<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    /// CHECK: Platform treasury wallet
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
    migration_fee_lamports: u64,
) -> Result<()> {
    let config = &mut ctx.accounts.global_config;
    config.admin = ctx.accounts.admin.key();
    config.platform_treasury = ctx.accounts.platform_treasury.key();
    config.fee_basis_points = fee_basis_points;
    config.migration_fee_lamports = migration_fee_lamports;
    config.paused = false;
    config.bump = ctx.bumps.global_config;

    msg!("Global config initialized with {} bps fee", fee_basis_points);

    Ok(())
}
