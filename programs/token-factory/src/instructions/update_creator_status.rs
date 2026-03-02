use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::TokenFactoryError;
use crate::state::{CreatorProfile, CreatorStatus, TokenFactoryConfig, TF_CONFIG_SEED};

#[derive(Accounts)]
pub struct UpdateCreatorStatus<'info> {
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

pub fn handler(ctx: Context<UpdateCreatorStatus>, new_status: CreatorStatus) -> Result<()> {
    let profile = &mut ctx.accounts.creator_profile;
    let old_status = profile.status;

    // Only allow valid transitions
    let valid = matches!(
        (old_status, new_status),
        (CreatorStatus::VerifiedReadyForIpo, CreatorStatus::IpoActive)
            | (CreatorStatus::IpoActive, CreatorStatus::Listed)
            | (_, CreatorStatus::Suspended)
    );
    require!(valid, TokenFactoryError::InvalidCreatorStatus);

    profile.status = new_status;

    msg!(
        "Creator {} status updated: {:?} → {:?}",
        profile.creator_wallet,
        old_status,
        new_status
    );

    Ok(())
}
