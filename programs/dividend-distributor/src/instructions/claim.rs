use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::DividendError;
use crate::merkle_proof;
use crate::state::{ClaimStatus, DividendDistributor};

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub claimant: Signer<'info>,

    #[account(mut)]
    pub distributor: Account<'info, DividendDistributor>,

    #[account(
        init,
        payer = claimant,
        space = ClaimStatus::LEN,
        seeds = [
            CLAIM_STATUS_SEED,
            distributor.key().as_ref(),
            claimant.key().as_ref(),
        ],
        bump,
    )]
    pub claim_status: Account<'info, ClaimStatus>,

    #[account(mut)]
    pub from: Account<'info, TokenAccount>,

    #[account(
        mut,
        constraint = to.owner == claimant.key() @ DividendError::OwnerMismatch,
    )]
    pub to: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<Claim>,
    amount: u64,
    proof: Vec<[u8; 32]>,
) -> Result<()> {
    let distributor = &ctx.accounts.distributor;
    let clock = Clock::get()?;

    require!(distributor.is_funded, DividendError::DistributorNotFunded);
    require!(
        clock.unix_timestamp >= distributor.claim_start,
        DividendError::ClaimNotStarted
    );
    require!(
        clock.unix_timestamp <= distributor.claim_end,
        DividendError::ClaimExpired
    );

    // Verify Merkle proof
    // Leaf: keccak256(claimant_wallet ++ amount_le_bytes)
    let node = anchor_lang::solana_program::keccak::hashv(&[
        &ctx.accounts.claimant.key().to_bytes(),
        &amount.to_le_bytes(),
    ]);
    require!(
        merkle_proof::verify(proof, distributor.merkle_root, node.0),
        DividendError::InvalidProof
    );

    let claim_status = &mut ctx.accounts.claim_status;
    claim_status.is_claimed = true;
    claim_status.claimant = ctx.accounts.claimant.key();
    claim_status.claimed_at = clock.unix_timestamp;
    claim_status.amount = amount;
    claim_status.bump = ctx.bumps.claim_status;

    // Transfer USDC from vault to claimant
    let year_bytes = distributor.year.to_le_bytes();
    let seeds = &[
        DISTRIBUTOR_SEED,
        distributor.creator_mint.as_ref(),
        &[distributor.round],
        year_bytes.as_ref(),
        &[distributor.bump],
    ];

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.from.to_account_info(),
                to: ctx.accounts.to.to_account_info(),
                authority: ctx.accounts.distributor.to_account_info(),
            },
        )
        .with_signer(&[seeds]),
        amount,
    )?;

    let distributor = &mut ctx.accounts.distributor;
    distributor.total_amount_claimed = distributor
        .total_amount_claimed
        .checked_add(amount)
        .ok_or(DividendError::MathOverflow)?;
    require!(
        distributor.total_amount_claimed <= distributor.max_total_claim,
        DividendError::ExceededMaxClaim
    );

    distributor.num_nodes_claimed = distributor
        .num_nodes_claimed
        .checked_add(1)
        .ok_or(DividendError::MathOverflow)?;
    require!(
        distributor.num_nodes_claimed <= distributor.max_num_nodes,
        DividendError::ExceededMaxNumNodes
    );

    msg!("Claimed {} USDC for {}", amount, ctx.accounts.claimant.key());

    Ok(())
}
