use anchor_lang::prelude::*;

#[event]
pub struct CampaignCreatedEvent {
    pub brand: Pubkey,
    pub campaign: Pubkey,
    pub index: u64,
    pub mode: u8,
    pub total_amount: u64,
    pub fee_paid: u64,
    pub timestamp: i64,
}

#[event]
pub struct DealOpenedEvent {
    pub campaign: Pubkey,
    pub creator: Pubkey,
    pub milestone_count: u8,
    pub total: u64,
    pub timestamp: i64,
}

#[event]
pub struct MilestoneReleasedEvent {
    pub campaign: Pubkey,
    pub deal: Pubkey,
    pub creator: Pubkey,
    pub milestone_index: u8,
    pub amount: u64,
    pub timestamp: i64,
}

#[event]
pub struct DisputeResolvedEvent {
    pub campaign: Pubkey,
    pub deal: Pubkey,
    pub milestone_index: u8,
    pub amount_to_creator: u64,
    pub amount_to_brand: u64,
    pub split_bps: u16,
    pub timestamp: i64,
}

#[event]
pub struct RefundEvent {
    pub campaign: Pubkey,
    pub brand: Pubkey,
    pub amount: u64,
    pub timestamp: i64,
}

#[event]
pub struct QuestWinnersSetEvent {
    pub campaign: Pubkey,
    pub merkle_root: [u8; 32],
    pub max_total_claim: u64,
    pub max_num_nodes: u64,
    pub claim_window_end: i64,
    pub timestamp: i64,
}

#[event]
pub struct QuestClaimEvent {
    pub campaign: Pubkey,
    pub claimant: Pubkey,
    pub amount: u64,
    pub timestamp: i64,
}

#[event]
pub struct QuestReclaimEvent {
    pub campaign: Pubkey,
    pub brand: Pubkey,
    pub amount: u64,
    pub timestamp: i64,
}

#[event]
pub struct PausedSetEvent {
    pub paused: bool,
    pub timestamp: i64,
}

#[event]
pub struct DealAgencySetEvent {
    pub deal: Pubkey,
    pub agency: Pubkey,
    pub commission_bps: u16,
    pub timestamp: i64,
}
