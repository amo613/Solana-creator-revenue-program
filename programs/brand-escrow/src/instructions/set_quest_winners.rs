use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::QuestWinnersSetEvent;
use crate::state::{Campaign, EscrowConfig, QuestDistributor};

#[derive(Accounts)]
pub struct SetQuestWinners<'info> {
    /// Admin-signed: the backend commits the winner merkle root + BOTH caps
    /// (dividend-distributor parity, review fix #4).
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        seeds = [ESCROW_CONFIG_SEED],
        bump = escrow_config.bump,
        constraint = escrow_config.admin == admin.key() @ EscrowError::Unauthorized,
    )]
    pub escrow_config: Box<Account<'info, EscrowConfig>>,

    #[account(
        seeds = [
            CAMPAIGN_SEED,
            campaign.brand.as_ref(),
            &campaign.index.to_le_bytes(),
        ],
        bump = campaign.bump,
        constraint = campaign.mode == MODE_QUEST @ EscrowError::WrongMode,
    )]
    pub campaign: Box<Account<'info, Campaign>>,

    /// ROLLING winners (Dopamyn model — user directive 2026-06-11): the backend
    /// updates root + caps every time a participant qualifies, so winners can
    /// claim IMMEDIATELY instead of waiting for quest end. init_if_needed:
    /// first call creates, later calls update. Claim counters NEVER reset.
    #[account(
        init_if_needed,
        payer = admin,
        space = QuestDistributor::LEN,
        seeds = [QUEST_SEED, campaign.key().as_ref()],
        bump,
    )]
    pub quest_distributor: Box<Account<'info, QuestDistributor>>,

    pub system_program: Program<'info, System>,
}

pub fn handler(
    ctx: Context<SetQuestWinners>,
    merkle_root: [u8; 32],
    max_total_claim: u64,
    max_num_nodes: u64,
    claim_window_end: i64,
) -> Result<()> {
    require!(merkle_root != [0u8; 32], EscrowError::InvalidRoot);
    require!(max_num_nodes >= 1, EscrowError::InvalidMaxNodes);

    let clock = Clock::get()?;
    require!(claim_window_end > clock.unix_timestamp, EscrowError::InvalidWindow);

    let campaign = &ctx.accounts.campaign;
    let distributor = &mut ctx.accounts.quest_distributor;
    let is_update = distributor.campaign != Pubkey::default();

    if is_update {
        // rolling update: caps may never drop below what was already claimed
        require!(
            distributor.campaign == campaign.key(),
            EscrowError::Unauthorized
        );
        require!(
            max_total_claim >= distributor.total_amount_claimed,
            EscrowError::ExceededMaxClaim
        );
        require!(
            max_num_nodes >= distributor.num_nodes_claimed,
            EscrowError::ExceededMaxNumNodes
        );
    } else {
        distributor.campaign = campaign.key();
        distributor.total_amount_claimed = 0;
        distributor.num_nodes_claimed = 0;
        distributor.bump = ctx.bumps.quest_distributor;
    }

    // The CUMULATIVE cap can never exceed the pool minus non-quest outflows
    // (refunds that happened before any winners existed). With claims being the
    // only other outflow, released - claimed = those refunds.
    let non_quest_out = campaign
        .released_amount
        .checked_sub(distributor.total_amount_claimed)
        .ok_or(EscrowError::MathOverflow)?;
    let cap_room = campaign
        .total_amount
        .checked_sub(non_quest_out)
        .ok_or(EscrowError::MathOverflow)?;
    require!(
        max_total_claim > 0 && max_total_claim <= cap_room,
        EscrowError::MaxClaimExceedsPool
    );

    distributor.merkle_root = merkle_root;
    distributor.max_total_claim = max_total_claim;
    distributor.max_num_nodes = max_num_nodes;
    distributor.claim_window_end = claim_window_end;

    emit!(QuestWinnersSetEvent {
        campaign: campaign.key(),
        merkle_root,
        max_total_claim,
        max_num_nodes,
        claim_window_end,
        timestamp: clock.unix_timestamp,
    });
    Ok(())
}
