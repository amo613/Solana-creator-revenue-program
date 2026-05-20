# creator-market-v2 — AMM, IPO & LP System

**Program ID:** `5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED`

This is the core financial engine of the platform. It manages the full lifecycle of a creator's token market: fixed-price IPO presale, transition to a constant-product AMM, and an LP provisioning system that rewards liquidity providers with a share of every trade.

> For full system prerequisites and monorepo setup, see [docs/setup.md](../setup.md).

---

## Configuration & Build

### Prerequisites

| Tool       | Version        |
| ---------- | -------------- |
| Rust       | stable (1.75+) |
| Anchor CLI | 0.30.1         |
| Solana CLI | 1.18.x         |

### Build

```bash
# Build only this program
anchor build -p creator_market_v2

# Build entire workspace (recommended — resolves cross-program CPI dependencies)
anchor build
```

The program has a CPI dependency on `token-factory` (declared in `Cargo.toml`). Always build the full workspace when either program changes to keep the linked CPI interface in sync.

Compiled artefacts:

| Path                                 | Description                   |
| ------------------------------------ | ----------------------------- |
| `target/deploy/creator_market_v2.so` | Deployable BPF binary         |
| `target/idl/creator_market_v2.json`  | ABI used by backend and tests |
| `target/types/creator_market_v2.ts`  | TypeScript types for the IDL  |

### Sync IDL to Backend

Run this after every program change before restarting the backend:

```bash
cp target/idl/creator_market_v2.json backend/src/idl/creator_market_v2.json
```

The backend's `config/solana.ts` loads IDL files from `src/idl/` at startup. A mismatch between the deployed program and the IDL file causes `AccountDiscriminatorMismatch` errors at runtime.

### Deploy to Localnet (for testing)

```bash
# Start a local validator (in a separate terminal)
solana-test-validator --reset

# Deploy
anchor deploy --provider.cluster localnet --program-name creator_market_v2

# Initialize GlobalConfig (one-time per deployment)
npx ts-node scripts/initialize-global.ts
```

### Deploy to Devnet

```bash
solana config set --url devnet
anchor deploy --provider.cluster devnet --program-name creator_market_v2
```

After deploying, confirm the program is live:

```bash
solana program show 5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED --url devnet
```

### Upgrade an Existing Deployment

```bash
anchor upgrade target/deploy/creator_market_v2.so \
  --program-id 5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED \
  --provider.cluster devnet
```

The upgrade authority must be the keypair in `~/.config/solana/id.json` (or the path set in `Anchor.toml [provider] wallet`).

> **Important**: Upgrading the program does not affect existing on-chain account data. Layout changes require careful migration — adding fields only at the end of structs is safe (existing accounts read new fields as zero). Removing or reordering fields is a breaking change requiring a new program ID.

### Post-Upgrade Checklist

1. `anchor build -p creator_market_v2`
2. `cp target/idl/creator_market_v2.json backend/src/idl/`
3. Redeploy backend service so it loads the new IDL
4. Verify `GlobalConfig` PDA still deserializes correctly

### Backend Environment Variables

The backend needs these variables to interact with this program:

| Variable                    | Value                                                                  |
| --------------------------- | ---------------------------------------------------------------------- |
| `CREATOR_MARKET_PROGRAM_ID` | `5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED`                         |
| `PLATFORM_TREASURY_WALLET`  | Platform treasury pubkey — must match `GlobalConfig.platform_treasury` |
| `PLATFORM_ADMIN_KEYPAIR`    | JSON byte array of admin keypair — must match `GlobalConfig.admin`     |
| `SOLANA_RPC_URL`            | Cluster RPC endpoint                                                   |

### Running Tests

```bash
# Full test suite (spins up local validator automatically)
anchor test

# Only the v2 market tests
npx ts-mocha -p ./tsconfig.json -t 1000000 tests/creator-market-v2.ts
```

---

