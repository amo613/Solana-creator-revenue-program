use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::MilestoneReleasedEvent;
use crate::state::{Campaign, Deal, DealAgency, EscrowConfig, MilestoneRelease};

#[derive(Accounts)]
#[instruction(milestone_index: u8)]
pub struct ReleaseMilestone<'info> {
    /// Phase 1: admin-signed. The BACKEND calls this automatically once the
    /// verification engine passed AND the 48h challenge window elapsed with no
    /// dispute (D1) — "admin-gated" = on-chain authority check, not a human click.
    /// NOT paused-gated: paying out owed money is a money-out path.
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

    /// Replay guard + receipt: init makes a second release of the same index
    /// (or a release after a dispute-resolution of it) impossible.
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

    /// Destination is HARD-BOUND to the deal's creator (anti-wrongful-seizure): a
    /// USDC account owned by exactly `deal.creator`. The backend packs the
    /// ATA-create into the release tx if missing (no in-program init → lean).
    #[account(
        mut,
        constraint = creator_usdc.owner == deal.creator @ EscrowError::OwnerMismatch,
        constraint = creator_usdc.mint == escrow_config.usdc_mint @ EscrowError::MintMismatch,
    )]
    pub creator_usdc: Box<Account<'info, TokenAccount>>,

    /// CHECK: canonical agency-sidecar PDA ["deal_agency", deal]. REQUIRED (not optional) so a
    /// caller can NEVER omit an existing sidecar to skip the commission. May be uninitialized
    /// (a legacy deal with no agency) — the handler treats an uninitialized account as "no
    /// agency" and an INITIALIZED one as a mandatory split.
    #[account(seeds = [DEAL_AGENCY_SEED, deal.key().as_ref()], bump)]
    pub deal_agency: UncheckedAccount<'info>,

    /// OPTIONAL agency USDC destination — required iff the sidecar is initialized (checked in handler).
    #[account(mut)]
    pub agency_usdc: Option<Box<Account<'info, TokenAccount>>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handler(ctx: Context<ReleaseMilestone>, milestone_index: u8) -> Result<()> {
    let deal = &ctx.accounts.deal;
    require!(
        (milestone_index as usize) < deal.milestone_count as usize,
        EscrowError::InvalidMilestoneIndex
    );

    // Amount comes from ON-CHAIN state — not a caller argument (review fix #1).
    let amount = deal.milestone_amounts[milestone_index as usize];

    let campaign = &ctx.accounts.campaign;
    let brand_key = campaign.brand;
    let index_bytes = campaign.index.to_le_bytes();
    let seeds: &[&[u8]] = &[
        CAMPAIGN_SEED,
        brand_key.as_ref(),
        &index_bytes,
        &[campaign.bump],
    ];

    // Compute agency cut from the IMMUTABLE on-chain sidecar (not a caller arg). The sidecar
    // PDA is a REQUIRED account, so the caller can't omit it to bypass the commission: an
    // INITIALIZED sidecar ⇒ mandatory split; an uninitialized one ⇒ legacy 100%-to-creator.
    let deal_key = ctx.accounts.deal.key();
    let agency_cut: u64 = {
        let acc = &ctx.accounts.deal_agency;
        let initialized = acc.owner == &crate::ID && !acc.data_is_empty();
        if initialized {
            let data = acc.try_borrow_data()?;
            let sidecar = DealAgency::try_deserialize(&mut &data[..])?;
            require!(sidecar.deal == deal_key, EscrowError::Unauthorized);
            let agency_usdc = ctx.accounts.agency_usdc.as_ref().ok_or(EscrowError::OwnerMismatch)?;
            require!(agency_usdc.owner == sidecar.agency, EscrowError::OwnerMismatch);
            require!(agency_usdc.mint == ctx.accounts.escrow_config.usdc_mint, EscrowError::MintMismatch);
            require!((sidecar.commission_bps as u64) <= BPS_DENOMINATOR, EscrowError::InvalidSplit);
            (amount as u128)
                .checked_mul(sidecar.commission_bps as u128).ok_or(EscrowError::MathOverflow)?
                .checked_div(BPS_DENOMINATOR as u128).ok_or(EscrowError::MathOverflow)? as u64
        } else {
            // No sidecar ⇒ legacy. A stray agency_usdc would be ambiguous → reject it.
            require!(ctx.accounts.agency_usdc.is_none(), EscrowError::OwnerMismatch);
            0
        }
    };

    let creator_amount = amount.checked_sub(agency_cut).ok_or(EscrowError::MathOverflow)?;

    if agency_cut > 0 {
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.campaign_vault.to_account_info(),
                    to: ctx.accounts.agency_usdc.as_ref().unwrap().to_account_info(),
                    authority: ctx.accounts.campaign.to_account_info(),
                },
            )
            .with_signer(&[seeds]),
            agency_cut,
        )?;
    }

    // Creator leg — the EXISTING transfer, now sending the remainder.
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
        creator_amount,
    )?;

    // Bookkeeping — preserves INV-escrow: vault == total - released.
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
    receipt.amount_to_creator = amount;
    receipt.amount_to_brand = 0;
    receipt.timestamp = clock.unix_timestamp;
    receipt.bump = ctx.bumps.milestone_release;

    emit!(MilestoneReleasedEvent {
        campaign: ctx.accounts.campaign.key(),
        deal: deal.key(),
        creator: deal.creator,
        milestone_index,
        amount,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}
