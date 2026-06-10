use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::CampaignCreatedEvent;
use crate::state::{BrandState, Campaign, EscrowConfig};

#[derive(Accounts)]
pub struct CreateCampaign<'info> {
    #[account(mut)]
    pub brand: Signer<'info>,

    #[account(
        seeds = [ESCROW_CONFIG_SEED],
        bump = escrow_config.bump,
        // Pause blocks NEW business (this ix) — money-out paths stay open.
        constraint = !escrow_config.paused @ EscrowError::Paused,
    )]
    pub escrow_config: Box<Account<'info, EscrowConfig>>,

    // Lazily created on the brand's first campaign. The on-chain counter makes
    // concurrent creates collision-free (no client-supplied index — review #2).
    #[account(
        init_if_needed,
        payer = brand,
        space = BrandState::LEN,
        seeds = [BRAND_STATE_SEED, brand.key().as_ref()],
        bump,
    )]
    pub brand_state: Box<Account<'info, BrandState>>,

    #[account(
        init,
        payer = brand,
        space = Campaign::LEN,
        seeds = [
            CAMPAIGN_SEED,
            brand.key().as_ref(),
            &brand_state.next_campaign_index.to_le_bytes(),
        ],
        bump,
    )]
    pub campaign: Box<Account<'info, Campaign>>,

    /// The campaign's escrow vault = a USDC token account OWNED by the campaign PDA.
    /// The CLIENT creates the campaign PDA's ATA in the same tx (deterministic,
    /// permissionless); the program validates owner + mint (cheap field checks, no
    /// inlined ATA derivation) and PINS this exact account in `campaign.vault`, so
    /// every later money-out path is a single pubkey compare. `mut` for the deposit.
    #[account(
        mut,
        constraint = campaign_vault.owner == campaign.key() @ EscrowError::OwnerMismatch,
        constraint = campaign_vault.mint == escrow_config.usdc_mint @ EscrowError::MintMismatch,
    )]
    pub campaign_vault: Box<Account<'info, TokenAccount>>,

    /// Brand pays pool + fee from here.
    #[account(
        mut,
        constraint = brand_usdc.owner == brand.key() @ EscrowError::OwnerMismatch,
        constraint = brand_usdc.mint == escrow_config.usdc_mint @ EscrowError::MintMismatch,
    )]
    pub brand_usdc: Box<Account<'info, TokenAccount>>,

    /// Fee destination — MUST be a USDC account owned by the configured treasury
    /// (bound to config key, not caller-chosen — anti-wrongful-seizure discipline).
    #[account(
        mut,
        constraint = treasury_usdc.owner == escrow_config.platform_treasury @ EscrowError::Unauthorized,
        constraint = treasury_usdc.mint == escrow_config.usdc_mint @ EscrowError::MintMismatch,
    )]
    pub treasury_usdc: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<CreateCampaign>, mode: u8, total_amount: u64) -> Result<()> {
    require!(mode == MODE_DEAL || mode == MODE_QUEST, EscrowError::InvalidMode);
    require!(total_amount >= MIN_CAMPAIGN_USDC, EscrowError::BelowMinimum);

    let config = &ctx.accounts.escrow_config;

    // Fee is ON TOP (L7): brand pays pool + fee; the pool lands in the vault untouched.
    let fee: u64 = (total_amount as u128)
        .checked_mul(config.fee_bps as u128)
        .ok_or(EscrowError::MathOverflow)?
        .checked_div(BPS_DENOMINATOR as u128)
        .ok_or(EscrowError::MathOverflow)? as u64;

    // Pool → campaign vault
    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.brand_usdc.to_account_info(),
                to: ctx.accounts.campaign_vault.to_account_info(),
                authority: ctx.accounts.brand.to_account_info(),
            },
        ),
        total_amount,
    )?;

    // Fee → treasury (non-refundable, L18)
    if fee > 0 {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.brand_usdc.to_account_info(),
                    to: ctx.accounts.treasury_usdc.to_account_info(),
                    authority: ctx.accounts.brand.to_account_info(),
                },
            ),
            fee,
        )?;
    }

    let brand_state = &mut ctx.accounts.brand_state;
    let index = brand_state.next_campaign_index;

    // First campaign for this brand → persist owner; afterwards it must match.
    if brand_state.brand == Pubkey::default() {
        brand_state.brand = ctx.accounts.brand.key();
        brand_state.bump = ctx.bumps.brand_state;
    } else {
        require!(
            brand_state.brand == ctx.accounts.brand.key(),
            EscrowError::Unauthorized
        );
    }
    brand_state.next_campaign_index = index
        .checked_add(1)
        .ok_or(EscrowError::MathOverflow)?;

    let campaign = &mut ctx.accounts.campaign;
    campaign.brand = ctx.accounts.brand.key();
    campaign.index = index;
    campaign.vault = ctx.accounts.campaign_vault.key();
    campaign.mode = mode;
    campaign.total_amount = total_amount;
    campaign.released_amount = 0;
    campaign.fee_paid = fee;
    campaign.deal_opened = false;
    campaign.bump = ctx.bumps.campaign;

    emit!(CampaignCreatedEvent {
        brand: campaign.brand,
        campaign: campaign.key(),
        index,
        mode,
        total_amount,
        fee_paid: fee,
        timestamp: Clock::get()?.unix_timestamp,
    });

    msg!(
        "campaign #{} created by {}: mode={} pool={} fee={}",
        index,
        campaign.brand,
        mode,
        total_amount,
        fee
    );
    Ok(())
}