## Source Layout

```
programs/creator-market-v2/src/
├── lib.rs                          Program entrypoint — 11 public instructions
├── state.rs                        Account data structures
├── constants.rs                    Seeds, numeric parameters, fee splits
├── errors.rs                       Error codes (34 variants)
├── events.rs                       Emitted events (7 types)
├── instructions/
│   ├── admin/
│   │   ├── initialize_global.rs    One-time admin setup
│   │   └── update_params.rs        Fee + pause admin controls
│   └── user/
│       ├── initialize_creator.rs   Create pool for a new creator
│       ├── buy_presale.rs          Fixed-price presale purchase
│       ├── end_presale.rs          Distribute presale SOL
│       ├── activate_amm.rs         Bootstrap AMM from presale state
│       ├── buy.rs                  AMM buy (fee-on-input)
│       ├── sell.rs                 AMM sell (fee-on-output)
│       ├── get_spot_price.rs       View instruction — current price
│       ├── deposit_liquidity.rs    Add SOL to LP pool
│       ├── claim_lp_fees.rs        Harvest accumulated LP fees
│       └── withdraw_liquidity.rs   Exit LP position, burn NFT
└── utils/
    ├── calc.rs                     Constant-product x*y=k math
    ├── lp_math.rs                  Hyperbolic weight model + Synthetix accumulator
    └── transfer.rs                 SOL and Token-2022 transfer helpers
```

---

## State Accounts

### GlobalConfig

Singleton PDA. Seeds: `["global_v2"]`.

```
Field                 Type     Size   Description
─────────────────────────────────────────────────────────────────────
admin                 Pubkey   32     Platform admin — only signer for admin instructions
platform_treasury     Pubkey   32     Receives platform's share of fees
fee_basis_points      u64       8     Global trading fee rate (100 = 1%, max 1000 = 10%)
paused                bool      1     Emergency kill switch; blocks all user operations
bump                  u8        1     PDA bump
─ padding             [u8;64]  64     Reserved for future fields
Total: 8 + 32+32+8+1+1+64 = 146 bytes
```

### PoolState

One per creator. Seeds: `["pool_state_v2", mint]`.

```
Field                          Type     Description
────────────────────────────────────────────────────────────────────────
creator_profile                Pubkey   Link to token-factory CreatorProfile
mint                           Pubkey   SPL Token-2022 mint address
presale_price_lamports         u64      Fixed price per share during IPO (lamports)
presale_total_shares           u64      Max shares available in presale
presale_shares_sold            u64      Shares sold so far
presale_sol_raised             u64      Gross SOL collected (before distribution)
presale_start_ts               i64      Unix timestamp; buy_presale rejects before this
presale_end_ts                 i64      Unix timestamp; buy_presale rejects after this
presale_complete               bool     Set true by end_presale (gate for activate_amm)
virtual_token_reserves         u64      AMM virtual token side (drives price)
virtual_sol_reserves           u64      AMM virtual SOL side (drives price)
real_token_reserves            u64      Actual tokens available in pool vault
real_sol_reserves              u64      Actual SOL held by PoolState PDA
token_total_supply             u64      Always 1,000,000,000
creator_revenue_accumulated    u64      Running total of creator fee revenue (informational)
amm_live                       bool     True after activate_amm; required for buy/sell
creator_wallet                 Pubkey   Destination for creator's fee share per trade
bump                           u8       PDA bump
reward_per_weight_acc          u128     Synthetix accumulator (see LP section)
lp_fees_claimable              u64      SOL in PoolState earmarked for LP claims
─ padding                      [u8;16]  Layout compatibility with pre-LP accounts
Total: 267 bytes (discriminator inclusive)
```

The `reward_per_weight_acc` and `lp_fees_claimable` fields sit at the end of the struct. Pre-LP on-chain accounts have 40 bytes of zero-padding at those offsets, so old accounts deserialize with `reward_per_weight_acc = 0` and `lp_fees_claimable = 0` without any migration.

