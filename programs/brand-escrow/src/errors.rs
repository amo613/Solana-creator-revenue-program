use anchor_lang::prelude::*;

#[error_code]
pub enum EscrowError {
    #[msg("Platform is paused — new campaigns/deals are blocked (money-out paths stay open)")]
    Paused,

    #[msg("Unauthorized — admin signer required")]
    Unauthorized,

    #[msg("Fee exceeds the sanity cap")]
    InvalidFee,

    #[msg("Invalid campaign mode (0 = Deal, 1 = Quest)")]
    InvalidMode,

    #[msg("Campaign is below the $50 USDC minimum")]
    BelowMinimum,

    #[msg("Amount must be greater than zero")]
    ZeroAmount,

    #[msg("Math overflow")]
    MathOverflow,

    #[msg("A deal needs between 1 and 10 milestones")]
    InvalidMilestoneCount,

    #[msg("Every milestone amount must be greater than zero")]
    ZeroMilestoneAmount,

    #[msg("Sum of milestone amounts exceeds the campaign pool")]
    MilestoneSumExceedsTotal,

    #[msg("This campaign already has a deal (1:1 — one deal per campaign)")]
    DealAlreadyOpened,

    #[msg("Wrong campaign mode for this instruction")]
    WrongMode,

    #[msg("Invalid milestone index")]
    InvalidMilestoneIndex,

    #[msg("Amount exceeds the campaign's unreleased balance")]
    ExceedsAvailable,

    #[msg("Split must be between 0 and 10000 bps")]
    InvalidSplit,

    #[msg("Merkle root must not be empty")]
    InvalidRoot,

    #[msg("Claim window end must be in the future")]
    InvalidWindow,

    #[msg("Max total claim exceeds the campaign's unreleased balance")]
    MaxClaimExceedsPool,

    #[msg("Max num nodes must be at least 1")]
    InvalidMaxNodes,

    #[msg("Quest winners already set for this campaign")]
    QuestAlreadySet,

    #[msg("Claim window has ended")]
    ClaimWindowEnded,

    #[msg("Claim window has not expired yet")]
    ClaimWindowNotExpired,

    #[msg("Invalid Merkle proof")]
    InvalidProof,

    #[msg("Exceeded the quest's max total claim")]
    ExceededMaxClaim,

    #[msg("Exceeded the quest's max number of claimants")]
    ExceededMaxNumNodes,

    #[msg("Token account owner mismatch")]
    OwnerMismatch,

    #[msg("Mint mismatch — only the configured USDC mint is accepted")]
    MintMismatch,

    #[msg("Cannot pin an agency after a milestone has already been paid out")]
    PayoutsAlreadyStarted,
}
