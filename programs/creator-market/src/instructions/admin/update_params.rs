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

    /// CHECK: Optional new Raydium liquidity treasury. Validated by constraint when Some.
    pub raydium_liquidity_treasury: Option<UncheckedAccount<'info>>,
}

pub fn handler(
    ctx: Context<UpdateParams>,
    fee_basis_points: Option<u64>,
    migration_fee_lamports: Option<u64>,
    paused: Option<bool>,
    raydium_liquidity_treasury: Option<Pubkey>,
) -> Result<()> {
    use super::initialize_global::{MAX_FEE_BPS, MAX_MIGRATION_FEE};

    let config = &mut ctx.accounts.global_config;

    if let Some(fee) = fee_basis_points {
        require!(fee <= MAX_FEE_BPS, MarketError::FeeTooHigh);
        config.fee_basis_points = fee;
    }
    if let Some(mig_fee) = migration_fee_lamports {
        require!(mig_fee <= MAX_MIGRATION_FEE, MarketError::FeeTooHigh);
        config.migration_fee_lamports = mig_fee;
    }
    if let Some(p) = paused {
        config.paused = p;
    }
    if let Some(rlt) = raydium_liquidity_treasury {
        config.raydium_liquidity_treasury = rlt;
    }

    msg!("Global config updated");

    Ok(())
}
