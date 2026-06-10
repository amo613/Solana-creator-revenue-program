use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::QuestClaimEvent;
use crate::merkle_proof;
use crate::state::{Campaign, EscrowConfig, QuestClaimStatus, QuestDistributor};

#[derive(Accounts)]
pub struct ClaimQuest<'info> {
    /// Winner-signed, PERMISSIONLESS — and deliberately NOT paused-gated:
    /// winners must always be able to reach their money (28A philosophy).
    #[account(mut)]
    pub claimant: Signer<'info>,

    #[account(
        seeds = [ESCROW_CONFIG_SEED],
        bump = escrow_config.bump,
    )]
    pub escrow_config: Box<Account<'info, EscrowConfig>>,

    #[account(
        mut,
        seeds = [
            CAMPAIGN_SEED,
            campaign.brand.as_ref(),
            &campaign.index.to_le_bytes(),
        ],
        bump = campaign.bump,
    )]
    pub campaign: Box<Account<'info, Campaign>>,

    #[account(
        mut,
        seeds = [QUEST_SEED, campaign.key().as_ref()],
        bump = quest_distributor.bump,
        constraint = quest_distributor.campaign == campaign.key() @ EscrowError::Unauthorized,
    )]
    pub quest_distributor: Box<Account<'info, QuestDistributor>>,

    /// Replay guard: one claim per (distributor, claimant), ever.
    #[account(
        init,
        payer = claimant,
        space = QuestClaimStatus::LEN,
        seeds = [
            QUEST_CLAIM_SEED,
            quest_distributor.key().as_ref(),
            claimant.key().as_ref(),
        ],
        bump,
    )]
    pub quest_claim_status: Box<Account<'info, QuestClaimStatus>>,

    /// The pinned vault — a single pubkey compare (no inlined ATA derivation).
    #[account(
        mut,
        constraint = campaign_vault.key() == campaign.vault @ EscrowError::Unauthorized,
    )]
    pub campaign_vault: Box<Account<'info, TokenAccount>>,

    /// Destination is HARD-BOUND to the claimant (the signer) — a USDC account
    /// owned by exactly `claimant`. The winner packs the ATA-create into their
    /// claim tx (pull model, §19.1 — they pay their own rent); no in-program init.
    #[account(
        mut,
        constraint = claimant_usdc.owner == claimant.key() @ EscrowError::OwnerMismatch,
        constraint = claimant_usdc.mint == escrow_config.usdc_mint @ EscrowError::MintMismatch,
    )]
    pub claimant_usdc: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<ClaimQuest>, amount: u64, proof: Vec<[u8; 32]>) -> Result<()> {
    require!(amount > 0, EscrowError::ZeroAmount);

    let distributor = &ctx.accounts.quest_distributor;
    let clock = Clock::get()?;
    require!(
        clock.unix_timestamp <= distributor.claim_window_end,
        EscrowError::ClaimWindowEnded
    );

    // Leaf: keccak256(claimant_wallet_32 ++ amount_le_8) — IDENTICAL to
    // dividend-distributor, so the off-chain merkleService is reused 1:1 (L8).
    let node = anchor_lang::solana_program::keccak::hashv(&[
        &ctx.accounts.claimant.key().to_bytes(),
        &amount.to_le_bytes(),
    ]);
    require!(
        merkle_proof::verify(proof, distributor.merkle_root, node.0),
        EscrowError::InvalidProof
    );

    let campaign = &ctx.accounts.campaign;
    let brand_key = campaign.brand;
    let index_bytes = campaign.index.to_le_bytes();
    let seeds: &[&[u8]] = &[
        CAMPAIGN_SEED,
        brand_key.as_ref(),
        &index_bytes,
        &[campaign.bump],
    ];

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.campaign_vault.to_account_info(),
                to: ctx.accounts.claimant_usdc.to_account_info(),
                authority: ctx.accounts.campaign.to_account_info(),
            },
        )
        .with_signer(&[seeds]),
        amount,
    )?;

    // Dual caps — full dividend-distributor parity (review fix #4).
    let distributor = &mut ctx.accounts.quest_distributor;
    distributor.total_amount_claimed = distributor
        .total_amount_claimed
        .checked_add(amount)
        .ok_or(EscrowError::MathOverflow)?;
    require!(
        distributor.total_amount_claimed <= distributor.max_total_claim,
        EscrowError::ExceededMaxClaim
    );
    distributor.num_nodes_claimed = distributor
        .num_nodes_claimed
        .checked_add(1)
        .ok_or(EscrowError::MathOverflow)?;
    require!(
        distributor.num_nodes_claimed <= distributor.max_num_nodes,
        EscrowError::ExceededMaxNumNodes
    );

    let campaign = &mut ctx.accounts.campaign;
    campaign.released_amount = campaign
        .released_amount
        .checked_add(amount)
        .ok_or(EscrowError::MathOverflow)?;
    require!(
        campaign.released_amount <= campaign.total_amount,
        EscrowError::ExceedsAvailable
    );

    let status = &mut ctx.accounts.quest_claim_status;
    status.claimant = ctx.accounts.claimant.key();
    status.amount = amount;
    status.claimed_at = clock.unix_timestamp;
    status.bump = ctx.bumps.quest_claim_status;

    emit!(QuestClaimEvent {
        campaign: campaign.key(),
        claimant: status.claimant,
        amount,
        timestamp: clock.unix_timestamp,
    });

    msg!("quest claim: {} USDC -> {}", amount, status.claimant);
    Ok(())
}
