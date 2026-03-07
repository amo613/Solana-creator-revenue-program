use anchor_lang::prelude::*;
use spl_token_2022::extension::StateWithExtensions;
use spl_token_2022::state::Account as SplTokenAccount;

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
    /// Tokens were minted here by create_creator_token; validated against expected address.
    pub vault: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

/// Initializes a vesting account for a creator.
///
/// Retained shares are already in the vault — they were minted there directly by
/// `create_creator_token` (token-factory program). This instruction simply records
/// the vesting schedule in the VestingAccount PDA.
///
/// Called by admin backend immediately after `create_creator_token` confirms on-chain.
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

    // Validate vault balance: must hold at least retained_shares_amount tokens
    {
        let vault_data = ctx.accounts.vault.try_borrow_data()?;
        let vault_balance = if let Ok(state) =
            StateWithExtensions::<SplTokenAccount>::unpack(&vault_data)
        {
            state.base.amount
        } else {
            return err!(VestingError::VaultEmpty);
        };
        require!(
            vault_balance >= retained_shares_amount,
            VestingError::VaultEmpty
        );
    }

    // Populate vesting account. Tokens are already in the vault from create_creator_token.
    let account = &mut ctx.accounts.vesting_account;
    account.creator = creator_key;
    account.mint = mint_key;
    account.vault = expected_vault;
    account.total_locked_amount = retained_shares_amount;
    account.released_amount = 0;
    account.tranche_bps = DEFAULT_TRANCHE_BPS;
    account.bump = va_bump;

    msg!(
        "Vesting initialized for creator {} — {} tokens locked in vault {}, {} BPS per round",
        creator_key,
        retained_shares_amount,
        expected_vault,
        DEFAULT_TRANCHE_BPS
    );

    Ok(())
}
