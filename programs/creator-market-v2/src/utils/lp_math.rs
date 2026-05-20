use anchor_lang::prelude::*;

use crate::constants::{LP_PRECISION, LP_THRESHOLD_DEFAULT_LAM};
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

/// Returns sqrt(p² + B_scaled) where p = threshold_lam − x_lam and
/// B_scaled = threshold_lam² × 5 / 32.
///
/// B_scaled is derived from the active threshold (not a fixed constant) so the
/// curve shape is invariant for any threshold T:
///   f(0) = 1.09 + √(32/37) ≈ 2.02   (peak, independent of T)
///   f(T) = 1.09                       (inflection, independent of T)
///   f(∞) → 0.09                       (floor, independent of T)
///
/// Overflow-safe: for T ≤ 1M SOL (10¹⁵ lamports), T²×5 ≤ 5×10³⁰ << u128::MAX.
/// For realistic x_lam ≤ total SOL supply (≈ 5.8×10¹⁷), p_sq ≤ 3.4×10³⁵ << u128::MAX.
fn hyperbolic_term(x_lam: u128, threshold_lam: u64) -> Result<u128> {
    let t: i128 = threshold_lam as i128;
    let p: i128 = t
        .checked_sub(x_lam as i128)
        .ok_or(MarketError::MathOverflow)?;
    let p_abs = p.unsigned_abs();
    let p_sq = p_abs
        .checked_mul(p_abs)
        .ok_or(MarketError::MathOverflow)?;

    // B_scaled = T² × 5 / 32 (= B/A² × T² with B=2.5, A=4)
    let t_u = threshold_lam as u128;
    let b_scaled = t_u
        .checked_mul(t_u)
        .ok_or(MarketError::MathOverflow)?
        .checked_mul(5)
        .ok_or(MarketError::MathOverflow)?
        .checked_div(32)
        .ok_or(MarketError::DivisionByZero)?;

    let inner = p_sq
        .checked_add(b_scaled)
        .ok_or(MarketError::MathOverflow)?;
    Ok(isqrt(inner))
}

/// Compute LP weight for a deposit of `sol_amount` lamports starting at position
/// `l_value`, using the pool's per-pool inflection point `threshold_lam`.
/// A `threshold_lam` of 0 falls back to `LP_THRESHOLD_DEFAULT_LAM` (40 SOL) so
/// pre-upgrade pools (zero-padded field) behave exactly as before.
///
/// weight = ∫[l_value → l_value+sol_amount] f(x) dx
/// f(x) = 1.09 + (T - x) / sqrt((T - x)² + B_scaled)
///
/// Integer approximation:
///   weight = 109×sol/100 − hyperbolic_term(end) + hyperbolic_term(start)
///
/// Always ≥ 0 because f(x) ≥ C = 0.09 for all x.
pub fn calc_weight(sol_amount: u64, l_value: u64, threshold_lam: u64) -> Result<u128> {
    let t = if threshold_lam == 0 {
        LP_THRESHOLD_DEFAULT_LAM
    } else {
        threshold_lam
    };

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

    let h_s = hyperbolic_term(s_lam, t)?;
    let h_e = hyperbolic_term(e_lam, t)?;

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
    // Fail loudly instead of silently truncating u128 → u64 (KNOWN-ISSUE #18).
    // Unreachable at any realistic lamport scale, but defensive in financial math.
    u64::try_from(pending).map_err(|_| error!(MarketError::MathOverflow))
}
