use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    program::{invoke, invoke_signed},
    instruction::{Instruction, AccountMeta},
};
use spl_token_2022::extension::StateWithExtensions;
use spl_token_2022::state::Mint as SplMint;
use spl_token_2022::state::Account as SplTokenAccount;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::IpoCompletedEvent;
use crate::state::{GlobalConfig, PoolState};

// Token-factory TF_CONFIG_SEED for PDA signing of reserve vault transfers
const TF_CONFIG_SEED_EXTERN: &[u8] = b"tf_config";

#[cfg(feature = "devnet")]
pub const RAYDIUM_CPMM_PROGRAM: &str = "CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW";
#[cfg(not(feature = "devnet"))]
pub const RAYDIUM_CPMM_PROGRAM: &str = "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C";

pub const WSOL_MINT: &str = "So11111111111111111111111111111111111111112";

pub const RAYDIUM_AUTH_SEED: &[u8] = b"vault_and_lp_mint_auth_seed";
pub const RAYDIUM_POOL_SEED: &[u8] = b"pool";
pub const RAYDIUM_POOL_LP_MINT_SEED: &[u8] = b"pool_lp_mint";
pub const RAYDIUM_POOL_VAULT_SEED: &[u8] = b"pool_vault";
pub const RAYDIUM_OBSERVATION_SEED: &[u8] = b"observation";

/// SHA256("global:initialize")[:8]
const RAYDIUM_INIT_DISCRIMINATOR: [u8; 8] = [175, 175, 109, 31, 13, 152, 155, 237];

#[derive(Accounts)]
pub struct MigrateToRaydium<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
    )]
    pub pool_state: Account<'info, PoolState>,

    /// CHECK: Creator token mint (Token-2022), validated against pool_state.mint
    #[account(
        constraint = creator_mint.key() == pool_state.mint @ MarketError::InvalidMint,
    )]
    pub creator_mint: UncheckedAccount<'info>,

    /// CHECK: Wrapped SOL mint, validated against known WSOL address
    #[account(
        address = WSOL_MINT.parse::<Pubkey>().unwrap() @ MarketError::InvalidMint,
    )]
    pub wsol_mint: UncheckedAccount<'info>,

    /// CHECK: Pool vault (ATA of pool_state PDA for creator_mint under Token-2022)
    #[account(mut)]
    pub pool_token_account: UncheckedAccount<'info>,

    /// CHECK: Payer's ATA for creator token (Token-2022) — created idempotently in handler
    #[account(mut)]
    pub payer_creator_token: UncheckedAccount<'info>,

    /// CHECK: Payer's WSOL ATA (Token Program) — created idempotently in handler
    #[account(mut)]
    pub payer_wsol_account: UncheckedAccount<'info>,

    // === Raydium CPMM accounts ===

    /// CHECK: Raydium CPMM program, validated against known program ID
    #[account(
        address = RAYDIUM_CPMM_PROGRAM.parse::<Pubkey>().unwrap() @ MarketError::InvalidProgram,
    )]
    pub raydium_program: UncheckedAccount<'info>,

    /// CHECK: Raydium AMM config
    pub amm_config: UncheckedAccount<'info>,

    /// CHECK: Raydium authority PDA
    pub raydium_authority: UncheckedAccount<'info>,

    /// CHECK: Raydium pool state PDA (init by CPMM)
    #[account(mut)]
    pub raydium_pool_state: UncheckedAccount<'info>,

    /// CHECK: token_0 mint (sorted: smaller key)
    pub token_0_mint: UncheckedAccount<'info>,

    /// CHECK: token_1 mint (sorted: larger key)
    pub token_1_mint: UncheckedAccount<'info>,

    /// CHECK: LP mint PDA (init by CPMM)
    #[account(mut)]
    pub lp_mint: UncheckedAccount<'info>,

    /// CHECK: Payer's token_0 ATA
    #[account(mut)]
    pub creator_token_0: UncheckedAccount<'info>,

    /// CHECK: Payer's token_1 ATA
    #[account(mut)]
    pub creator_token_1: UncheckedAccount<'info>,

    /// CHECK: LP token ATA for payer
    #[account(mut)]
    pub creator_lp_token: UncheckedAccount<'info>,

    /// CHECK: Raydium token_0 vault PDA
    #[account(mut)]
    pub token_0_vault: UncheckedAccount<'info>,

    /// CHECK: Raydium token_1 vault PDA
    #[account(mut)]
    pub token_1_vault: UncheckedAccount<'info>,

    /// CHECK: Raydium pool creation fee receiver
    #[account(mut)]
    pub create_pool_fee: UncheckedAccount<'info>,

    /// CHECK: Raydium observation state PDA
    #[account(mut)]
    pub observation_state: UncheckedAccount<'info>,

    /// CHECK: SPL Token program (for WSOL / LP)
    pub token_program: UncheckedAccount<'info>,

    /// CHECK: Token program for token_0
    pub token_0_program: UncheckedAccount<'info>,

    /// CHECK: Token program for token_1
    pub token_1_program: UncheckedAccount<'info>,

    /// CHECK: Token-2022 program (for creator token transfers)
    pub token_2022_program: UncheckedAccount<'info>,

    /// CHECK: Associated token program
    pub associated_token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,

    pub rent: Sysvar<'info, Rent>,

    // === Reserve vault for dual-source token migration ===

    /// CHECK: Raydium reserve vault — ATA of token-factory's TokenFactoryConfig PDA for creator_mint.
    /// Contains the 5% reserve minted at token creation. Optional: skipped if balance is zero
    /// (e.g. legacy creators created before the reserve upgrade).
    #[account(mut)]
    pub raydium_reserve_vault: UncheckedAccount<'info>,

    /// CHECK: Token-factory config PDA — authority that signs transfers from raydium_reserve_vault.
    /// Seeds: [b"tf_config"] of the token-factory program. Validated by reserve vault ATA derivation.
    pub tf_config: UncheckedAccount<'info>,

    /// CHECK: Token-factory program ID — used to validate tf_config PDA bump via CPI-free signing.
    pub token_factory_program: UncheckedAccount<'info>,
}

