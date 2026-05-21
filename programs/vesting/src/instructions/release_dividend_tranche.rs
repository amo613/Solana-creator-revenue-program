use anchor_lang::prelude::*;
use anchor_lang::solana_program::program::invoke_signed;

use dividend_distributor::constants::DISTRIBUTOR_SEED;
use dividend_distributor::state::DividendDistributor;

use crate::errors::VestingError;
use crate::state::{
    VestingAccount, VestingConfig, VestingRelease,
    VESTING_ACCOUNT_SEED, VESTING_CONFIG_SEED, VESTING_RELEASE_SEED,
};

#[derive(Accounts)]
#[instruction(round: u8, year: u16)]
pub struct ReleaseDividendTranche<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [VESTING_CONFIG_SEED],
        bump = vesting_config.bump,
        constraint = vesting_config.admin == admin.key() @ VestingError::NotAuthorized,
    )]
    pub vesting_config: Account<'info, VestingConfig>,

    #[account(
        mut,
        seeds = [VESTING_ACCOUNT_SEED, vesting_account.creator.as_ref(), vesting_account.mint.as_ref()],
        bump = vesting_account.bump,
    )]
    pub vesting_account: Account<'info, VestingAccount>,

    /// A4 gate: the dividend distributor for this (mint, round, year). Owner is checked by
    /// Anchor (Account<DividendDistributor> ⇒ owner == dividend_distributor::ID), and the seeds
    /// pin it to exactly this creator's mint + round + year. The tranche only releases if the
    /// creator actually funded a USDC dividend (is_funded && funding_source == 0).
    #[account(
        seeds = [DISTRIBUTOR_SEED, vesting_account.mint.as_ref(), &[round], &year.to_le_bytes()],
        bump = distributor.bump,
        seeds::program = dividend_distributor::ID,
        constraint = distributor.is_funded @ VestingError::DividendNotFunded,
        constraint = distributor.funding_source == 0 @ VestingError::DividendNotFunded,
    )]
    pub distributor: Account<'info, DividendDistributor>,

    /// Replay protection: init will fail if this PDA already exists for (vesting_account, round, year).
    #[account(
        init,
        payer = admin,
        space = VestingRelease::LEN,
        seeds = [
            VESTING_RELEASE_SEED,
            vesting_account.key().as_ref(),
            &[round],
            &year.to_le_bytes(),
        ],
        bump,
    )]
    pub vesting_release: Account<'info, VestingRelease>,

    /// CHECK: Vault ATA (Token-2022) owned by vesting_account PDA — source of tokens
    #[account(
        mut,
        constraint = vault.key() == vesting_account.vault @ VestingError::InvalidTokenAccount,
    )]
    pub vault: UncheckedAccount<'info>,

    /// CHECK: Creator token ATA (Token-2022) — destination for released tokens
    #[account(mut)]
    pub creator_token_account: UncheckedAccount<'info>,

    /// CHECK: Creator token mint (Token-2022)
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Must be Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

/// Releases one vesting tranche (5% of total_locked_amount) to the creator.
/// Replay-protection is enforced by the VestingRelease PDA — if it already exists,
/// the `init` constraint causes this instruction to fail with AccountAlreadyInitialized.
pub fn handler(
    ctx: Context<ReleaseDividendTranche>,
    round: u8,
    year: u16,
) -> Result<()> {
    let account = &ctx.accounts.vesting_account;

    let remaining = account
        .total_locked_amount
        .checked_sub(account.released_amount)
        .ok_or(VestingError::MathOverflow)?
        .checked_sub(account.burned_amount)
        .ok_or(VestingError::MathOverflow)?;

    require!(remaining > 0, VestingError::AllTokensReleased);

    // Tranche = min(total_locked * tranche_bps / 10000, remaining)
    // Clamps automatically so the final tranche never over-releases.
    let tranche = (account.total_locked_amount as u128)
        .checked_mul(account.tranche_bps as u128)
        .ok_or(VestingError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(VestingError::DivisionByZero)? as u64;
    let release_amount = tranche.min(remaining);

    let creator_key = account.creator;
    let mint_key = account.mint;
    let va_bump = account.bump;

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
        &ctx.accounts.vault.key(),
        &mint_key,
        &ctx.accounts.creator_token_account.key(),
        &ctx.accounts.vesting_account.key(), // authority = vesting_account PDA
        &[],
        release_amount,
        decimals,
    )?;
    invoke_signed(
        &transfer_ix,
        &[
            ctx.accounts.vault.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.creator_token_account.to_account_info(),
            ctx.accounts.vesting_account.to_account_info(),
        ],
        va_seeds,
    )?;

    // Update vesting account
    let account = &mut ctx.accounts.vesting_account;
    account.released_amount = account
        .released_amount
        .checked_add(release_amount)
        .ok_or(VestingError::MathOverflow)?;

    // Populate release record
    let release = &mut ctx.accounts.vesting_release;
    release.vesting_account = ctx.accounts.vesting_account.key();
    release.round = round;
    release.year = year;
    release.released_at = Clock::get()?.unix_timestamp;
    release.amount = release_amount;
    release.bump = ctx.bumps.vesting_release;

    msg!(
        "Vesting tranche released: {} tokens for creator {} (round={}, year={}). Total released: {}/{}",
        release_amount,
        creator_key,
        round,
        year,
        ctx.accounts.vesting_account.released_amount,
        ctx.accounts.vesting_account.total_locked_amount,
    );

    Ok(())
}
