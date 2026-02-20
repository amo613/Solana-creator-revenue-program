use anchor_lang::prelude::*;

#[error_code]
pub enum TokenFactoryError {
    #[msg("Not authorized — only platform admin can call this instruction")]
    NotAuthorized,

    #[msg("Offered percentage must be between 5% and 50%")]
    InvalidOfferedPercentage,

    #[msg("Creator profile already exists for this wallet")]
    CreatorAlreadyExists,

    #[msg("Invalid creator status for this operation")]
    InvalidCreatorStatus,

    #[msg("An overflow or underflow occurred during calculation")]
    MathOverflow,

    #[msg("IPO price must be greater than zero")]
    InvalidIpoPrice,

    #[msg("Mint authority has already been revoked")]
    MintAlreadyFinalized,

    #[msg("Offered shares have already been minted")]
    OfferedSharesAlreadyMinted,

    #[msg("The provided token account address is invalid")]
    InvalidTokenAccount,
}
