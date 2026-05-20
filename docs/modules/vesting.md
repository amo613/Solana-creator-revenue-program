# vesting — Creator Share Lock & Release

**Program ID:** `97ApgradvGz4agEnAJoBswGt5L95wrboEnsoTZYcLnt`

The vesting program locks a creator's retained shares (the portion of their 1B shares not offered for public sale) in a time-locked vault. Rather than unlocking on a fixed calendar schedule, shares are released progressively as dividend rounds are funded — each funded quarter unlocks an additional 5% of the total locked amount. This directly ties creator share liquidity to the platform's revenue health: a creator who never generates verified revenue never unlocks their shares.

> For full system prerequisites and monorepo setup, see [docs/setup.md](../setup.md).

---

## Configuration & Build

### Build

```bash
anchor build -p vesting
# Or full workspace:
anchor build
```

Artefacts:

| Path                       | Description           |
| -------------------------- | --------------------- |
| `target/deploy/vesting.so` | Deployable BPF binary |
| `target/idl/vesting.json`  | ABI used by backend   |

### Sync IDL to Backend

```bash
cp target/idl/vesting.json backend/src/idl/vesting.json
```

### Deploy

```bash
anchor deploy --provider.cluster devnet --program-name vesting

# Verify
solana program show 97ApgradvGz4agEnAJoBswGt5L95wrboEnsoTZYcLnt --url devnet
```

### Post-Deploy Initialization

```bash
npx ts-node scripts/initialize-vesting.ts
```

Creates the `VestingConfig` singleton PDA. Required once per fresh deployment before `initialize_vesting` can be called for any creator.

### Backend Environment Variables

The vesting program ID is referenced in the backend's `solanaService.ts` — add it to `.env`:

| Variable                 | Value                                            |
| ------------------------ | ------------------------------------------------ |
| `VESTING_PROGRAM_ID`     | `97ApgradvGz4agEnAJoBswGt5L95wrboEnsoTZYcLnt`    |
| `PLATFORM_ADMIN_KEYPAIR` | Admin keypair — signs `release_dividend_tranche` |
| `SOLANA_RPC_URL`         | Cluster RPC endpoint                             |

### Retry Job Configuration

The `vestingRetryJob` runs via BullMQ. Its retry behaviour is controlled by BullMQ queue options in `jobs/vestingRetryJob.ts`. Default configuration:

```typescript
// Retries a failed release up to 10 times with exponential backoff
{ attempts: 10, backoff: { type: 'exponential', delay: 5000 } }
```

To monitor the vesting retry queue in development, open Prisma Studio alongside the backend and watch the `DividendRound` table for the `vestingReleased` flag.

### Running Tests

No dedicated vesting test file exists yet. Vesting behaviour is covered through the full end-to-end flow in `tests/devnet-e2e.ts`.

---

## Design Philosophy

**Revenue-gated vesting** rather than time-gated vesting. The standard approach (cliff + linear over N months) is replaced with a mechanism where each quarterly dividend distribution acts as the trigger for a vesting tranche. This has two effects:

1. **Alignment**: Creators are incentivized to generate real revenue that the platform can verify, because revenue verification is the prerequisite for unlocking their shares.
2. **Investor protection**: Investors know that creator share supply only enters circulation after the platform has confirmed revenue and distributed dividends — large unlocks cannot happen ahead of value creation.

The maximum number of rounds is 20 (5% × 20 = 100%), covering five years of quarterly distributions.

---

## State Accounts

### VestingConfig

Singleton PDA. Seeds: `["vesting_config"]` (or similar — derived at `initialize_vesting_config`).

```
Field   Type    Description
────────────────────────────────────
admin   Pubkey  Platform admin
```

### VestingAccount

One per creator. Seeds: `["vesting", creator_wallet, mint]`.

```
Field             Type       Description
──────────────────────────────────────────────────────────────────────────
creator_wallet    Pubkey     Creator's wallet — beneficiary of unlocked shares
mint              Pubkey     Creator's Token-2022 mint
vault             Pubkey     PDA-controlled ATA holding the locked shares
total_locked      u64        Initial locked amount (set at initialize_vesting; immutable)
released_amount   u64        Running total of shares released so far
tranche_bps       u16        Basis points per release (500 = 5%)
released_rounds   u32        Bitmask — bit i set means round i+1 has been released
bump              u8         PDA bump
```

