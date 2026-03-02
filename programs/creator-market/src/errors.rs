use anchor_lang::prelude::*;

#[error_code]
pub enum MarketError {
    #[msg("Not authorized — only platform admin can call this instruction")]
    NotAuthorized,

    #[msg("The platform is currently paused")]
    PlatformPaused,

    #[msg("An overflow or underflow occurred during calculation")]
    MathOverflow,

    #[msg("Division by zero")]
    DivisionByZero,

    #[msg("Presale has not started yet")]
    PresaleNotStarted,

    #[msg("Presale has already ended")]
    PresaleAlreadyEnded,

    #[msg("Presale is still active — cannot end yet")]
    PresaleStillActive,

    #[msg("Presale is already completed")]
    PresaleAlreadyCompleted,

    #[msg("Insufficient SOL payment for requested tokens")]
    InsufficientPayment,

    #[msg("Purchase would exceed presale allocation")]
    ExceedsPresaleAllocation,

    #[msg("Bonding curve is already completed")]
    CurveAlreadyCompleted,

    #[msg("Bonding curve is not active")]
    CurveNotActive,

    #[msg("Return amount is too small (slippage exceeded)")]
    ReturnAmountTooSmall,

    #[msg("Max SOL cost exceeded (slippage protection)")]
    MaxSolCostExceeded,

    #[msg("Price must be read directly from Raydium after migration")]
    PriceFromRaydiumDirectly,

    #[msg("Invalid presale timestamps")]
    InvalidPresaleTimestamps,

    #[msg("Creator profile status does not allow this operation")]
    InvalidCreatorStatus,

    #[msg("Fee recipient address does not match global config")]
    IncorrectFeeRecipient,

    #[msg("Already migrated to Raydium")]
    AlreadyMigrated,

    #[msg("Presale must be completed before migration")]
    PresaleNotCompleted,

    #[msg("Raydium CPI call failed")]
    RaydiumCpiFailed,

    #[msg("No tokens available for migration")]
    NoTokensForMigration,

    #[msg("Invalid mint account")]
    InvalidMint,

    #[msg("Invalid program account")]
    InvalidProgram,

    #[msg("Invalid token account — does not match expected ATA")]
    InvalidTokenAccount,

    #[msg("Fee exceeds the allowed maximum")]
    FeeTooHigh,
}
