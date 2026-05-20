# dividend-distributor — Quarterly USDC Payouts

**Program ID:** `8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU`

**Devnet USDC Mint:** `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`

The dividend distributor enables quarterly USDC payouts to creator share holders. Rather than iterating over all holders on-chain (impossible at scale), it uses a Merkle-proof claim system: the backend computes each wallet's entitlement off-chain, builds a Merkle tree, publishes only the root on-chain, and holders claim their individual amounts by submitting a proof.

> For full system prerequisites and monorepo setup, see [docs/setup.md](../setup.md).

---

## Configuration & Build

### Build

```bash
anchor build -p dividend_distributor
# Or full workspace:
anchor build
```

Artefacts:

| Path                                    | Description           |
| --------------------------------------- | --------------------- |
| `target/deploy/dividend_distributor.so` | Deployable BPF binary |
| `target/idl/dividend_distributor.json`  | ABI used by backend   |

### Sync IDL to Backend

```bash
cp target/idl/dividend_distributor.json backend/src/idl/dividend_distributor.json
```

### Deploy

```bash
anchor deploy --provider.cluster devnet --program-name dividend_distributor

# Verify
solana program show 8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU --url devnet
```

### Post-Deploy Initialization

```bash
npx ts-node scripts/initialize-dividend-distributor.ts
```

Creates the `DividendConfig` singleton PDA. Must be run once per fresh deployment before any distributor can be created.

### Backend Environment Variables

| Variable                               | Value                                                          |
| -------------------------------------- | -------------------------------------------------------------- |
| `DIVIDEND_DISTRIBUTOR_PROGRAM_ID`      | `8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU`                 |
| `USDC_MINT`                            | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (devnet)        |
| `PLATFORM_ADMIN_KEYPAIR`               | Admin keypair — funds distributors and calls `new_distributor` |
| `PINATA_API_KEY` / `PINATA_API_SECRET` | For storing Merkle tree data on IPFS                           |

### Devnet USDC

The devnet USDC mint (`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`) is a publicly-accessible faucet mint. To mint test USDC to the admin ATA for funding distributors in local/devnet testing:

```bash
# Create ATA for admin wallet
spl-token create-account 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU \
  --url devnet

# Mint tokens (requires mint authority — devnet faucet mint)
spl-token mint 4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU 1000000 \
  <admin-ata-address> --url devnet
```

