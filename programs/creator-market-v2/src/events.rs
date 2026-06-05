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
pub struct PresaleEndedEvent {
    pub mint: Pubkey,
    pub total_sol_raised: u64,
    pub total_shares_sold: u64,
    pub amm_sol_liquidity: u64,
    pub timestamp: i64,
}

#[event]
pub struct PresaleRefundEvent {
    pub buyer: Pubkey,
    pub mint: Pubkey,
    pub tokens_returned: u64,
    pub sol_refunded: u64,
    pub timestamp: i64,
}

#[event]
pub struct AmmActivatedEvent {
    pub mint: Pubkey,
    pub real_token_reserves: u64,
    pub real_sol_reserves: u64,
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
pub struct LpDepositEvent {
    pub depositor: Pubkey,
    pub mint: Pubkey,
    pub nft_mint: Pubkey,
    pub sol_amount: u64,
    pub fixed_weight: u128,
    pub l_value: u64,
    pub timestamp: i64,
}

#[event]
pub struct LpFeeClaimEvent {
    pub claimant: Pubkey,
    pub mint: Pubkey,
    pub nft_mint: Pubkey,
    pub amount: u64,
    pub timestamp: i64,
}

#[event]
pub struct LpWithdrawEvent {
    pub withdrawer: Pubkey,
    pub mint: Pubkey,
    pub nft_mint: Pubkey,
    pub sol_returned: u64,
    pub fees_auto_claimed: u64,
    pub timestamp: i64,
}

#[event]
pub struct LpThresholdSetEvent {
    pub pool_state: Pubkey,
    pub threshold_lam: u64,
    pub timestamp: i64,
}
