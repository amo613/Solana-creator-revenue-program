use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::MarketError;
use crate::state::GlobalConfig;

#[derive(Accounts)]
pub struct UpdateParams<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = global_config.admin == admin.key() @ MarketError::NotAuthorized,
    )]
    pub global_config: Account<'info, GlobalConfig>,
}

pub fn handler(
    ctx: Context<UpdateParams>,
    fee_basis_points: Option<u64>,
    migration_fee_lamports: Option<u64>,
    paused: Option<bool>,
) -> Result<()> {
    let config = &mut ctx.accounts.global_config;

    if let Some(fee) = fee_basis_points {
        config.fee_basis_points = fee;
    }
    if let Some(mig_fee) = migration_fee_lamports {
        config.migration_fee_lamports = mig_fee;
    }
    if let Some(p) = paused {
        config.paused = p;
    }

    msg!("Global config updated");

    Ok(())
}
