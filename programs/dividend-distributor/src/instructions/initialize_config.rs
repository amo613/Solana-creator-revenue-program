use anchor_lang::prelude::*;

use crate::state::{DividendConfig, DD_CONFIG_SEED};

#[derive(Accounts)]
pub struct InitializeDdConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = DividendConfig::LEN,
        seeds = [DD_CONFIG_SEED],
        bump,
    )]
    pub config: Account<'info, DividendConfig>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitializeDdConfig>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.bump = ctx.bumps.config;

    msg!("DividendDistributor config initialized — admin: {}", config.admin);

    Ok(())
}
