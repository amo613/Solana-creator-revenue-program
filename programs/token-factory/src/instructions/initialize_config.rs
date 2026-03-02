use anchor_lang::prelude::*;

use crate::state::{TokenFactoryConfig, TF_CONFIG_SEED};

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = TokenFactoryConfig::LEN,
        seeds = [TF_CONFIG_SEED],
        bump,
    )]
    pub config: Account<'info, TokenFactoryConfig>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitializeConfig>) -> Result<()> {
    let config = &mut ctx.accounts.config;
    config.admin = ctx.accounts.admin.key();
    config.bump = ctx.bumps.config;

    msg!("TokenFactory config initialized — admin: {}", config.admin);

    Ok(())
}
