use anchor_lang::prelude::*;
use anchor_lang::solana_program::{program::invoke_signed, instruction::{Instruction, AccountMeta}};
use anchor_spl::associated_token::AssociatedToken;

use crate::errors::VestingError;
use crate::state::{VestingAccount, VestingConfig, VESTING_ACCOUNT_SEED, VESTING_CONFIG_SEED};

/// Default tranche: 5% per funded dividend round
pub const DEFAULT_TRANCHE_BPS: u16 = 500;

#[derive(Accounts)]
pub struct InitializeVesting<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [VESTING_CONFIG_SEED],
        bump = vesting_config.bump,
        constraint = vesting_config.admin == admin.key() @ VestingError::NotAuthorized,
    )]
    pub vesting_config: Account<'info, VestingConfig>,

    /// CHECK: Creator wallet — beneficiary of unlocked tokens
    pub creator: UncheckedAccount<'info>,

    /// CHECK: Creator token mint (Token-2022)
    pub mint: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        space = VestingAccount::LEN,
        seeds = [VESTING_ACCOUNT_SEED, creator.key().as_ref(), mint.key().as_ref()],
        bump,
    )]
    pub vesting_account: Account<'info, VestingAccount>,

    /// CHECK: Vault ATA — ATA of vesting_account PDA for creator mint (Token-2022).
    /// Created idempotently in handler.
    #[account(mut)]
    pub vault: UncheckedAccount<'info>,

    /// CHECK: Creator treasury ATA (Token-2022) — source of retained_shares to transfer into vault
    #[account(mut)]
    pub creator_treasury: UncheckedAccount<'info>,

    /// CHECK: Must be Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,

    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

/// Initializes a vesting account for a creator and transfers retained_shares
/// from creator_treasury → vesting vault.
///
/// Called by admin backend after `create_creator_token` confirms on-chain.
/// `retained_shares_amount` must match what was minted to creator_treasury.
pub fn handler(
    ctx: Context<InitializeVesting>,
    retained_shares_amount: u64,
) -> Result<()> {
    require!(retained_shares_amount > 0, VestingError::VaultEmpty);

    let vesting_account_key = ctx.accounts.vesting_account.key();
    let mint_key = ctx.accounts.mint.key();
    let creator_key = ctx.accounts.creator.key();
    let va_bump = ctx.bumps.vesting_account;

    // Validate vault ATA: must be ATA(vesting_account, mint, token_2022)
    let expected_vault = anchor_spl::associated_token::get_associated_token_address_with_program_id(
        &vesting_account_key,
        &mint_key,
        &spl_token_2022::ID,
    );
    require!(
        ctx.accounts.vault.key() == expected_vault,
        VestingError::InvalidTokenAccount
    );

    // Create vault ATA (idempotent)
    let create_vault_ix = Instruction {
        program_id: ctx.accounts.associated_token_program.key(),
        accounts: vec![
            AccountMeta::new(ctx.accounts.admin.key(), true),
            AccountMeta::new(expected_vault, false),
            AccountMeta::new_readonly(vesting_account_key, false),
            AccountMeta::new_readonly(mint_key, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(spl_token_2022::ID, false),
        ],
        data: vec![1], // CreateIdempotent
    };
    anchor_lang::solana_program::program::invoke(
        &create_vault_ix,
        &[
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.vault.to_account_info(),
            ctx.accounts.vesting_account.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    // Transfer retained_shares from creator_treasury → vault.
    // Creator must have signed a separate approval, OR admin holds delegate authority.
    // For simplicity in V1: admin backend calls this after creator confirms via frontend.
    // The creator_treasury ATA's owner is the creator wallet — so we use transfer_checked
    // signed by the admin as the authority delegate (set via approve instruction beforehand),
    // OR the creator signs a separate approval transaction.
    //
    // V1 implementation: creator_treasury owner is creator wallet; admin backend
    // orchestrates this by having the creator sign the transfer client-side, or
    // uses a pre-approved delegate. Here we use invoke_signed with vesting_account PDA
    // as authority — which requires the vesting_account PDA to be set as delegate on
    // creator_treasury beforehand.
    //
    // Simpler approach for V1: admin calls this instruction and creator has approved
    // vesting_account as delegate for exactly retained_shares_amount tokens.
    let va_seeds: &[&[&[u8]]] = &[&[
        VESTING_ACCOUNT_SEED,
        creator_key.as_ref(),
        mint_key.as_ref(),
        &[va_bump],
    ]];

    // Read mint decimals for transfer_checked
    let mint_data = ctx.accounts.mint.try_borrow_data()?;
    use spl_token_2022::extension::StateWithExtensions;
    use spl_token_2022::state::Mint as SplMint;
    let mint_state = StateWithExtensions::<SplMint>::unpack(&mint_data)
        .map_err(|_| VestingError::InvalidTokenAccount)?;
    let decimals = mint_state.base.decimals;
    drop(mint_data);

    let transfer_ix = spl_token_2022::instruction::transfer_checked(
        ctx.accounts.token_program.key,
        &ctx.accounts.creator_treasury.key(),
        &mint_key,
        &expected_vault,
        &vesting_account_key, // authority = vesting_account PDA (must be set as delegate)
        &[],
        retained_shares_amount,
        decimals,
    )?;
    invoke_signed(
        &transfer_ix,
        &[
            ctx.accounts.creator_treasury.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.vault.to_account_info(),
            ctx.accounts.vesting_account.to_account_info(),
        ],
        va_seeds,
    )?;

    // Populate vesting account
    let account = &mut ctx.accounts.vesting_account;
    account.creator = creator_key;
    account.mint = mint_key;
    account.vault = expected_vault;
    account.total_locked_amount = retained_shares_amount;
    account.released_amount = 0;
    account.tranche_bps = DEFAULT_TRANCHE_BPS;
    account.bump = va_bump;

    msg!(
        "Vesting initialized for creator {} — {} tokens locked, {} BPS per round",
        creator_key,
        retained_shares_amount,
        DEFAULT_TRANCHE_BPS
    );

    Ok(())
}