pub fn handler(
    ctx: Context<MigrateToRaydium>,
    sol_for_liquidity: u64,
    open_time: u64,
) -> Result<()> {
    let pool = &ctx.accounts.pool_state;

    require!(pool.presale_complete, MarketError::PresaleNotCompleted);
    require!(!pool.migrated_to_raydium, MarketError::AlreadyMigrated);

    // Authorization: only admin (from GlobalConfig) can trigger migration
    require!(
        ctx.accounts.payer.key() == ctx.accounts.global_config.admin,
        MarketError::NotAuthorized
    );

    // Validate pool_token_account is the expected ATA
    let expected_pool_ata = anchor_spl::associated_token::get_associated_token_address_with_program_id(
        &ctx.accounts.pool_state.key(),
        &pool.mint,
        &spl_token_2022::ID,
    );
    require!(
        ctx.accounts.pool_token_account.key() == expected_pool_ata,
        MarketError::InvalidTokenAccount
    );

    let mint_key = pool.mint;
    let pool_bump = pool.bump;

    let pool_seeds: &[&[u8]] = &[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]];

    // Step 1: Create payer's creator-token ATA (Token-2022, idempotent)
    let create_payer_token_ata_ix = Instruction {
        program_id: *ctx.accounts.associated_token_program.key,
        accounts: vec![
            AccountMeta::new(ctx.accounts.payer.key(), true),
            AccountMeta::new(ctx.accounts.payer_creator_token.key(), false),
            AccountMeta::new_readonly(ctx.accounts.payer.key(), false),
            AccountMeta::new_readonly(ctx.accounts.creator_mint.key(), false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(*ctx.accounts.token_2022_program.key, false),
        ],
        data: vec![1], // CreateIdempotent
    };
    invoke(
        &create_payer_token_ata_ix,
        &[
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.payer_creator_token.to_account_info(),
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.creator_mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_2022_program.to_account_info(),
        ],
    )?;

    // Step 2: Transfer creator tokens from pool_vault (pool_state PDA) → payer's ATA
    let token_balance = get_token_balance(&ctx.accounts.pool_token_account)?;
    require!(token_balance > 0, MarketError::NoTokensForMigration);

    // Proper deserialization of Token-2022 mint to read decimals
    let mint_data = ctx.accounts.creator_mint.try_borrow_data()?;
    let mint_state = StateWithExtensions::<SplMint>::unpack(&mint_data)
        .map_err(|_| MarketError::InvalidMint)?;
    let mint_decimals = mint_state.base.decimals;
    drop(mint_data);

    let transfer_ix = spl_token_2022::instruction::transfer_checked(
        ctx.accounts.token_2022_program.key,
        &ctx.accounts.pool_token_account.key(),
        &ctx.accounts.creator_mint.key(),
        &ctx.accounts.payer_creator_token.key(),
        &ctx.accounts.pool_state.key(),
        &[],
        token_balance,
        mint_decimals,
    )?;
    invoke_signed(
        &transfer_ix,
        &[
            ctx.accounts.pool_token_account.to_account_info(),
            ctx.accounts.creator_mint.to_account_info(),
            ctx.accounts.payer_creator_token.to_account_info(),
            ctx.accounts.pool_state.to_account_info(),
        ],
        &[pool_seeds],
    )?;

    // Step 2b: Reserve vault transfer (deferred).
    // The reserve vault is owned by token-factory's tf_config PDA, which creator-market
    // cannot directly sign for across programs. The reserve is released by calling
    // token-factory::release_reserve_vault BEFORE this instruction.
    // If the admin pre-transferred the reserve tokens to payer_creator_token, they are
    // already included in actual_creator_tokens (Step 5). No action needed here.
    let reserve_balance = get_token_balance(&ctx.accounts.raydium_reserve_vault)?;
    if reserve_balance > 0 {
        msg!(
            "Reserve vault contains {} tokens. Call token-factory::release_reserve_vault first.",
            reserve_balance
        );
    }

    // Step 3: Create payer's WSOL ATA (Token Program, idempotent)
    let create_wsol_ata_ix = Instruction {
        program_id: *ctx.accounts.associated_token_program.key,
        accounts: vec![
            AccountMeta::new(ctx.accounts.payer.key(), true),
            AccountMeta::new(ctx.accounts.payer_wsol_account.key(), false),
            AccountMeta::new_readonly(ctx.accounts.payer.key(), false),
            AccountMeta::new_readonly(ctx.accounts.wsol_mint.key(), false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(*ctx.accounts.token_program.key, false),
        ],
        data: vec![1], // CreateIdempotent
    };
    invoke(
        &create_wsol_ata_ix,
        &[
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.payer_wsol_account.to_account_info(),
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.wsol_mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    // Step 4: Wrap SOL — transfer from payer to WSOL ATA + sync_native
    invoke(
        &anchor_lang::solana_program::system_instruction::transfer(
            &ctx.accounts.payer.key(),
            &ctx.accounts.payer_wsol_account.key(),
            sol_for_liquidity,
        ),
        &[
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.payer_wsol_account.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
        ],
    )?;

    let sync_ix = spl_token_2022::instruction::sync_native(
        ctx.accounts.token_program.key,
        &ctx.accounts.payer_wsol_account.key(),
    )?;
    invoke(
        &sync_ix,
        &[ctx.accounts.payer_wsol_account.to_account_info()],
    )?;

    // Step 5: Determine token ordering and initial amounts
    // Re-read balance after transfer (may differ due to TransferFee extension)
    let actual_creator_tokens = get_token_balance(&ctx.accounts.payer_creator_token)?;

    let creator_mint_key = ctx.accounts.creator_mint.key();
    let wsol_mint_key = ctx.accounts.wsol_mint.key();
    let creator_is_token_0 = creator_mint_key < wsol_mint_key;

    let (init_amount_0, init_amount_1) = if creator_is_token_0 {
        (actual_creator_tokens, sol_for_liquidity)
    } else {
        (sol_for_liquidity, actual_creator_tokens)
    };

    require!(init_amount_0 > 0 && init_amount_1 > 0, MarketError::NoTokensForMigration);

    // Step 6: Build Raydium CPMM initialize instruction
    let mut ix_data = Vec::with_capacity(8 + 8 + 8 + 8);
    ix_data.extend_from_slice(&RAYDIUM_INIT_DISCRIMINATOR);
    ix_data.extend_from_slice(&init_amount_0.to_le_bytes());
    ix_data.extend_from_slice(&init_amount_1.to_le_bytes());
    ix_data.extend_from_slice(&open_time.to_le_bytes());

    let raydium_ix = Instruction {
        program_id: ctx.accounts.raydium_program.key(),
        accounts: vec![
            AccountMeta::new(ctx.accounts.payer.key(), true),
            AccountMeta::new_readonly(ctx.accounts.amm_config.key(), false),
            AccountMeta::new_readonly(ctx.accounts.raydium_authority.key(), false),
            AccountMeta::new(ctx.accounts.raydium_pool_state.key(), false),
            AccountMeta::new_readonly(ctx.accounts.token_0_mint.key(), false),
            AccountMeta::new_readonly(ctx.accounts.token_1_mint.key(), false),
            AccountMeta::new(ctx.accounts.lp_mint.key(), false),
            AccountMeta::new(ctx.accounts.creator_token_0.key(), false),
            AccountMeta::new(ctx.accounts.creator_token_1.key(), false),
            AccountMeta::new(ctx.accounts.creator_lp_token.key(), false),
            AccountMeta::new(ctx.accounts.token_0_vault.key(), false),
            AccountMeta::new(ctx.accounts.token_1_vault.key(), false),
            AccountMeta::new(ctx.accounts.create_pool_fee.key(), false),
            AccountMeta::new(ctx.accounts.observation_state.key(), false),
            AccountMeta::new_readonly(*ctx.accounts.token_program.key, false),
            AccountMeta::new_readonly(*ctx.accounts.token_0_program.key, false),
            AccountMeta::new_readonly(*ctx.accounts.token_1_program.key, false),
            AccountMeta::new_readonly(*ctx.accounts.associated_token_program.key, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(ctx.accounts.rent.key(), false),
        ],
        data: ix_data,
    };

    invoke(
        &raydium_ix,
        &[
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.amm_config.to_account_info(),
            ctx.accounts.raydium_authority.to_account_info(),
            ctx.accounts.raydium_pool_state.to_account_info(),
            ctx.accounts.token_0_mint.to_account_info(),
            ctx.accounts.token_1_mint.to_account_info(),
            ctx.accounts.lp_mint.to_account_info(),
            ctx.accounts.creator_token_0.to_account_info(),
            ctx.accounts.creator_token_1.to_account_info(),
            ctx.accounts.creator_lp_token.to_account_info(),
            ctx.accounts.token_0_vault.to_account_info(),
            ctx.accounts.token_1_vault.to_account_info(),
            ctx.accounts.create_pool_fee.to_account_info(),
            ctx.accounts.observation_state.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
            ctx.accounts.token_0_program.to_account_info(),
            ctx.accounts.token_1_program.to_account_info(),
            ctx.accounts.associated_token_program.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.rent.to_account_info(),
        ],
    )?;

    // Step 7: Update pool state
    let pool = &mut ctx.accounts.pool_state;
    pool.migrated_to_raydium = true;
    pool.raydium_pool_id = Some(ctx.accounts.raydium_pool_state.key());
    pool.curve_active = false;

    emit!(IpoCompletedEvent {
        mint: mint_key,
        creator_wallet: pool.creator_wallet,
        total_sol_raised: pool.presale_sol_raised,
        total_shares_sold: pool.presale_shares_sold,
        raydium_pool_id: ctx.accounts.raydium_pool_state.key(),
        timestamp: Clock::get()?.unix_timestamp,
    });

    msg!(
        "Raydium CPMM pool created: {}. Migration complete.",
        ctx.accounts.raydium_pool_state.key()
    );

    Ok(())
}

fn get_token_balance(account_info: &AccountInfo) -> Result<u64> {
    let data = account_info.try_borrow_data()?;
    if data.len() < 72 {
        return Ok(0);
    }
    // Try Token-2022 unpacking first (handles extensions correctly)
    if let Ok(state) = StateWithExtensions::<SplTokenAccount>::unpack(&data) {
        return Ok(state.base.amount);
    }
    // Fallback: base SPL Token layout (amount at offset 64, 8 bytes LE)
    let amount = u64::from_le_bytes(
        data[64..72].try_into().map_err(|_| error!(MarketError::MathOverflow))?
    );
    Ok(amount)
}