For mainnet, replace `USDC_MINT` with the mainnet USDC address: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`.

### Running Tests

```bash
npx ts-mocha -p ./tsconfig.json -t 1000000 tests/dividend-distributor.ts
```

---

## Design Rationale

### Why Merkle Proofs?

A naïve on-chain distribution would require iterating over every holder and calling a transfer for each — this is both prohibitively expensive in compute units and impossible within a single transaction.

The Merkle approach moves computation off-chain:

1. The backend enumerates all holders and their share balances at a snapshot.
2. It computes each wallet's USDC entitlement (proportional to shares held).
3. It builds a Merkle tree and publishes the root on-chain.
4. Each holder independently submits their leaf data + proof to claim their USDC.

The on-chain program only verifies the proof and updates a `ClaimStatus` account — O(log n) per claim, with no iteration over other holders.

### Security Model

- The Merkle root is binding once published — the admin cannot change an individual entitlement without publishing a new root (creating a new distributor).
- Double-claiming is prevented by the `ClaimStatus` PDA — if a wallet has already claimed, the account exists and the instruction reverts.
- Proof verification recomputes the Merkle branch using `keccak256` — cannot be forged without knowledge of other leaves.

---

## Leaf Format

```
leaf = keccak256( wallet_pubkey[32 bytes] || amount[8 bytes, little-endian] )
```

The binary format (not hex) is hashed directly. The backend's `merkleService` must use the same layout when constructing the tree.

Internal nodes: `keccak256( left_child || right_child )` where children are sorted lexicographically (standard OpenZeppelin-compatible Merkle tree).

---

## State Accounts

### DividendConfig

Singleton PDA. Seeds: `["config"]`.

```
Field   Type    Description
────────────────────────────────────
admin   Pubkey  Platform admin
```

### DividendDistributor

One per creator, per quarter. Seeds: `["distributor", creator_mint, round, year]`.

```
Field                  Type      Description
──────────────────────────────────────────────────────────────────────────
admin                  Pubkey    Must match DividendConfig.admin for state mutations
creator_mint           Pubkey    Creator's Token-2022 mint (identifies which creator)
merkle_root            [u8;32]   Keccak256 Merkle root of the eligibility tree
max_total_claim        u64       Total USDC to distribute (sum of all leaf amounts, micro-USDC)
amount_claimed         u64       Running total of USDC claimed so far
round                  u8        Quarter number: 1–4
year                   u16       Calendar year (e.g., 2025)
period_start           i64       Unix timestamp of the quarter start
period_end             i64       Unix timestamp of the quarter end
verified_revenue_usdc  u64       Verified revenue for this period (informational)
payout_pct             u8        Percentage of verified revenue being distributed
funded                 bool      True once fund_distributor has transferred USDC
expiry_ts              i64       After this timestamp, admin can reclaim unclaimed USDC
bump                   u8        PDA bump
```

### ClaimStatus

One per (distributor, claimant) pair. Seeds: `["claim_status", distributor, claimant]`.

```
Field        Type    Description
──────────────────────────────────────────────────────
claimant     Pubkey  Wallet that made the claim
amount       u64     USDC claimed (micro-USDC)
claimed_at   i64     Unix timestamp of claim
```

The existence of this PDA prevents double-claiming — if a wallet attempts to claim twice, `init` will fail because the account already exists.

---

## Instructions

### `initialize_config()`

Admin-only. Creates `DividendConfig`. Called once at deployment.

---

### `new_distributor(merkle_root, max_total_claim, round, year, period_start, period_end, verified_revenue_usdc, payout_pct, expiry_ts)`

Admin-only. Creates a `DividendDistributor` for one creator, one quarter.

Constraints:

- `round` must be 1–4.
- `period_end > period_start`.
- `max_total_claim > 0`.
- `payout_pct <= 100`.
- `expiry_ts > period_end`.

The USDC vault PDA is also initialized here (empty until `fund_distributor` runs).

---

### `fund_distributor(amount: u64)`

Admin-only. Transfers USDC from the admin's USDC ATA into the distributor vault PDA.

`amount` must equal `max_total_claim`. After this call, `funded = true` and the vesting program is notified so it can release the next creator tranche.

The program verifies that the USDC mint matches the expected devnet/mainnet mint constant to prevent substitution of a fake token.

---

### `claim(amount: u64, proof: Vec<[u8;32]>)`

Permissionless — any wallet that has a valid proof can claim.

**Verification steps:**

1. Reconstruct leaf: `leaf = keccak256(claimant || amount_le8)`.
2. Walk the proof array, combining with `keccak256(left || right)` (lexicographic sort at each level).
3. Compare final hash against `distributor.merkle_root`.
4. Revert if mismatch.

**State updates:**

1. Create `ClaimStatus` account (init fails = double claim).
2. Transfer `amount` USDC from distributor vault to claimant's USDC ATA.
3. Increment `distributor.amount_claimed += amount`.

Constraint: `amount_claimed + amount <= max_total_claim` (prevents over-payment even if Merkle root was miscalculated).

---

### `reclaim_expired()`

Admin-only. Available only after `expiry_ts` has passed.

Transfers all remaining USDC from distributor vault back to admin's USDC ATA. Closes the vault PDA.

Used to recover funds from wallets that never claimed (lost keys, inactive holders).

---

## Backend Integration — merkleService

The backend `services/merkleService.ts` handles the full off-chain pipeline:

```
1. Read holding snapshot from database (Holding records for the period)
2. For each holder:
   - amount_usdc = (shares_held / total_supply) × total_payout_pool
   - Round down to whole micro-USDC
3. Build Merkle tree:
   - Leaf i = keccak256(wallet[32] || amount_le[8])
   - Internal nodes: keccak256(sort(left, right))
4. Store { merkle_root, leaves } in database (for proof generation on demand)
5. Admin calls new_distributor with merkle_root and max_total_claim
6. Admin calls fund_distributor
7. Frontend calls backend GET /dividends/:round/proof?wallet=<pubkey>
   - Backend returns { amount, proof: string[] } for the wallet
8. User calls claim(amount, proof) on-chain
```

---

## USDC Flow

```
Admin USDC ATA
     │
     │  fund_distributor
     ▼
Distributor Vault PDA (per distributor)
     │
     │  claim (one per eligible wallet)
     ▼
Holder USDC ATA

     │  (after expiry_ts, unclaimed balance)
     ▼
Admin USDC ATA  ← reclaim_expired
```

---

## Quarterly Schedule

Each year has four rounds (round 1–4). The backend `snapshotJob` runs quarterly to:

1. Aggregate each holder's average share balance over the quarter.
2. Verify creator revenue via YouTube/X/TikTok API integrations.
3. Compute each wallet's USDC entitlement.
4. Trigger the Merkle tree build and distributor creation.

The `verified_revenue_usdc` and `payout_pct` fields on `DividendDistributor` provide an auditable record of how the distribution amount was derived.

---

## Interaction with Vesting

After `fund_distributor` is called for a given round, the backend calls `vesting::release_dividend_tranche` for the creator. This releases 5% of the creator's retained shares — the dividend funding event acts as proof that revenue has been verified and distributed, triggering the vesting unlock.

See [vesting.md](vesting.md) for details.
