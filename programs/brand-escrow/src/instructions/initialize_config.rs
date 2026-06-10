use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

use crate::constants::*;
use crate::errors::EscrowError;
use crate::state::EscrowConfig;

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = EscrowConfig::LEN,
        seeds = [ESCROW_CONFIG_SEED],
        bump,
    )]
    pub escrow_config: Box<Account<'info, EscrowConfig>>,

    /// CHECK: stored as the fee destination; validated only as a key.
    pub platform_treasury: UncheckedAccount<'info>,

    /// The one-and-only payment mint (USDC). Pinned forever.
    pub usdc_mint: Box<Account<'info, Mint>>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<InitializeConfig>, fee_bps: u16) -> Result<()> {
    require!(fee_bps <= MAX_FEE_BPS, EscrowError::InvalidFee);

    let config = &mut ctx.accounts.escrow_config;
    config.admin = ctx.accounts.admin.key();
    config.platform_treasury = ctx.accounts.platform_treasury.key();
    config.usdc_mint = ctx.accounts.usdc_mint.key();
    config.fee_bps = fee_bps;
    config.paused = false;
    config.bump = ctx.bumps.escrow_config;

    msg!(
        "brand-escrow config initialized: admin={} treasury={} mint={} fee_bps={}",
        config.admin,
        config.platform_treasury,
        config.usdc_mint,
        fee_bps
    );
    Ok(())
}
