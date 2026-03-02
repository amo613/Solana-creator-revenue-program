use anchor_lang::prelude::*;
use anchor_lang::solana_program::program::invoke_signed;

use crate::constants::*;
use crate::errors::TokenFactoryError;
use crate::state::{CreatorProfile, CreatorStatus, TokenFactoryConfig, TF_CONFIG_SEED};

#[derive(Accounts)]
pub struct MintOfferedShares<'info> {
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

    /// CHECK: The SPL Token-2022 mint PDA
    #[account(
        mut,
        seeds = [MINT_SEED, creator_profile.creator_wallet.as_ref()],
        bump = creator_profile.mint_bump,
    )]
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Destination token account (typically pool_vault from creator-market)
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,

    /// CHECK: Must be Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,
}

pub fn handler(ctx: Context<MintOfferedShares>) -> Result<()> {
    let profile = &ctx.accounts.creator_profile;

    require!(
        profile.status == CreatorStatus::VerifiedReadyForIpo,
        TokenFactoryError::InvalidCreatorStatus
    );
    require!(
        !profile.offered_shares_minted,
        TokenFactoryError::OfferedSharesAlreadyMinted
    );

    let creator_wallet_key = profile.creator_wallet;
    let mint_key = ctx.accounts.mint.key();
    let mint_bump = profile.mint_bump;
    let mint_seeds: &[&[u8]] = &[MINT_SEED, creator_wallet_key.as_ref(), &[mint_bump]];

    invoke_signed(
        &spl_token_2022::instruction::mint_to(
            &spl_token_2022::ID,
            &mint_key,
            &ctx.accounts.destination.key(),
            &mint_key,
            &[],
            profile.offered_shares,
        )?,
        &[
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.destination.to_account_info(),
        ],
        &[mint_seeds],
    )?;

    let profile = &mut ctx.accounts.creator_profile;
    profile.offered_shares_minted = true;
    profile.status = CreatorStatus::IpoActive;

    msg!(
        "Minted {} offered shares to {} — status set to IpoActive",
        profile.offered_shares,
        ctx.accounts.destination.key()
    );

    Ok(())
}
