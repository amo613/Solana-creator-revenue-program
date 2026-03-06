use anchor_lang::prelude::*;

use crate::state::{VestingConfig, VESTING_CONFIG_SEED};

#[derive(Accounts)]
pub struct InitializeVestingConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = VestingConfig::LEN,
        seeds = [VESTING_CONFIG_SEED],
        bump,
    )]
    pub vesting_config: Account<'info, VestingConfig>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitializeVestingConfig>) -> Result<()> {
    let config = &mut ctx.accounts.vesting_config;
    config.admin = ctx.accounts.admin.key();
    config.bump = ctx.bumps.vesting_config;

    msg!("Vesting config initialized, admin: {}", ctx.accounts.admin.key());

    Ok(())
}
