use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    program::invoke_signed,
    program::invoke,
    instruction::{Instruction, AccountMeta},
};
use anchor_spl::associated_token::AssociatedToken;
use spl_token_2022::{
    extension::ExtensionType,
    state::Mint as MintState,
};

use crate::constants::*;
use crate::errors::TokenFactoryError;
use crate::state::{CreatorProfile, CreatorStatus, TokenFactoryConfig, TF_CONFIG_SEED};

#[derive(Accounts)]
#[instruction(handle: String)]
pub struct CreateCreatorToken<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [TF_CONFIG_SEED],
        bump = config.bump,
        constraint = config.admin == admin.key() @ TokenFactoryError::NotAuthorized,
    )]
    pub config: Account<'info, TokenFactoryConfig>,

    /// CHECK: Creator wallet address, stored but does not need to sign
    pub creator_wallet: UncheckedAccount<'info>,

    /// CHECK: Platform treasury for transfer fee recipient
    pub platform_treasury: UncheckedAccount<'info>,

    /// CHECK: Mint PDA — created manually with Token-2022 extensions
    #[account(
        mut,
        seeds = [MINT_SEED, creator_wallet.key().as_ref()],
        bump,
    )]
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Creator treasury ATA — created empty so the creator has an ATA ready for vesting
    /// releases and AMM trades. Retained shares are minted to vesting_vault instead.
    #[account(mut)]
    pub creator_treasury: UncheckedAccount<'info>,

    /// CHECK: vesting_account PDA from the vesting program — used as ATA owner for vesting_vault.
    /// Address is validated in handler against VESTING_PROGRAM_ID + seeds.
    pub vesting_account_pda: UncheckedAccount<'info>,

    /// CHECK: Vesting vault — ATA of vesting_account_pda for this creator's Token-2022 mint.
    /// Receives retained_shares so they are locked from the moment of minting.
    #[account(mut)]
    pub vesting_vault: UncheckedAccount<'info>,

    /// CHECK: Raydium reserve vault — ATA of TokenFactoryConfig PDA for this creator's Token-2022 mint.
    /// Receives 5% of total supply; only released during Raydium migration (signed by tf_config PDA).
    #[account(mut)]
    pub raydium_reserve_vault: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        space = CreatorProfile::LEN,
        seeds = [CREATOR_PROFILE_SEED, creator_wallet.key().as_ref()],
        bump,
    )]
    pub creator_profile: Account<'info, CreatorProfile>,

    pub system_program: Program<'info, System>,
    /// CHECK: Must be Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