### LpVaultState

One per pool. Seeds: `["lp_vault_v2", pool_state]`.

```
Field                  Type      Description
─────────────────────────────────────────────────────────────────────────
pool_state             Pubkey    Back-reference to owning pool
next_l_value           u64       Monotonic SOL depth counter (only increments on deposit)
total_lp_sol_deposited u64       Cumulative SOL deposited across all positions
total_lp_fees_ever     u64       Cumulative LP fees ever distributed (informational)
total_weight_in_pool   u128      Sum of all active position weights
lp_fee_bps             u16       LP share of total trading fee (default 3500 = 35%)
lp_count               u32       Number of active LP positions
bump                   u8        PDA bump
─ padding              [u8;41]   Alignment padding
Total: 128 bytes
```

### LpNftPosition

One per LP deposit. Seeds: `["lp_pos_v2", nft_mint]`.

```
Field               Type     Description
────────────────────────────────────────────────────────────────────────
nft_mint            Pubkey   The Token-2022 NFT mint (supply = 1) for this position
pool_state          Pubkey   Back-reference to owning pool
sol_amount          u64      SOL deposited (lamports)
l_value             u64      Snapshot of next_l_value at deposit time (immutable)
fixed_weight        u128     Weight at time of deposit (immutable — see weight model)
reward_checkpoint   u128     Accumulator value at last claim
fees_claimed        u64      Lifetime fees claimed by this position (informational)
locked_until        i64      Unix timestamp; withdraw_liquidity rejects before this
bump                u8       PDA bump
─ padding           [u8;7]   Alignment padding
Total: 144 bytes
```

---

## Instruction Reference

### `initialize_global(fee_basis_points: u64)`

Admin-only. Called once at deployment. Creates `GlobalConfig`.

Constraints:

- `fee_basis_points <= 1000` (max 10%)
- Signer must become the `admin`

---

### `update_params(fee_basis_points: Option<u64>, paused: Option<bool>)`

Admin-only. Updates fee rate or pause flag. Uses `Option` so only provided fields change.

---

### `initialize_creator(presale_start_ts: i64, presale_end_ts: i64)`

Admin-only. Initializes `PoolState` and `LpVaultState` for a new creator token.

Constraints:

- `presale_start_ts > 0`
- `presale_end_ts > presale_start_ts`
- Creator's `token-factory::CreatorProfile` status must be `IpoActive`

At creation, `presale_price_lamports` and `presale_total_shares` are read from the linked `CreatorProfile`. Both AMM reserve fields and `amm_live` are zero/false — they are set later by `activate_amm`.

---

### `buy_presale(tokens_to_buy: u64)`

Fixed-price IPO purchase. Platform must not be paused.

```
SOL required = tokens_to_buy × pool_state.presale_price_lamports
```

Checks (in order):

1. `!global_config.paused`
2. `clock.unix_timestamp >= presale_start_ts`
3. `clock.unix_timestamp < presale_end_ts`
4. `!presale_complete`
5. `presale_shares_sold + tokens_to_buy <= presale_total_shares`
6. User provides exactly the required SOL

SOL flows: user → `PoolState` PDA (holds gross until `end_presale`).
Tokens flow: `PoolState` vault ATA → user ATA (Token-2022 transfer signed by pool PDA).

Emits: `PresaleBuyEvent { buyer, mint, tokens_bought, sol_paid, remaining_presale_shares, timestamp }`.

---

### `end_presale()`

Permissionless — anyone can call after `presale_end_ts` has passed.

Splits accumulated `presale_sol_raised`:

```
creator_amount  = presale_sol_raised × 9500 / 10000   (95%)
platform_amount = presale_sol_raised ×  250 / 10000   (2.5%)
amm_seed        = presale_sol_raised -  creator_amount - platform_amount  (2.5%)
```

