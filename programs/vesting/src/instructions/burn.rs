use anchor_lang::prelude::*;
use anchor_lang::solana_program::program::invoke_signed;
use spl_token_2022::extension::StateWithExtensions;
use spl_token_2022::state::Mint as SplMint;

use dividend_distributor::constants::DISTRIBUTOR_SEED;
use dividend_distributor::state::DividendDistributor;

use crate::errors::VestingError;
use crate::state::{
    VestingAccount, VestingBurn, VestingConfig,
    VESTING_ACCOUNT_SEED, VESTING_BURN_SEED, VESTING_CONFIG_SEED,
};

/// Shared accounts for both `burn_tranche` (incremental 5%) and `burn_remaining`
/// (full burn after N defaults). Burning lowers the creator-token mint supply and
/// is only allowed when the creator did NOT pay a USDC dividend for (round, year).
#[derive(Accounts)]
#[instruction(round: u8, year: u16)]
pub struct BurnVesting<'info> {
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

    /// Anti-wrongful-seizure: the (round, year) distributor must NOT be a funded creator-USDC
    /// dividend. Owner checked by Anchor; seeds pin it to this mint/round/year. Burning is
    /// forbidden when the creator actually paid (is_funded && funding_source == 0).
    #[account(
        seeds = [DISTRIBUTOR_SEED, vesting_account.mint.as_ref(), &[round], &year.to_le_bytes()],
        bump = distributor.bump,
        seeds::program = dividend_distributor::ID,
        constraint = !(distributor.is_funded && distributor.funding_source == 0) @ VestingError::DividendWasFunded,
    )]
    pub distributor: Account<'info, DividendDistributor>,

    /// Replay protection per (round, year) — init fails if this round was already burned.
    #[account(
        init,
        payer = admin,
        space = VestingBurn::LEN,
        seeds = [VESTING_BURN_SEED, vesting_account.key().as_ref(), &[round], &year.to_le_bytes()],
        bump,
    )]
    pub vesting_burn: Account<'info, VestingBurn>,

    /// CHECK: Vault ATA (Token-2022) owned by vesting_account PDA — source of the burn.
    #[account(
        mut,
        constraint = vault.key() == vesting_account.vault @ VestingError::InvalidTokenAccount,
    )]
    pub vault: UncheckedAccount<'info>,

    /// CHECK: Creator token mint (Token-2022) — burn lowers its supply, so it must be writable.
    #[account(mut)]
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Must be Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

/// Burns one tranche (tranche_bps of total_locked, default 5%), clamped to what remains.
pub fn burn_tranche_handler(ctx: Context<BurnVesting>, round: u8, year: u16) -> Result<()> {
    let acct = &ctx.accounts.vesting_account;
    let remaining = acct
        .total_locked_amount
        .checked_sub(acct.released_amount)
        .ok_or(VestingError::MathOverflow)?
        .checked_sub(acct.burned_amount)
        .ok_or(VestingError::MathOverflow)?;
    require!(remaining > 0, VestingError::NothingToBurn);

    let tranche = (acct.total_locked_amount as u128)
        .checked_mul(acct.tranche_bps as u128)
        .ok_or(VestingError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(VestingError::DivisionByZero)? as u64;
    let amount = tranche.min(remaining);

    execute_burn(ctx, round, year, amount)
}

/// Burns ALL remaining locked tokens (A5 escalation, e.g. on the 3rd consecutive default).
pub fn burn_remaining_handler(ctx: Context<BurnVesting>, round: u8, year: u16) -> Result<()> {
    let acct = &ctx.accounts.vesting_account;
    let remaining = acct
        .total_locked_amount
        .checked_sub(acct.released_amount)
        .ok_or(VestingError::MathOverflow)?
        .checked_sub(acct.burned_amount)
        .ok_or(VestingError::MathOverflow)?;
    require!(remaining > 0, VestingError::NothingToBurn);

    execute_burn(ctx, round, year, remaining)
}

fn execute_burn(ctx: Context<BurnVesting>, round: u8, year: u16, amount: u64) -> Result<()> {
    require!(amount > 0, VestingError::NothingToBurn);

    let creator_key = ctx.accounts.vesting_account.creator;
    let mint_key = ctx.accounts.vesting_account.mint;
    let va_bump = ctx.accounts.vesting_account.bump;
    let va_key = ctx.accounts.vesting_account.key();

    // Read mint decimals for burn_checked.
    let decimals = {
        let mint_data = ctx.accounts.mint.try_borrow_data()?;
        let mint_state = StateWithExtensions::<SplMint>::unpack(&mint_data)
            .map_err(|_| VestingError::InvalidTokenAccount)?;
        mint_state.base.decimals
    };

    let va_seeds: &[&[&[u8]]] = &[&[
        VESTING_ACCOUNT_SEED,
        creator_key.as_ref(),
        mint_key.as_ref(),
        &[va_bump],
    ]];

    let burn_ix = spl_token_2022::instruction::burn_checked(
        ctx.accounts.token_program.key,
        &ctx.accounts.vault.key(),
        &mint_key,
        &va_key, // authority = vesting_account PDA (vault owner)
        &[],
        amount,
        decimals,
    )?;
    invoke_signed(
        &burn_ix,
        &[
            ctx.accounts.vault.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.vesting_account.to_account_info(),
        ],
        va_seeds,
    )?;

    let now = Clock::get()?.unix_timestamp;

    let acct = &mut ctx.accounts.vesting_account;
    acct.burned_amount = acct
        .burned_amount
        .checked_add(amount)
        .ok_or(VestingError::MathOverflow)?;
    let total_burned = acct.burned_amount;

    let rec = &mut ctx.accounts.vesting_burn;
    rec.vesting_account = va_key;
    rec.round = round;
    rec.year = year;
    rec.burned_at = now;
    rec.amount = amount;
    rec.bump = ctx.bumps.vesting_burn;

    msg!(
        "Vesting burned {} tokens (round={}, year={}). Total burned: {}",
        amount,
        round,
        year,
        total_burned
    );

    Ok(())
}