pub fn handler(
    ctx: Context<CreateCreatorToken>,
    handle: String,
    symbol: String,
    _uri: String,
    offered_pct: u8,
) -> Result<()> {
    require!(
        offered_pct >= MIN_OFFERED_PCT && offered_pct <= MAX_OFFERED_PCT,
        TokenFactoryError::InvalidOfferedPercentage
    );

    let offered_shares = (TOTAL_SUPPLY as u128)
        .checked_mul(offered_pct as u128)
        .ok_or(TokenFactoryError::MathOverflow)?
        .checked_div(100)
        .ok_or(TokenFactoryError::MathOverflow)? as u64;

    // 5% of total supply reserved for Raydium migration liquidity
    let raydium_reserve_shares = (TOTAL_SUPPLY as u128)
        .checked_mul(RAYDIUM_RESERVE_BPS as u128)
        .ok_or(TokenFactoryError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(TokenFactoryError::MathOverflow)? as u64;

    // Supply invariant: offered + reserve + retained = TOTAL_SUPPLY
    let retained_shares = TOTAL_SUPPLY
        .checked_sub(offered_shares)
        .ok_or(TokenFactoryError::MathOverflow)?
        .checked_sub(raydium_reserve_shares)
        .ok_or(TokenFactoryError::MathOverflow)?;

    let creator_wallet_key = ctx.accounts.creator_wallet.key();
    let mint_key = ctx.accounts.mint.key();
    let mint_bump = ctx.bumps.mint;
    let mint_seeds: &[&[u8]] = &[MINT_SEED, creator_wallet_key.as_ref(), &[mint_bump]];

    // --- 1. Calculate space for mint with TransferFee + MetadataPointer ---
    let extension_types = &[
        ExtensionType::TransferFeeConfig,
        ExtensionType::MetadataPointer,
    ];
    let space = ExtensionType::try_calculate_account_len::<MintState>(extension_types)
        .map_err(|_| TokenFactoryError::MathOverflow)?;

    // --- 2. Create mint account (PDA owned by Token-2022 program) ---
    invoke_signed(
        &anchor_lang::solana_program::system_instruction::create_account(
            &ctx.accounts.admin.key(),
            &mint_key,
            Rent::get()?.minimum_balance(space),
            space as u64,
            &spl_token_2022::ID,
        ),
        &[
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
        ],
        &[mint_seeds],
    )?;

    // --- 3. Initialize TransferFee extension (BEFORE mint init) ---
    invoke_signed(
        &spl_token_2022::extension::transfer_fee::instruction::initialize_transfer_fee_config(
            &spl_token_2022::ID,
            &mint_key,
            Some(&ctx.accounts.admin.key()),
            Some(&ctx.accounts.platform_treasury.key()),
            PLATFORM_TRANSFER_FEE_BPS,
            u64::MAX,
        )?,
        &[ctx.accounts.mint.to_account_info()],
        &[mint_seeds],
    )?;

    // --- 4. Initialize MetadataPointer extension (BEFORE mint init) ---
    invoke_signed(
        &spl_token_2022::extension::metadata_pointer::instruction::initialize(
            &spl_token_2022::ID,
            &mint_key,
            Some(ctx.accounts.admin.key()),
            Some(mint_key),
        )?,
        &[ctx.accounts.mint.to_account_info()],
        &[mint_seeds],
    )?;

    // --- 5. Initialize Mint (mint authority = mint PDA for program-controlled minting) ---
    invoke_signed(
        &spl_token_2022::instruction::initialize_mint2(
            &spl_token_2022::ID,
            &mint_key,
            &mint_key,
            None,
            TOKEN_DECIMALS,
        )?,
        &[ctx.accounts.mint.to_account_info()],
        &[mint_seeds],
    )?;

    let config_key = ctx.accounts.config.key();

    // --- 6. Create creator_treasury ATA (empty — receives vesting releases and AMM trades) ---
    let expected_treasury = derive_ata(&creator_wallet_key, &mint_key, &spl_token_2022::ID);
    require!(
        ctx.accounts.creator_treasury.key() == expected_treasury,
        TokenFactoryError::InvalidTokenAccount
    );

    let create_treasury_ix = Instruction {
        program_id: ctx.accounts.associated_token_program.key(),
        accounts: vec![
            AccountMeta::new(ctx.accounts.admin.key(), true),
            AccountMeta::new(expected_treasury, false),
            AccountMeta::new_readonly(creator_wallet_key, false),
            AccountMeta::new_readonly(mint_key, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(spl_token_2022::ID, false),
        ],
        data: vec![1], // CreateIdempotent
    };
    invoke(
        &create_treasury_ix,
        &[
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.creator_treasury.to_account_info(),
            ctx.accounts.creator_wallet.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    // --- 7. Validate vesting_account_pda and vesting_vault, then mint retained_shares ---
    // Derive expected vesting_account PDA cross-program and verify both accounts.
    let vesting_program_id: Pubkey = VESTING_PROGRAM_ID_STR.parse()
        .map_err(|_| TokenFactoryError::InvalidTokenAccount)?;
    let (expected_vesting_account_pda, _) = Pubkey::find_program_address(
        &[VESTING_ACCOUNT_SEED, creator_wallet_key.as_ref(), mint_key.as_ref()],
        &vesting_program_id,
    );
    require!(
        ctx.accounts.vesting_account_pda.key() == expected_vesting_account_pda,
        TokenFactoryError::InvalidTokenAccount
    );

    let expected_vesting_vault =
        derive_ata(&expected_vesting_account_pda, &mint_key, &spl_token_2022::ID);
    require!(
        ctx.accounts.vesting_vault.key() == expected_vesting_vault,
        TokenFactoryError::InvalidTokenAccount
    );

    // Create vesting_vault ATA (owner = vesting_account PDA) idempotently.
    let create_vesting_vault_ix = Instruction {
        program_id: ctx.accounts.associated_token_program.key(),
        accounts: vec![
            AccountMeta::new(ctx.accounts.admin.key(), true),
            AccountMeta::new(expected_vesting_vault, false),
            AccountMeta::new_readonly(expected_vesting_account_pda, false),
            AccountMeta::new_readonly(mint_key, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(spl_token_2022::ID, false),
        ],
        data: vec![1], // CreateIdempotent
    };
    invoke(
        &create_vesting_vault_ix,
        &[
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.vesting_vault.to_account_info(),
            ctx.accounts.vesting_account_pda.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    // Mint retained_shares directly into vesting_vault — locked from the moment of minting.
    // mint_to bypasses TransferFee. The vesting program controls release via signed CPIs.
    invoke_signed(
        &spl_token_2022::instruction::mint_to(
            &spl_token_2022::ID,
            &mint_key,
            &expected_vesting_vault,
            &mint_key,
            &[],
            retained_shares,
        )?,
        &[
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.vesting_vault.to_account_info(),
        ],
        &[mint_seeds],
    )?;

    // --- 8. Create Raydium reserve vault ATA (owner = TokenFactoryConfig PDA) ---
    let expected_reserve_vault = derive_ata(&config_key, &mint_key, &spl_token_2022::ID);
    require!(
        ctx.accounts.raydium_reserve_vault.key() == expected_reserve_vault,
        TokenFactoryError::InvalidTokenAccount
    );

    let create_reserve_ata_ix = Instruction {
        program_id: ctx.accounts.associated_token_program.key(),
        accounts: vec![
            AccountMeta::new(ctx.accounts.admin.key(), true),
            AccountMeta::new(expected_reserve_vault, false),
            AccountMeta::new_readonly(config_key, false),
            AccountMeta::new_readonly(mint_key, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(spl_token_2022::ID, false),
        ],
        data: vec![1], // CreateIdempotent
    };
    invoke(
        &create_reserve_ata_ix,
        &[
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.raydium_reserve_vault.to_account_info(),
            ctx.accounts.config.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    // --- 9. Mint raydium_reserve_shares to reserve vault (mint_to bypasses TransferFee) ---
    invoke_signed(
        &spl_token_2022::instruction::mint_to(
            &spl_token_2022::ID,
            &mint_key,
            &expected_reserve_vault,
            &mint_key,
            &[],
            raydium_reserve_shares,
        )?,
        &[
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.raydium_reserve_vault.to_account_info(),
        ],
        &[mint_seeds],
    )?;

    // --- 10. Populate CreatorProfile ---
    let profile = &mut ctx.accounts.creator_profile;
    profile.creator_wallet = creator_wallet_key;
    profile.mint = mint_key;
    profile.total_supply = TOTAL_SUPPLY;
    profile.offered_shares = offered_shares;
    profile.retained_shares = retained_shares;
    profile.offered_pct = offered_pct;
    profile.transfer_fee_bps = PLATFORM_TRANSFER_FEE_BPS;
    profile.ipo_price_lamports = 0;
    profile.status = CreatorStatus::PendingVerification;
    profile.bump = ctx.bumps.creator_profile;
    profile.mint_bump = mint_bump;
    profile.offered_shares_minted = false;
    profile.raydium_reserve_shares = raydium_reserve_shares;
    profile.has_vesting = true;

    msg!(
        "Creator token created: @{} ({}) — {}% offered, {} retained, {} reserve shares minted",
        handle,
        symbol,
        offered_pct,
        retained_shares,
        raydium_reserve_shares
    );

    Ok(())
}

fn derive_ata(wallet: &Pubkey, mint: &Pubkey, token_program: &Pubkey) -> Pubkey {
    let (address, _) = Pubkey::find_program_address(
        &[wallet.as_ref(), token_program.as_ref(), mint.as_ref()],
        &anchor_spl::associated_token::ID,
    );
    address
}
