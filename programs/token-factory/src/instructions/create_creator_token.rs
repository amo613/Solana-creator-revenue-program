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

    /// CHECK: Creator treasury ATA — created via CPI in handler
    #[account(mut)]
    pub creator_treasury: UncheckedAccount<'info>,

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
    let config_bump = ctx.accounts.config.bump;

    // --- 6. Create creator_treasury ATA for Token-2022 ---
    let expected_ata = derive_ata(&creator_wallet_key, &mint_key, &spl_token_2022::ID);
    require!(
        ctx.accounts.creator_treasury.key() == expected_ata,
        TokenFactoryError::InvalidTokenAccount
    );

    let create_ata_ix = Instruction {
        program_id: ctx.accounts.associated_token_program.key(),
        accounts: vec![
            AccountMeta::new(ctx.accounts.admin.key(), true),
            AccountMeta::new(expected_ata, false),
            AccountMeta::new_readonly(creator_wallet_key, false),
            AccountMeta::new_readonly(mint_key, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(spl_token_2022::ID, false),
        ],
        data: vec![1], // CreateIdempotent
    };
    invoke(
        &create_ata_ix,
        &[
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.creator_treasury.to_account_info(),
            ctx.accounts.creator_wallet.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    // --- 7. Mint retained_shares to creator_treasury (mint_to bypasses TransferFee) ---
    invoke_signed(
        &spl_token_2022::instruction::mint_to(
            &spl_token_2022::ID,
            &mint_key,
            &expected_ata,
            &mint_key,
            &[],
            retained_shares,
        )?,
        &[
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.creator_treasury.to_account_info(),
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
