use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::{invoke, invoke_signed},
    program_pack::Pack,
    system_instruction,
};
use anchor_spl::associated_token::AssociatedToken;

use crate::constants::*;
use crate::errors::MarketError;
use crate::events::LpDepositEvent;
use crate::state::{GlobalConfig, LpNftPosition, LpVaultState, PoolState};
use crate::utils::lp_math::calc_weight;
use crate::utils::transfer::sol_transfer_from_user;

#[derive(Accounts)]
pub struct DepositLiquidity<'info> {
    #[account(mut)]
    pub depositor: Signer<'info>,

    /// New keypair provided by the depositor — becomes the LP position NFT mint (supply=1)
    #[account(mut)]
    pub nft_mint: Signer<'info>,

    #[account(
        seeds = [GLOBAL_SEED],
        bump = global_config.bump,
        constraint = !global_config.paused @ MarketError::PlatformPaused,
    )]
    pub global_config: Box<Account<'info, GlobalConfig>>,

    #[account(
        mut,
        seeds = [POOL_STATE_SEED, pool_state.mint.as_ref()],
        bump = pool_state.bump,
    )]
    pub pool_state: Box<Account<'info, PoolState>>,

    #[account(
        mut,
        seeds = [LP_VAULT_SEED, pool_state.key().as_ref()],
        bump = lp_vault_state.bump,
        constraint = lp_vault_state.pool_state == pool_state.key() @ MarketError::LpVaultPoolMismatch,
    )]
    pub lp_vault_state: Box<Account<'info, LpVaultState>>,

    #[account(
        init,
        payer = depositor,
        space = LpNftPosition::LEN,
        seeds = [LP_NFT_POSITION_SEED, nft_mint.key().as_ref()],
        bump,
    )]
    pub lp_nft_position: Box<Account<'info, LpNftPosition>>,

    /// CHECK: Depositor's ATA for the LP NFT — created in handler
    #[account(
        mut,
        constraint = depositor_nft_ata.key() == anchor_spl::associated_token::get_associated_token_address_with_program_id(
            &depositor.key(),
            &nft_mint.key(),
            &spl_token_2022::ID,
        ) @ MarketError::InvalidTokenAccount,
    )]
    pub depositor_nft_ata: UncheckedAccount<'info>,

    /// CHECK: Token-2022 program
    #[account(address = spl_token_2022::ID)]
    pub token_program: UncheckedAccount<'info>,

    pub associated_token_program: Program<'info, AssociatedToken>,

    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<DepositLiquidity>, sol_amount: u64) -> Result<()> {
    let clock = Clock::get()?;

    require!(ctx.accounts.pool_state.amm_live, MarketError::LpAmmNotLive);
    require!(sol_amount >= LP_MIN_DEPOSIT_LAMPORTS, MarketError::LpDepositTooSmall);

    let mint_key = ctx.accounts.pool_state.mint;
    let pool_bump = ctx.accounts.pool_state.bump;
    let pool_key = ctx.accounts.pool_state.key();
    let nft_mint_key = ctx.accounts.nft_mint.key();

    // Snapshot l_value from vault before mutation
    let l_value = ctx.accounts.lp_vault_state.next_l_value;

    // Compute immutable weight for this position using the pool's per-pool threshold
    // (0 → calc_weight falls back to LP_THRESHOLD_DEFAULT_LAM).
    let threshold_lam = ctx.accounts.lp_vault_state.lp_threshold_lam;
    let fixed_weight = calc_weight(sol_amount, l_value, threshold_lam)?;

    // Checkpoint accumulator at time of deposit
    let reward_checkpoint = ctx.accounts.pool_state.reward_per_weight_acc;

    // --- Create LP NFT mint (decimals=0, mint authority = pool_state PDA) ---
    let mint_space = spl_token_2022::state::Mint::LEN;
    let mint_lamports = Rent::get()?.minimum_balance(mint_space);

    invoke(
        &system_instruction::create_account(
            ctx.accounts.depositor.key,
            ctx.accounts.nft_mint.key,
            mint_lamports,
            mint_space as u64,
            &spl_token_2022::ID,
        ),
        &[
            ctx.accounts.depositor.to_account_info(),
            ctx.accounts.nft_mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
        ],
    )?;

    invoke(
        &spl_token_2022::instruction::initialize_mint2(
            &spl_token_2022::ID,
            ctx.accounts.nft_mint.key,
            &pool_key,
            None,
            0,
        )?,
        &[ctx.accounts.nft_mint.to_account_info()],
    )?;

    // --- Create depositor's ATA for this NFT mint (idempotent) ---
    let create_ata_ix = Instruction {
        program_id: *ctx.accounts.associated_token_program.key,
        accounts: vec![
            AccountMeta::new(ctx.accounts.depositor.key(), true),
            AccountMeta::new(ctx.accounts.depositor_nft_ata.key(), false),
            AccountMeta::new_readonly(ctx.accounts.depositor.key(), false),
            AccountMeta::new_readonly(ctx.accounts.nft_mint.key(), false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(spl_token_2022::ID, false),
        ],
        data: vec![1], // create-idempotent
    };
    invoke(
        &create_ata_ix,
        &[
            ctx.accounts.depositor.to_account_info(),
            ctx.accounts.depositor_nft_ata.to_account_info(),
            ctx.accounts.depositor.to_account_info(),
            ctx.accounts.nft_mint.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
        ],
    )?;

    // --- Mint exactly 1 NFT token to depositor (pool_state PDA signs) ---
    let pool_seeds: &[&[&[u8]]] = &[&[POOL_STATE_SEED, mint_key.as_ref(), &[pool_bump]]];

    invoke_signed(
        &spl_token_2022::instruction::mint_to(
            &spl_token_2022::ID,
            ctx.accounts.nft_mint.key,
            ctx.accounts.depositor_nft_ata.key,
            &pool_key,
            &[],
            1,
        )?,
        &[
            ctx.accounts.nft_mint.to_account_info(),
            ctx.accounts.depositor_nft_ata.to_account_info(),
            ctx.accounts.pool_state.to_account_info(),
        ],
        pool_seeds,
    )?;

    // --- Revoke mint authority — supply is forever 1 ---
    invoke_signed(
        &spl_token_2022::instruction::set_authority(
            &spl_token_2022::ID,
            ctx.accounts.nft_mint.key,
            None,
            spl_token_2022::instruction::AuthorityType::MintTokens,
            &pool_key,
            &[],
        )?,
        &[
            ctx.accounts.nft_mint.to_account_info(),
            ctx.accounts.pool_state.to_account_info(),
        ],
        pool_seeds,
    )?;

    // --- Transfer SOL from depositor to pool_state PDA ---
    sol_transfer_from_user(
        &ctx.accounts.depositor,
        &ctx.accounts.pool_state.to_account_info(),
        &ctx.accounts.system_program.to_account_info(),
        sol_amount,
    )?;

    // --- Update pool_state real_sol_reserves ---
    let old_r_sol = ctx.accounts.pool_state.real_sol_reserves;
    ctx.accounts.pool_state.real_sol_reserves = old_r_sol
        .checked_add(sol_amount)
        .ok_or(MarketError::MathOverflow)?;

    // --- Initialize LP NFT position ---
    let pos = &mut ctx.accounts.lp_nft_position;
    pos.nft_mint = nft_mint_key;
    pos.pool_state = pool_key;
    pos.sol_amount = sol_amount;
    pos.l_value = l_value;
    pos.fixed_weight = fixed_weight;
    pos.reward_checkpoint = reward_checkpoint;
    pos.fees_claimed = 0;
    pos.locked_until = clock.unix_timestamp
        .checked_add(LP_LOCK_SECONDS)
        .ok_or(MarketError::MathOverflow)?;
    pos.bump = ctx.bumps.lp_nft_position;

    // --- Update LP vault state ---
    let vault = &mut ctx.accounts.lp_vault_state;
    vault.next_l_value = vault.next_l_value
        .checked_add(sol_amount)
        .ok_or(MarketError::MathOverflow)?;
    vault.total_lp_sol_deposited = vault.total_lp_sol_deposited
        .checked_add(sol_amount)
        .ok_or(MarketError::MathOverflow)?;
    vault.total_weight_in_pool = vault.total_weight_in_pool
        .checked_add(fixed_weight)
        .ok_or(MarketError::MathOverflow)?;
    vault.lp_count = vault.lp_count
        .checked_add(1)
        .ok_or(MarketError::MathOverflow)?;

    emit!(LpDepositEvent {
        depositor: ctx.accounts.depositor.key(),
        mint: mint_key,
        nft_mint: nft_mint_key,
        sol_amount,
        fixed_weight,
        l_value,
        timestamp: clock.unix_timestamp,
    });

    Ok(())
}
