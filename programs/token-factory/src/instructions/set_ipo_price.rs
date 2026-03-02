use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::TokenFactoryError;
use crate::state::{CreatorProfile, CreatorStatus, TokenFactoryConfig, TF_CONFIG_SEED};

#[derive(Accounts)]
pub struct SetIpoPrice<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [TF_CONFIG_SEED],
        bump = config.bump,
        constraint = config.admin == admin.key() @ TokenFactoryError::NotAuthorized,
    )]
    pub config: Account<'info, TokenFactoryConfig>,

    #[account(
        mut,
        seeds = [CREATOR_PROFILE_SEED, creator_profile.creator_wallet.as_ref()],
        bump = creator_profile.bump,
    )]
    pub creator_profile: Account<'info, CreatorProfile>,
}

pub fn handler(ctx: Context<SetIpoPrice>, ipo_price_lamports: u64) -> Result<()> {
    require!(ipo_price_lamports > 0, TokenFactoryError::InvalidIpoPrice);

    let profile = &mut ctx.accounts.creator_profile;

    require!(
        profile.status == CreatorStatus::PendingVerification,
        TokenFactoryError::InvalidCreatorStatus
    );

    profile.ipo_price_lamports = ipo_price_lamports;
    profile.status = CreatorStatus::VerifiedReadyForIpo;

    msg!(
        "IPO price set to {} lamports per share for creator {}",
        ipo_price_lamports,
        profile.creator_wallet
    );

    Ok(())
}