The `amm_seed` SOL stays in the `PoolState` account — it becomes `real_sol_reserves` when `activate_amm` runs.

Sets `presale_complete = true`.

Emits: `PresaleEndedEvent { mint, total_sol_raised, total_shares_sold, amm_sol_liquidity, timestamp }`.

---

### `activate_amm()`

Permissionless — anyone can call after `end_presale` has completed.

Reads the current token vault balance and SOL balance of `PoolState`, then sets:

```
real_token_reserves  = pool_vault.amount  (all unsold presale shares)
real_sol_reserves    = pool_state.lamports  (the 2.5% AMM seed)
virtual_sol_reserves = presale_price_lamports × INITIAL_VIRTUAL_TOKEN_RESERVES
virtual_token_reserves = INITIAL_VIRTUAL_TOKEN_RESERVES
amm_live = true
```

The virtual reserves are set so that the AMM's spot price at activation equals the presale price, ensuring smooth price continuity.

Emits: `AmmActivatedEvent { mint, real_token_reserves, real_sol_reserves, timestamp }`.

---

### `buy(amount: u64, max_sol_cost: u64, min_tokens_out: u64)`

AMM purchase. Requires `amm_live = true`.

**Mechanics (fee-on-input):**

```
total_fee        = amount × fee_bps / 10_000   (minimum 1 lamport if fee_bps > 0)
sol_after_fee    = amount - total_fee
tokens_out       = calc_amount_out(sol_after_fee, virtual_sol_reserves, virtual_token_reserves)
```

The AMM calculation uses virtual reserves to determine `tokens_out`, but only `sol_after_fee` updates `real_sol_reserves`. Virtual reserves track the full AMM price curve.

**Fee distribution:**

```
platform_fee = total_fee × 3500 / 10_000  → platform treasury (direct transfer)
creator_fee  = total_fee × 3000 / 10_000  → creator wallet (direct transfer)
lp_fee       = total_fee - platform_fee - creator_fee
```

If `total_weight_in_pool > 0`: `lp_fee` stays in `PoolState` and the accumulator updates:

```
reward_per_weight_acc += lp_fee × LP_PRECISION / total_weight_in_pool
lp_fees_claimable    += lp_fee
```

If no LPs: `lp_fee` is added to `real_sol_reserves` (deepens the pool).

**Reserve update:**

```
virtual_sol_reserves  += sol_after_fee
virtual_token_reserves -= tokens_out
real_sol_reserves     += sol_after_fee  (+ lp_fee if no LPs)
real_token_reserves   -= tokens_out
```

Slippage protection: transaction reverts if `amount > max_sol_cost` or `tokens_out < min_tokens_out`.

Emits: `TradeEvent { trader, mint, is_buy: true, token_amount, sol_amount, price_per_token, timestamp }`.

---

### `sell(amount: u64, min_sol_output: u64)`

AMM sell. Requires `amm_live = true`.

**Mechanics (fee-on-output):**

```
gross_sol_out = calc_amount_out(amount, virtual_token_reserves, virtual_sol_reserves)
total_fee     = gross_sol_out × fee_bps / 10_000
net_sol_out   = gross_sol_out - total_fee
```

Fee distribution is identical to `buy` (35/30/35 split). User receives `net_sol_out`.

Slippage protection: reverts if `net_sol_out < min_sol_output`.

Emits: `TradeEvent { trader, mint, is_buy: false, ... }`.

---

### `get_spot_price()`

View instruction (no state change). Returns:

```
price = virtual_sol_reserves × 1_000_000 / virtual_token_reserves
```

Price is denominated in lamports per share, scaled by 10⁶ to preserve decimal precision without floating point.

---

### `deposit_liquidity(sol_amount: u64)`

Adds SOL to the LP pool. Requires `amm_live = true`, `sol_amount >= 100_000_000` (0.1 SOL).

**Steps:**

