use anchor_lang::prelude::*;
use crate::errors::MarketError;

/// Constant product AMM calculation: x * y = k
/// Given amount_in of token X, calculate amount_out of token Y
pub fn calc_amount_out(
    amount_in: u64,
    reserve_in: u64,
    reserve_out: u64,
    fee_bps: u64,
) -> Result<(u64, u64)> {
    let mut fee_amount = (amount_in as u128)
        .checked_mul(fee_bps as u128)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(MarketError::DivisionByZero)? as u64;

    // Minimum fee floor: dust trades (amount too small for integer division to yield ≥1)
    // should still pay at least 1 lamport if a fee rate is configured.
    if fee_amount == 0 && fee_bps > 0 && amount_in > 0 {
        fee_amount = 1;
    }

    let amount_in_after_fee = amount_in
        .checked_sub(fee_amount)
        .ok_or(MarketError::MathOverflow)?;

    let new_reserve_in = (reserve_in as u128)
        .checked_add(amount_in_after_fee as u128)
        .ok_or(MarketError::MathOverflow)?;

    let k = (reserve_in as u128)
        .checked_mul(reserve_out as u128)
        .ok_or(MarketError::MathOverflow)?;

    let new_reserve_out = k
        .checked_div(new_reserve_in)
        .ok_or(MarketError::DivisionByZero)?;

    // floor division intentional — standard AMM behavior (Uniswap/Orca/Raydium all use floor)
    let amount_out = (reserve_out as u128)
        .checked_sub(new_reserve_out)
        .ok_or(MarketError::MathOverflow)? as u64;

    Ok((amount_out, fee_amount))
}
