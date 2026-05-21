use anchor_lang::prelude::*;

#[error_code]
pub enum DividendError {
    #[msg("Invalid Merkle proof")]
    InvalidProof,

    #[msg("Drop already claimed")]
    DropAlreadyClaimed,

    #[msg("Exceeded maximum claim amount")]
    ExceededMaxClaim,

    #[msg("Exceeded maximum number of claimed nodes")]
    ExceededMaxNumNodes,

    #[msg("Not authorized to execute this instruction")]
    Unauthorized,

    #[msg("Token account owner did not match intended owner")]
    OwnerMismatch,

    #[msg("Distributor has not been funded yet")]
    DistributorNotFunded,

    #[msg("Claim period has not started yet")]
    ClaimNotStarted,

    #[msg("Claim period has expired (90-day window passed)")]
    ClaimExpired,

    #[msg("Claim period has not expired yet — cannot reclaim")]
    ClaimWindowNotExpired,

    #[msg("Distributor is already funded")]
    AlreadyFunded,

    #[msg("An overflow or underflow occurred during calculation")]
    MathOverflow,

    #[msg("Distributor funding_source does not match the one this instruction expects")]
    WrongFundingSource,

    #[msg("Vault balance is below max_total_claim — cannot mark funded")]
    VaultUnderfunded,
}