The `released_rounds` bitmask supports up to 32 rounds (currently only 20 are meaningful at 5% each). Setting a bit is the idempotency mechanism — `release_dividend_tranche` checks the bit before releasing and reverts if already set.

### VestingRelease

One per (vesting_account, round) pair. Seeds derived from `vesting_account` + round number.

```
Field           Type   Description
───────────────────────────────────────────────────────
vesting_account Pubkey Parent vesting account
round           u8     Which round this release corresponds to (1–20)
amount          u64    Shares released in this tranche
released_at     i64    Unix timestamp of release
```

This account provides an auditable per-round release record, complementing the bitmask on `VestingAccount`.

---

## Instructions

### `initialize_vesting_config()`

Admin-only. Creates `VestingConfig`. Called once at deployment.

---

### `initialize_vesting(total_locked: u64)`

Admin-only. Creates `VestingAccount` and the vault ATA for a creator.

Called after `token-factory::create_creator_token` has minted and distributed shares. The `retained_shares` are already in the vault ATA at this point (transferred during `create_creator_token`). This instruction records the initial locked amount and configures the `tranche_bps = 500` (5%).

Constraints:

- `total_locked > 0`
- Vault ATA must already hold at least `total_locked` tokens
- `vesting_enabled` flag on the `CreatorProfile` is set to `true`

---

### `release_dividend_tranche(round: u8)`

Admin-only (called by backend automatically after `fund_distributor`).

**Steps:**

1. Check `released_rounds` bitmask — if bit for `round` is set, revert with `AlreadyReleased`.
2. Compute tranche: `amount = total_locked × tranche_bps / 10_000` (= 5% of total).
3. Cap at remaining locked: `amount = min(amount, total_locked - released_amount)`.
4. Transfer `amount` from vault ATA to creator's wallet ATA (PDA-signed).
5. Set bit for `round` in `released_rounds`.
6. Increment `released_amount += amount`.
7. Create `VestingRelease` record.

**Idempotency**: The bitmask check ensures the same round cannot trigger two releases even if the backend retries. The backend's `vestingRetryJob` re-attempts failed calls safely because of this.

---

## Vesting Schedule Example

Assuming a creator with 200,000,000 retained shares (20% of 1B total supply):

```
Round  Quarter     Tranche (5%)   Cumulative Released   Remaining Locked
─────────────────────────────────────────────────────────────────────────
  1    Q1 Year 1   10,000,000        10,000,000          190,000,000
  2    Q2 Year 1   10,000,000        20,000,000          180,000,000
  3    Q3 Year 1   10,000,000        30,000,000          170,000,000
  4    Q4 Year 1   10,000,000        40,000,000          160,000,000
  5    Q1 Year 2   10,000,000        50,000,000          150,000,000
  …
 20    Q4 Year 5   10,000,000       200,000,000                    0
```

If a creator does not generate verified revenue in a given quarter, no dividend round is funded, and no tranche is released that quarter. The creator's remaining locked shares accumulate — they do not expire.

---

## Backend — vestingRetryJob

Because RPC calls can fail on devnet (slow block finalization, timeouts), the backend runs a `vestingRetryJob` via BullMQ that:

1. Queries the database for dividend rounds that have been `funded = true` but whose vesting tranche has not yet been confirmed on-chain.
2. Calls `vesting::release_dividend_tranche` for each pending round.
3. Retries with exponential backoff on failure.
4. Marks the round as vesting-released in the database once on-chain confirmation is received.

The on-chain idempotency (bitmask check) means duplicate calls are safe — the second call reverts cleanly without side effects.

---

## Integration Diagram

```
dividend-distributor::fund_distributor (round N)
    │
    │ Backend detects funding event
    ▼
vesting::release_dividend_tranche(round=N)
    │
    ├── Check: bit N not set in released_rounds
    ├── amount = total_locked × 5%
    ├── Transfer from vault ATA → creator wallet ATA
    └── Set bit N in released_rounds
```

---

## Token-2022 Vault

The vesting vault is an Associated Token Account owned by the `VestingAccount` PDA (not the creator's wallet). Token-2022 program handles the actual transfer, using the PDA as signer via seeds. The creator cannot access the vault directly — only the `release_dividend_tranche` instruction can move tokens out.