1. Transfer `sol_amount` from user wallet to `PoolState` PDA.
2. Compute `fixed_weight = calc_weight(sol_amount, lp_vault_state.next_l_value)` (see weight model).
3. Mint a new Token-2022 NFT (supply = 1, decimals = 0) to user's ATA.
4. Create `LpNftPosition` PDA with:
   - `sol_amount`, `l_value = next_l_value`, `fixed_weight`
   - `reward_checkpoint = pool_state.reward_per_weight_acc` (no backdated fees)
   - `locked_until = clock.unix_timestamp + 604_800` (7 days)
5. Increment `lp_vault_state.next_l_value += sol_amount`.
6. Increment `lp_vault_state.total_weight_in_pool += fixed_weight`.
7. Increment `lp_vault_state.lp_count`.

Emits: `LpDepositEvent { depositor, mint, nft_mint, sol_amount, fixed_weight, l_value, timestamp }`.

---

### `claim_lp_fees()`

Harvests pending LP fees for a position. Caller must hold the LP NFT (verified via Token-2022 ATA balance check).

```
pending = fixed_weight × (reward_per_weight_acc - reward_checkpoint) / LP_PRECISION
```

Transfers `pending` SOL from `PoolState` to caller. Updates:

- `position.reward_checkpoint = pool_state.reward_per_weight_acc`
- `position.fees_claimed += pending`
- `pool_state.lp_fees_claimable -= pending`

Reverts if `pending == 0`.

Emits: `LpFeeClaimEvent { claimant, mint, nft_mint, amount, timestamp }`.

---

### `withdraw_liquidity()`

Full LP exit. Requires `locked_until <= clock.unix_timestamp`.

**Steps:**

1. Auto-claim any pending fees (same math as `claim_lp_fees`).
2. Verify pool SOL floor: `real_sol_reserves - sol_amount >= LP_MIN_POOL_SOL_FLOOR` (1 SOL).
3. Transfer `sol_amount` from `PoolState` to caller.
4. Decrement `lp_vault_state.total_weight_in_pool -= fixed_weight`.
5. Decrement `lp_vault_state.lp_count`.
6. Burn the LP NFT.
7. Close the `LpNftPosition` account, returning lamports to caller.

Emits: `LpWithdrawEvent { withdrawer, mint, nft_mint, sol_returned, fees_auto_claimed, timestamp }`.

---

## AMM Mathematics

### Constant-Product Formula

The AMM uses `x * y = k` where `x = virtual_sol_reserves` and `y = virtual_token_reserves`.

```rust
// calc.rs — calc_amount_out
fn calc_amount_out(amount_in, reserve_in, reserve_out, fee_bps) -> (amount_out, fee_amount):
    fee_amount       = max(amount_in × fee_bps / 10_000, 1)  // floor + dust floor
    amount_in_net    = amount_in - fee_amount
    new_reserve_in   = reserve_in + amount_in_net
    new_reserve_out  = k / new_reserve_in                     // floor division (standard AMM)
    amount_out       = reserve_out - new_reserve_out
```

Floor division is intentional and matches Uniswap/Orca/Raydium behavior.

### Virtual vs Real Reserves

The AMM maintains two parallel reserve pairs:

- **Virtual reserves** (`virtual_sol_reserves`, `virtual_token_reserves`): drive price calculation. Set at AMM activation with a non-zero virtual SOL baseline so the initial spot price equals the presale price. They accumulate every SOL in (fee-net) from buys.
- **Real reserves** (`real_sol_reserves`, `real_token_reserves`): track actual assets custodied by the `PoolState` account. Used to enforce solvency constraints (e.g., LP floor check).

Virtual reserves are always ≥ real reserves because virtual reserves were seeded with an initial offset at activation.

### Price Calculation

```
spot_price_lamports = virtual_sol_reserves × 1_000_000 / virtual_token_reserves
```

The 10⁶ scale factor ensures sub-lamport price precision is preserved in integer arithmetic. Indexers must divide by 10⁶ to get the lamport price.

