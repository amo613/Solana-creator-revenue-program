use anchor_lang::prelude::*;

#[error_code]
pub enum VestingError {
    #[msg("Not authorized")]
    NotAuthorized,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Division by zero")]
    DivisionByZero,
    #[msg("Invalid token account")]
    InvalidTokenAccount,
    #[msg("All tokens have already been released")]
    AllTokensReleased,
    #[msg("Vesting vault is empty")]
    VaultEmpty,
    #[msg("Tranche BPS must be between 1 and 10000")]
    InvalidTrancheBps,
}
