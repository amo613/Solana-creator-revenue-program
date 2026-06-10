use anchor_lang::prelude::*;

use crate::constants::*;
use crate::errors::EscrowError;
use crate::events::QuestWinnersSetEvent;
use crate::state::{Campaign, EscrowConfig, QuestDistributor};

#[derive(Accounts)]
pub struct SetQuestWinners<'info> {
    /// Admin-signed: the backend settles the quest (winner selection happened
    /// off-chain via campaignSettlementService + merkleService) and commits the
    /// root + BOTH caps here (dividend-distributor parity, review fix #4).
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

    /// init = winners can only ever be set ONCE per campaign.
    #[account(
        init,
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

    // Winners can never claim more than what is still in the vault.
    let campaign = &ctx.accounts.campaign;
    let available = campaign
        .total_amount
        .checked_sub(campaign.released_amount)
        .ok_or(EscrowError::MathOverflow)?;
    require!(
        max_total_claim > 0 && max_total_claim <= available,
        EscrowError::MaxClaimExceedsPool
    );

    let distributor = &mut ctx.accounts.quest_distributor;
    distributor.campaign = campaign.key();
    distributor.merkle_root = merkle_root;
    distributor.max_total_claim = max_total_claim;
    distributor.max_num_nodes = max_num_nodes;
    distributor.total_amount_claimed = 0;
    distributor.num_nodes_claimed = 0;
    distributor.claim_window_end = claim_window_end;
    distributor.bump = ctx.bumps.quest_distributor;

    emit!(QuestWinnersSetEvent {
        campaign: campaign.key(),
        merkle_root,
        max_total_claim,
        max_num_nodes,
        claim_window_end,
        timestamp: clock.unix_timestamp,
    });

    msg!(
        "quest winners set on campaign {}: max_claim={} max_nodes={} window_end={}",
        campaign.key(),
        max_total_claim,
        max_num_nodes,
        claim_window_end
    );
    Ok(())
}
