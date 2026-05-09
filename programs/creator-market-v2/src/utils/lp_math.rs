use anchor_lang::prelude::*;

use crate::constants::{LP_PRECISION, LP_THRESHOLD_LAM, LP_WEIGHT_B_SCALED};
use crate::errors::MarketError;

/// Newton's method integer square root (u128).
/// Converges in ~7 iterations. Returns floor(sqrt(n)).
fn isqrt(n: u128) -> u128 {
    if n == 0 {
        return 0;
    }
    let mut x = n;
    let mut y = (x + 1) / 2;
    while y < x {
        x = y;
        y = (x + n / x) / 2;
    }
    x
}

/// Returns sqrt(p² + B_SCALED) where p = LP_THRESHOLD_LAM − x_lam.
/// Safe: for realistic x_lam values (≤ total SOL supply ≈ 5.8×10¹⁷ lamports),
/// p_abs ≤ 5.8×10¹⁷ so p_sq ≤ 3.4×10³⁵ << u128::MAX.
fn hyperbolic_term(x_lam: u128) -> Result<u128> {
    let p: i128 = LP_THRESHOLD_LAM
        .checked_sub(x_lam as i128)
        .ok_or(MarketError::MathOverflow)?;
    let p_abs = p.unsigned_abs();
    let p_sq = p_abs
        .checked_mul(p_abs)
        .ok_or(MarketError::MathOverflow)?;
    let inner = p_sq
        .checked_add(LP_WEIGHT_B_SCALED)
        .ok_or(MarketError::MathOverflow)?;
    Ok(isqrt(inner))
}

/// Compute LP weight for a deposit of `sol_amount` lamports starting at position `l_value`.
///
/// weight = ∫[l_value → l_value+sol_amount] f(x) dx
/// f(x) = 1.09 + (40SOL - x) / sqrt((40SOL - x)² + B)
///
/// Integer approximation:
///   weight = 109×sol/100 − hyperbolic_term(end) + hyperbolic_term(start)
///
/// Always > 0 because f(x) ≥ C = 0.09 for all x.
pub fn calc_weight(sol_amount: u64, l_value: u64) -> Result<u128> {
    let s_lam = l_value as u128;
    let e_lam = s_lam
        .checked_add(sol_amount as u128)
        .ok_or(MarketError::MathOverflow)?;

    // Linear term: 1.09 × sol_amount
    let term1 = (sol_amount as u128)
        .checked_mul(109)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(100)
        .ok_or(MarketError::DivisionByZero)?;

    let h_s = hyperbolic_term(s_lam)?;
    let h_e = hyperbolic_term(e_lam)?;

    // weight = term1 + h_s − h_e (always ≥ 0 since f(x) > 0)
    let weight = term1
        .checked_add(h_s)
        .ok_or(MarketError::MathOverflow)?
        .checked_sub(h_e)
        .ok_or(MarketError::MathOverflow)?;

    Ok(weight)
}

/// Compute pending LP fees for a position using the Synthetix accumulator pattern.
///
/// pending = fixed_weight × (current_acc − checkpoint) / LP_PRECISION
/// Uses LP_PRECISION = 10^12 to match the accumulator update scale in buy/sell.
/// Returns 0 if no new fees since last checkpoint (no underflow risk).
pub fn calc_pending_fees(
    fixed_weight: u128,
    current_acc: u128,
    checkpoint: u128,
) -> Result<u64> {
    if current_acc <= checkpoint {
        return Ok(0);
    }
    let acc_since = current_acc - checkpoint; // safe: checked above
    let pending = fixed_weight
        .checked_mul(acc_since)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(LP_PRECISION)
        .ok_or(MarketError::DivisionByZero)?;
    Ok(pending as u64)
}
