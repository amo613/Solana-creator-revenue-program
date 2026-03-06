use anchor_lang::prelude::*;
use anchor_lang::solana_program::program::{invoke, invoke_signed};
use anchor_lang::solana_program::instruction::{Instruction, AccountMeta};
use spl_token_2022::extension::StateWithExtensions;
use spl_token_2022::state::Mint as SplMint;

use crate::constants::*;
use crate::errors::TokenFactoryError;
use crate::state::{CreatorProfile, TokenFactoryConfig, TF_CONFIG_SEED};

#[derive(Accounts)]
pub struct ReleaseReserveVault<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [TF_CONFIG_SEED],
        bump = config.bump,
        constraint = config.admin == admin.key() @ TokenFactoryError::NotAuthorized,
    )]
    pub config: Account<'info, TokenFactoryConfig>,

    #[account(
        seeds = [CREATOR_PROFILE_SEED, creator_profile.creator_wallet.as_ref()],
        bump = creator_profile.bump,
    )]
    pub creator_profile: Account<'info, CreatorProfile>,

    /// CHECK: Token-2022 mint for this creator
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Reserve vault — ATA of config PDA for this mint
    #[account(mut)]
    pub reserve_vault: UncheckedAccount<'info>,

    /// CHECK: Destination wallet (owner of destination ATA, e.g. admin pubkey)
    pub destination_owner: UncheckedAccount<'info>,

    /// CHECK: Destination ATA — created idempotently if needed
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,

    /// CHECK: Token-2022 program
    pub token_2022_program: UncheckedAccount<'info>,

    /// CHECK: Associated token program (for idempotent ATA creation)
    pub associated_token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<ReleaseReserveVault>) -> Result<()> {
    let config_key = ctx.accounts.config.key();
    let mint_key = ctx.accounts.creator_profile.mint;

    // Validate: mint matches creator_profile
    require!(
        ctx.accounts.mint.key() == mint_key,
        TokenFactoryError::InvalidTokenAccount
    );

    // Validate: reserve_vault is the correct ATA(config, mint, token_2022)
    let expected_vault =
        anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &config_key,
            &mint_key,
            &spl_token_2022::ID,
        );
    require!(
        ctx.accounts.reserve_vault.key() == expected_vault,
        TokenFactoryError::InvalidTokenAccount
    );

    // Validate: destination is the correct ATA(destination_owner, mint, token_2022)
    let expected_dest =
        anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &ctx.accounts.destination_owner.key(),
            &mint_key,
            &spl_token_2022::ID,
        );
    require!(
        ctx.accounts.destination.key() == expected_dest,
        TokenFactoryError::InvalidTokenAccount
    );

    // Step 1: Create destination ATA idempotently (CreateIdempotent = instruction data [1])
    let create_dest_ix = Instruction {
        program_id: *ctx.accounts.associated_token_program.key,
        accounts: vec![
            AccountMeta::new(ctx.accounts.admin.key(), true),
            AccountMeta::new(ctx.accounts.destination.key(), false),
            AccountMeta::new_readonly(ctx.accounts.destination_owner.key(), false),
            AccountMeta::new_readonly(mint_key, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(*ctx.accounts.token_2022_program.key, false),
        ],
        data: vec![1], // CreateIdempotent
    };
    invoke(
        &create_dest_ix,
        &[
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.destination.to_account_info(),
            ctx.accounts.destination_owner.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_2022_program.to_account_info(),
        ],
    )?;

    // Step 2: Read current balance from reserve vault
    let vault_data = ctx.accounts.reserve_vault.try_borrow_data()?;
    if vault_data.len() < 72 {
        msg!("Reserve vault is empty or uninitialised");
        return Ok(());
    }
    let balance = if let Ok(state) =
        spl_token_2022::extension::StateWithExtensions::<spl_token_2022::state::Account>::unpack(
            &vault_data,
        ) {
        state.base.amount
    } else {
        u64::from_le_bytes(vault_data[64..72].try_into().unwrap_or([0u8; 8]))
    };
    drop(vault_data);

    if balance == 0 {
        msg!("Reserve vault already empty, nothing to release");
        return Ok(());
    }

    // Step 3: Read mint decimals for transfer_checked
    let mint_data = ctx.accounts.mint.try_borrow_data()?;
    let mint_state = StateWithExtensions::<SplMint>::unpack(&mint_data)
        .map_err(|_| TokenFactoryError::InvalidTokenAccount)?;
    let decimals = mint_state.base.decimals;
    drop(mint_data);

    // Step 4: Transfer reserve_vault → destination, signed by tf_config PDA
    let config_bump = ctx.accounts.config.bump;
    let tf_seeds: &[&[&[u8]]] = &[&[TF_CONFIG_SEED, &[config_bump]]];

    let transfer_ix = spl_token_2022::instruction::transfer_checked(
        ctx.accounts.token_2022_program.key,
        &ctx.accounts.reserve_vault.key(),
        &mint_key,
        &ctx.accounts.destination.key(),
        &config_key,
        &[],
        balance,
        decimals,
    )?;

    invoke_signed(
        &transfer_ix,
        &[
            ctx.accounts.reserve_vault.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.destination.to_account_info(),
            ctx.accounts.config.to_account_info(),
        ],
        tf_seeds,
    )?;

    msg!(
        "Released {} reserve tokens from vault {} to {}",
        balance,
        ctx.accounts.reserve_vault.key(),
        ctx.accounts.destination.key()
    );

    Ok(())
}