---

## LP Weight Model

### Motivation

A naive LP system where all depositors earn fees proportionally to SOL deposited would incentivize early depositors to earn outsized returns compared to late depositors who deposit at higher pool depth. The hyperbolic weight model assigns higher weight to deposits made when the pool is deeper, partially compensating for the higher opportunity cost.

### Weight Formula

For a deposit of `sol_amount` lamports made when the cumulative pool depth is `l_value`:

```
weight = ∫[l_value → l_value + sol_amount]  f(x)  dx

where  f(x) = 1.09 + (40_SOL - x) / sqrt((40_SOL - x)² + B)
```

Constants:

- `LP_THRESHOLD_LAM = 40_000_000_000` (40 SOL inflection point)
- `LP_WEIGHT_B_SCALED = 250_000_000_000_000_000_000` (B×10¹⁸, used for integer `isqrt`)
- `LP_WEIGHT_PRECISION = 1_000_000_000` (10⁹ — weight scale)

The integral evaluates to:

```
weight = 1.09 × sol_amount + hyperbolic_term(l_value) - hyperbolic_term(l_value + sol_amount)
```

where `hyperbolic_term(x) = sqrt((40_SOL - x)² + B)`.

`f(x)` is always positive (min ≈ 0.09 as x → ∞), so `weight > 0` for any deposit.

**Implementation (integer arithmetic):**

```rust
// lp_math.rs
fn calc_weight(sol_amount, l_value):
    term1 = sol_amount × 109 / 100           // 1.09 × sol linear term
    h_s   = isqrt(p_s² + B_SCALED)           // hyperbolic at start
    h_e   = isqrt(p_e² + B_SCALED)           // hyperbolic at end
    weight = term1 + h_s - h_e
```

`isqrt` uses Newton's method and converges in ≈7 iterations.

### Fee Accumulator (Synthetix Pattern)

The global accumulator `reward_per_weight_acc` increments on every trade:

```
reward_per_weight_acc += lp_fee × LP_PRECISION / total_weight_in_pool
```

A position's pending fees are:

```
pending = fixed_weight × (current_acc - reward_checkpoint) / LP_PRECISION
```

Because `fixed_weight` is snapshotted at deposit time and never changes, this formula is O(1) regardless of the number of LP positions or the number of trades since deposit. The `reward_checkpoint` is updated to `current_acc` after each claim.

`LP_PRECISION = 10¹²` is used to preserve sub-lamport precision through integer division.

---

## Events

| Event               | Trigger              | Key Fields                                                      |
| ------------------- | -------------------- | --------------------------------------------------------------- |
| `PresaleBuyEvent`   | `buy_presale`        | buyer, mint, tokens_bought, sol_paid, remaining                 |
| `PresaleEndedEvent` | `end_presale`        | mint, total_sol_raised, total_shares_sold, amm_sol_liquidity    |
| `AmmActivatedEvent` | `activate_amm`       | mint, real_token_reserves, real_sol_reserves                    |
| `TradeEvent`        | `buy` / `sell`       | trader, mint, is_buy, token_amount, sol_amount, price_per_token |
| `LpDepositEvent`    | `deposit_liquidity`  | depositor, nft_mint, sol_amount, fixed_weight, l_value          |
| `LpFeeClaimEvent`   | `claim_lp_fees`      | claimant, nft_mint, amount                                      |
| `LpWithdrawEvent`   | `withdraw_liquidity` | withdrawer, nft_mint, sol_returned, fees_auto_claimed           |

All events are picked up by the Helius webhook indexer and stored in the backend database.

---

## Error Codes

