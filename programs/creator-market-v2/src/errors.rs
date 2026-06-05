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

    #[msg("AMM is not live yet — call activate_amm after presale ends")]
    AmmNotLive,

    #[msg("AMM is already live")]
    AmmAlreadyLive,

    #[msg("Return amount is too small (slippage exceeded)")]
    ReturnAmountTooSmall,

    #[msg("Max SOL cost exceeded (slippage protection)")]
    MaxSolCostExceeded,

    #[msg("Invalid presale timestamps")]
    InvalidPresaleTimestamps,

    #[msg("Creator profile status does not allow this operation")]
    InvalidCreatorStatus,

    #[msg("Fee recipient address does not match global config")]
    IncorrectFeeRecipient,

    #[msg("Presale must be completed before activating AMM")]
    PresaleNotCompleted,

    #[msg("No tokens available in pool vault")]
    NoTokensInVault,

    #[msg("Invalid mint account")]
    InvalidMint,

    #[msg("Invalid token account — does not match expected ATA")]
    InvalidTokenAccount,

    #[msg("Fee exceeds the allowed maximum")]
    FeeTooHigh,

    #[msg("Pool has insufficient SOL liquidity to fill this sell — try a smaller amount")]
    InsufficientSolLiquidity,

    #[msg("offered_shares exceeds total_supply — cannot allocate more than 1 billion shares")]
    InvalidAllocation,

    #[msg("Amount must be greater than zero")]
    ZeroAmount,

    #[msg("AMM cannot activate with zero SOL liquidity — presale raised no SOL")]
    InsufficientAmmLiquidity,

    // LP system errors
    #[msg("AMM must be live before providing liquidity")]
    LpAmmNotLive,

    #[msg("Deposit amount is below the minimum (1 SOL)")]
    LpDepositTooSmall,

    #[msg("Position is still locked — 7-day withdrawal lock has not expired")]
    LpWithdrawLocked,

    #[msg("Pool SOL balance is insufficient for LP withdrawal")]
    LpPoolFloorBreached,

    #[msg("No LP fees available to claim for this position")]
    LpNoFeesToClaim,

    #[msg("LP vault does not belong to this pool")]
    LpVaultPoolMismatch,

    #[msg("Caller does not hold the LP NFT for this position")]
    LpNotNftOwner,

    #[msg("LP threshold must be 0 (default) or between LP_THRESHOLD_MIN and LP_THRESHOLD_MAX")]
    LpThresholdOutOfRange,

    #[msg("LP threshold cannot be changed after the first liquidity position exists")]
    LpThresholdLocked,

    // Dividend-enforcement errors
    #[msg("No funded creator-USDC dividend exists for this round — cannot release creator funds")]
    DividendNotFunded,

    #[msg("Nothing to release / sweep — escrow and retained are empty")]
    NothingToRelease,

    #[msg("Distributor is not a default (SOL) distributor")]
    NotDefaultDistributor,

    // Soft-cap / refund errors (NEW-IPO.md)
    #[msg("Presale raised below the minimum soft cap — cannot end/pay out a failed IPO")]
    PresaleBelowSoftCap,

    #[msg("Presale did not fail (it sold out or met the soft cap) — refunds are not available")]
    PresaleNotFailed,
}
