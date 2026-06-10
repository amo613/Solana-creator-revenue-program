use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::DisputeResolvedEvent;
use crate::state::{Campaign, Deal, EscrowConfig, MilestoneRelease};

#[derive(Accounts)]
#[instruction(milestone_index: u8)]
pub struct ResolveDispute<'info> {
    /// Admin = the platform admin/treasury wallet (L15). NOT paused-gated —
    /// resolving a dispute moves owed money, a money-out path.
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [ESCROW_CONFIG_SEED],
        bump = escrow_config.bump,
        constraint = escrow_config.admin == admin.key() @ EscrowError::Unauthorized,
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
        seeds = [DEAL_SEED, campaign.key().as_ref(), deal.creator.as_ref()],
        bump = deal.bump,
        constraint = deal.campaign == campaign.key() @ EscrowError::Unauthorized,
    )]
    pub deal: Box<Account<'info, Deal>>,

    /// SAME PDA as release_milestone's receipt → a milestone can be EITHER
    /// released OR dispute-resolved, exactly once (mutual exclusion + replay guard).
    #[account(
        init,
        payer = admin,
        space = MilestoneRelease::LEN,
        seeds = [MILESTONE_RELEASE_SEED, deal.key().as_ref(), &[milestone_index]],
        bump,
    )]
    pub milestone_release: Box<Account<'info, MilestoneRelease>>,

    /// The pinned vault — a single pubkey compare (no inlined ATA derivation).
    #[account(
        mut,
        constraint = campaign_vault.key() == campaign.vault @ EscrowError::Unauthorized,
    )]
    pub campaign_vault: Box<Account<'info, TokenAccount>>,

    /// Both destinations are HARD-BOUND to the rightful parties (anti-wrongful-
    /// seizure): USDC accounts owned by exactly `deal.creator` / `campaign.brand`.
    /// The admin packs ATA-creates into the tx if missing (no in-program init).
    #[account(
        mut,
        constraint = creator_usdc.owner == deal.creator @ EscrowError::OwnerMismatch,
        constraint = creator_usdc.mint == escrow_config.usdc_mint @ EscrowError::MintMismatch,
    )]
    pub creator_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        constraint = brand_usdc.owner == campaign.brand @ EscrowError::OwnerMismatch,
        constraint = brand_usdc.mint == escrow_config.usdc_mint @ EscrowError::MintMismatch,
    )]
    pub brand_usdc: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<ResolveDispute>,
    milestone_index: u8,
    split_bps: u16,
) -> Result<()> {
    require!(split_bps as u64 <= BPS_DENOMINATOR, EscrowError::InvalidSplit);

    let deal = &ctx.accounts.deal;
    require!(
        (milestone_index as usize) < deal.milestone_count as usize,
        EscrowError::InvalidMilestoneIndex
    );

    // The disputed pot = that milestone's on-chain amount.
    let amount = deal.milestone_amounts[milestone_index as usize];
    let to_creator: u64 = (amount as u128)
        .checked_mul(split_bps as u128)
        .ok_or(EscrowError::MathOverflow)?
        .checked_div(BPS_DENOMINATOR as u128)
        .ok_or(EscrowError::MathOverflow)? as u64;
    let to_brand = amount
        .checked_sub(to_creator)
        .ok_or(EscrowError::MathOverflow)?;

    let campaign = &ctx.accounts.campaign;
    let brand_key = campaign.brand;
    let index_bytes = campaign.index.to_le_bytes();
    let seeds: &[&[u8]] = &[
        CAMPAIGN_SEED,
        brand_key.as_ref(),
        &index_bytes,
        &[campaign.bump],
    ];

    if to_creator > 0 {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.campaign_vault.to_account_info(),
                    to: ctx.accounts.creator_usdc.to_account_info(),
                    authority: ctx.accounts.campaign.to_account_info(),
                },
            )
            .with_signer(&[seeds]),
            to_creator,
        )?;
    }
    if to_brand > 0 {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.campaign_vault.to_account_info(),
                    to: ctx.accounts.brand_usdc.to_account_info(),
                    authority: ctx.accounts.campaign.to_account_info(),
                },
            )
            .with_signer(&[seeds]),
            to_brand,
        )?;
    }

    let campaign = &mut ctx.accounts.campaign;
    campaign.released_amount = campaign
        .released_amount
        .checked_add(amount)
        .ok_or(EscrowError::MathOverflow)?;
    require!(
        campaign.released_amount <= campaign.total_amount,
        EscrowError::ExceedsAvailable
    );

    let deal = &mut ctx.accounts.deal;
    deal.released_total = deal
        .released_total
        .checked_add(amount)
        .ok_or(EscrowError::MathOverflow)?;
    deal.released_count = deal
        .released_count
        .checked_add(1)
        .ok_or(EscrowError::MathOverflow)?;

    let clock = Clock::get()?;
    let receipt = &mut ctx.accounts.milestone_release;
    receipt.deal = deal.key();
    receipt.index = milestone_index;
    receipt.amount_to_creator = to_creator;
    receipt.amount_to_brand = to_brand;
    receipt.timestamp = clock.unix_timestamp;
    receipt.bump = ctx.bumps.milestone_release;

    emit!(DisputeResolvedEvent {
        campaign: ctx.accounts.campaign.key(),
        deal: deal.key(),
        milestone_index,
        amount_to_creator: to_creator,
        amount_to_brand: to_brand,
        split_bps,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "dispute on milestone {} resolved: {} to creator / {} to brand (split {} bps)",
        milestone_index,
        to_creator,
        to_brand,
        split_bps
    );
    Ok(())
}