| Code                       | Condition                                                 |
| -------------------------- | --------------------------------------------------------- |
| `NotAuthorized`            | Caller is not the admin or does not match expected signer |
| `PlatformPaused`           | `GlobalConfig.paused = true`                              |
| `MathOverflow`             | Arithmetic overflow/underflow in checked operations       |
| `DivisionByZero`           | Zero denominator in fee or AMM calculation                |
| `PresaleNotStarted`        | `clock < presale_start_ts`                                |
| `PresaleAlreadyEnded`      | `clock >= presale_end_ts`                                 |
| `PresaleStillActive`       | `end_presale` called before `presale_end_ts`              |
| `PresaleAlreadyCompleted`  | `buy_presale` called after `presale_complete = true`      |
| `InsufficientPayment`      | SOL provided < required for requested tokens              |
| `ExceedsPresaleAllocation` | Would push `presale_shares_sold > presale_total_shares`   |
| `AmmNotLive`               | `buy`/`sell` called before `amm_live = true`              |
| `AmmAlreadyLive`           | `activate_amm` called twice                               |
| `ReturnAmountTooSmall`     | `tokens_out < min_tokens_out` (slippage)                  |
| `MaxSolCostExceeded`       | `amount > max_sol_cost` (slippage)                        |
| `PresaleNotCompleted`      | `activate_amm` before `presale_complete`                  |
| `NoTokensInVault`          | Pool vault has no tokens when `activate_amm` runs         |
| `FeeTooHigh`               | `fee_basis_points > 1000`                                 |
| `InsufficientSolLiquidity` | Pool cannot cover sell output                             |
| `LpAmmNotLive`             | `deposit_liquidity` before `amm_live`                     |
| `LpDepositTooSmall`        | `sol_amount < 100_000_000`                                |
| `LpWithdrawLocked`         | `locked_until > clock.unix_timestamp`                     |
| `LpPoolFloorBreached`      | Withdrawal would leave pool with < 1 SOL                  |
| `LpNoFeesToClaim`          | `pending == 0`                                            |
| `LpNotNftOwner`            | Caller does not hold the LP NFT                           |

---

## Constants Reference

```
INITIAL_VIRTUAL_TOKEN_RESERVES  = 1_073_000_000      Price continuity at AMM activation
TOKEN_DECIMAL                   = 0                  Shares are whole numbers
PRESALE_CREATOR_SHARE_BPS       = 9500               95% of presale SOL to creator
PRESALE_PLATFORM_SHARE_BPS      = 250                2.5% to platform treasury
PRESALE_AMM_LIQUIDITY_BPS       = 250                2.5% as AMM seed SOL
TRADING_FEE_PLATFORM_SHARE_BPS  = 3500               35% of trading fee to platform
TRADING_FEE_CREATOR_SHARE_BPS   = 3000               30% of trading fee to creator
TRADING_FEE_LP_SHARE_BPS        = 3500               35% of trading fee to LP pool
LP_PRECISION                    = 1_000_000_000_000  10^12 — accumulator scale
LP_WEIGHT_PRECISION             = 1_000_000_000      10^9  — weight scale
LP_THRESHOLD_LAM                = 40_000_000_000     40 SOL weight inflection
LP_MIN_DEPOSIT_LAMPORTS         = 100_000_000        0.1 SOL minimum LP deposit
LP_MIN_POOL_SOL_FLOOR           = 1_000_000_000      1 SOL minimum pool depth post-withdraw
LP_LOCK_SECONDS                 = 604_800            7 days withdrawal lock
LP_DEFAULT_FEE_BPS              = 3500               Default LP fee share (matches constant)
```

---

## Backwards Compatibility — Pre-LP Pools

Pools deployed before the LP system upgrade have `PoolState` accounts with 40 bytes of zero-padding at the `reward_per_weight_acc` / `lp_fees_claimable` offset. Deserializing these accounts with the new layout produces `reward_per_weight_acc = 0` and `lp_fees_claimable = 0`, which is correct — those pools have never accumulated LP fees.

The `LpVaultState` account is initialized lazily on the first `buy` or `sell` via `init_if_needed`, so no migration transaction is required for existing pools.
