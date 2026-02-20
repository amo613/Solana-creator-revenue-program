use anchor_lang::prelude::*;

#[event]
pub struct PresaleBuyEvent {
    pub buyer: Pubkey,
    pub mint: Pubkey,
    pub tokens_bought: u64,
    pub sol_paid: u64,
    pub remaining_presale_shares: u64,
    pub timestamp: i64,
}

#[event]
pub struct IpoCompletedEvent {
    pub mint: Pubkey,
    pub creator_wallet: Pubkey,
    pub total_sol_raised: u64,
    pub total_shares_sold: u64,
    pub raydium_pool_id: Pubkey,
    pub timestamp: i64,
}

#[event]
pub struct TradeEvent {
    pub trader: Pubkey,
    pub mint: Pubkey,
    pub is_buy: bool,
    pub token_amount: u64,
    pub sol_amount: u64,
    pub price_per_token: u64,
    pub timestamp: i64,
}

#[event]
pub struct PresaleEndedEvent {
    pub mint: Pubkey,
    pub total_sol_raised: u64,
    pub total_shares_sold: u64,
    pub timestamp: i64,
}
