use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    program::invoke,
    instruction::{Instruction, AccountMeta},
};
use anchor_spl::associated_token::AssociatedToken;

use crate::constants::*;
use crate::errors::MarketError;
use crate::state::{GlobalConfig, LpVaultState, PoolState};
use token_factory::state::CreatorProfile;

#[derive(Accounts)]
pub struct InitializeCreator<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = global_config.admin == admin.key() @ MarketError::NotAuthorized,
        constraint = !global_config.paused @ MarketError::PlatformPaused,
    )]
    pub global_config: Account<'info, GlobalConfig>,

    #[account(
        seeds = [b"creator_profile", creator_profile.creator_wallet.as_ref()],
        bump = creator_profile.bump,
        seeds::program = token_factory::ID,
    )]
    pub creator_profile: Account<'info, CreatorProfile>,

    /// CHECK: The SPL Token-2022 mint — already created by token-factory, validated against creator_profile
    #[account(
        constraint = mint.key() == creator_profile.mint @ MarketError::InvalidMint,
    )]
    pub mint: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        space = PoolState::LEN,
        seeds = [POOL_STATE_SEED, mint.key().as_ref()],
        bump,
    )]
    pub pool_state: Account<'info, PoolState>,

    /// CHECK: Pool vault ATA — created via CPI in handler
    #[account(mut)]
    pub pool_vault: UncheckedAccount<'info>,

    #[account(
        init,
        payer = admin,
        space = LpVaultState::LEN,
        seeds = [LP_VAULT_SEED, pool_state.key().as_ref()],
        bump,
    )]
    pub lp_vault_state: Account<'info, LpVaultState>,

    /// CHECK: Must be Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,

    pub associated_token_program: Program<'info, AssociatedToken>,

    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<InitializeCreator>,
    presale_start_ts: i64,
    presale_end_ts: i64,
) -> Result<()> {
    let clock = Clock::get()?;
    require!(presale_end_ts > presale_start_ts, MarketError::InvalidPresaleTimestamps);
    require!(presale_start_ts >= clock.unix_timestamp, MarketError::InvalidPresaleTimestamps);

    let profile = &ctx.accounts.creator_profile;
    let pool_state_key = ctx.accounts.pool_state.key();
    let mint_key = ctx.accounts.mint.key();

    let ipo_price = profile.ipo_price_lamports;
    let offered = profile.offered_shares;
    let total = profile.total_supply;
    let creator_wallet_key = profile.creator_wallet;

    // Issue 1: guard against corrupted creator_profile where offered > total supply
    require!(offered <= total, MarketError::InvalidAllocation);

    // Validate pool_vault is the correct ATA
    let expected_vault = derive_ata(&pool_state_key, &mint_key, &spl_token_2022::ID);
    require!(
        ctx.accounts.pool_vault.key() == expected_vault,
        MarketError::InvalidTokenAccount
    );

    // Create pool_vault ATA via CPI (idempotent — instruction data 1 = create-idempotent)
    let create_ata_ix = Instruction {
        program_id: *ctx.accounts.associated_token_program.key,
        accounts: vec![
            AccountMeta::new(ctx.accounts.admin.key(), true),
            AccountMeta::new(expected_vault, false),
            AccountMeta::new_readonly(pool_state_key, false),
            AccountMeta::new_readonly(mint_key, false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(spl_token_2022::ID, false),
        ],
        data: vec![1],
    };
    invoke(
        &create_ata_ix,
        &[
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.pool_vault.to_account_info(),
            ctx.accounts.pool_state.to_account_info(),
            ctx.accounts.mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    let pool = &mut ctx.accounts.pool_state;
    pool.creator_profile = ctx.accounts.creator_profile.key();
    pool.mint = mint_key;
    pool.presale_price_lamports = ipo_price;
    pool.presale_total_shares = offered;
    pool.presale_shares_sold = 0;
    pool.presale_sol_raised = 0;
    pool.presale_start_ts = presale_start_ts;
    pool.presale_end_ts = presale_end_ts;
    pool.presale_complete = false;
    pool.virtual_token_reserves = INITIAL_VIRTUAL_TOKEN_RESERVES;
    pool.virtual_sol_reserves = 0; // overwritten by activate_amm using presale price
    pool.real_token_reserves = 0;
    pool.real_sol_reserves = 0;
    pool.token_total_supply = total;
    pool.creator_revenue_accumulated = 0;
    pool.reward_per_weight_acc = 0;
    pool.lp_fees_claimable = 0;
    pool.amm_live = false;
    pool.creator_wallet = creator_wallet_key;
    pool.bump = ctx.bumps.pool_state;

    let lp_vault = &mut ctx.accounts.lp_vault_state;
    lp_vault.pool_state = ctx.accounts.pool_state.key();
    lp_vault.next_l_value = 0;
    lp_vault.total_lp_sol_deposited = 0;
    lp_vault.total_lp_fees_ever = 0;
    lp_vault.total_weight_in_pool = 0;
    lp_vault.lp_fee_bps = LP_DEFAULT_FEE_BPS;
    lp_vault.lp_count = 0;
    lp_vault.lp_threshold_lam = 0; // 0 = default 40 SOL; set later via set_lp_threshold
    lp_vault.bump = ctx.bumps.lp_vault_state;

    msg!(
        "Creator market v2 initialized for mint {} — presale {} -> {}",
        mint_key,
        presale_start_ts,
        presale_end_ts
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
