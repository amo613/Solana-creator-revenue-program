# token-factory — Share Minting & Creator Profiles

**Program ID:** `GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6`

The token factory is the entry point for all creator onboarding. It mints a fixed-supply SPL Token-2022 token representing the creator's brand shares, enforces the canonical supply split across three buckets, and maintains a `CreatorProfile` state machine that controls which operations are permitted at each stage of the creator lifecycle.

> For full system prerequisites and monorepo setup, see [docs/setup.md](../setup.md).

---

## Configuration & Build

### Build

```bash
# Build only token-factory
anchor build -p token_factory

# Build full workspace (recommended — creator-market-v2 depends on token-factory via CPI)
anchor build
```

Artefacts:

| Path                             | Description           |
| -------------------------------- | --------------------- |
| `target/deploy/token_factory.so` | Deployable BPF binary |
| `target/idl/token_factory.json`  | ABI used by backend   |
| `target/types/token_factory.ts`  | TypeScript types      |

### Sync IDL to Backend

```bash
cp target/idl/token_factory.json backend/src/idl/token_factory.json
```

### Deploy

```bash
# Devnet
anchor deploy --provider.cluster devnet --program-name token_factory

# Verify
solana program show GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6 --url devnet
```

### Post-Deploy Initialization

After a fresh deployment (not an upgrade), initialize `TokenFactoryConfig`:

```bash
npx ts-node scripts/initialize-token-factory.ts
```

This calls `token_factory::initialize_config` with the admin keypair, creating the singleton config PDA. This step is required before any creator can be onboarded.

### Backend Environment Variables

| Variable                   | Value                                                 |
| -------------------------- | ----------------------------------------------------- |
| `TOKEN_FACTORY_PROGRAM_ID` | `GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6`        |
| `PLATFORM_ADMIN_KEYPAIR`   | Admin keypair — must match `TokenFactoryConfig.admin` |
| `SOLANA_RPC_URL`           | Cluster RPC endpoint                                  |

### Upgrade Notes

`CreatorProfile` accounts are written once at mint time and never structurally modified (only `status` and `ipo_price_lamports` fields change via instructions). Adding new fields at the end of `CreatorProfile` is safe for existing profiles.

### Running Tests

```bash
npx ts-mocha -p ./tsconfig.json -t 1000000 tests/token-factory.ts
```

---

## Responsibilities

- Create and configure a 1,000,000,000-share Token-2022 mint for each creator.
- Split shares at mint time into three non-overlapping buckets: offered (presale/AMM), retained (vesting), and Raydium reserve.
- Track creator status through five lifecycle stages.
- Store social media verification data and verified revenue figures.
- Gate downstream operations (`creator-market-v2::initialize_creator`) behind correct status.

---

## State Accounts

### TokenFactoryConfig

Singleton PDA. Seeds: `["config"]`.

```
Field   Type    Description
────────────────────────────────────
admin   Pubkey  Platform admin — only signer for admin instructions
```

### CreatorProfile

One per creator mint. Seeds: `["creator_profile", mint]`.

```
Field                  Type            Description
────────────────────────────────────────────────────────────────────────────
creator_wallet         Pubkey          Creator's wallet address
mint                   Pubkey          Token-2022 mint address
total_supply           u64             Always 1,000,000,000
offered_shares         u64             Shares allocated to presale + AMM pool
retained_shares        u64             Shares locked in vesting vault
raydium_reserve_shares u64             5% held for potential Raydium migration
status                 CreatorStatus   Current lifecycle stage (enum — see below)
ipo_price_lamports     u64             Presale price per share (set by set_ipo_price)
vesting_enabled        bool            Whether retained shares are locked in vesting program
bump                   u8              PDA bump
```

#### CreatorStatus Enum

```
PendingVerification   → Initial state on profile creation
VerifiedReadyForIpo   → Admin verified social accounts; pool can be initialized
IpoActive             → IPO presale window is open
Listed                → AMM is live; token is freely tradable
Suspended             → Admin-suspended; all trading halted
```

Status transitions are admin-controlled via `update_creator_status`. The `creator-market-v2::initialize_creator` instruction enforces that `status == IpoActive` before creating a pool.

---

## Instructions

### `initialize_config()`

Admin-only. Called once at deployment. Creates `TokenFactoryConfig` with the caller as admin.

---

### `create_creator_token(offered, retained, raydium_reserve)`

Admin-only. Creates the Token-2022 mint and `CreatorProfile`.

**Invariants enforced:**

```
offered + retained + raydium_reserve == total_supply (1,000,000,000)
raydium_reserve_shares == total_supply × 5 / 100  (5%)
offered > 0
```

**Steps:**

1. Create the Token-2022 mint with `TOKEN_DECIMAL = 0` (shares are whole numbers).
2. Initialize `CreatorProfile` with status `PendingVerification`.
3. Mint `total_supply` shares to a temporary admin-controlled ATA.
4. Transfer `retained_shares` to the creator's vesting vault ATA.
5. Transfer `raydium_reserve_shares` to a platform-controlled reserve ATA.
6. The remaining `offered_shares` stay in the admin ATA until `mint_offered_shares` is called.

Token-2022 is used throughout for compatibility with future extensions (transfer hooks, permanent delegate, interest-bearing, etc.).

---

### `set_ipo_price(price_lamports: u64)`

Admin-only. Sets `ipo_price_lamports` on the `CreatorProfile`. Must be called before `initialize_creator` in `creator-market-v2`.

This value is read by `creator-market-v2::initialize_creator` to initialize `pool_state.presale_price_lamports` and is used again by `activate_amm` to set the initial virtual SOL reserve for price continuity.

---

### `mint_offered_shares()`

Admin-only. Transfers offered shares from the admin staging ATA to the `creator-market-v2` pool vault ATA.

This must be called before the presale window opens — if the pool vault has no tokens, `buy_presale` will fail.

---

### `finalize_token()`

Admin-only. Advances `status` from `VerifiedReadyForIpo` → `IpoActive`.

After this call, `creator-market-v2::initialize_creator` can proceed.

---

### `update_creator_status(new_status: CreatorStatus)`

Admin-only. Arbitrary status transition. Used for:

- Advancing `PendingVerification → VerifiedReadyForIpo` after manual social verification.
- Suspending a creator (`status → Suspended`).
- Marking a creator as `Listed` once the AMM is live.

---

### `release_reserve_vault(destination_ata: Pubkey)`

Admin-only. Transfers `raydium_reserve_shares` from the platform reserve ATA to a specified destination ATA.

Used when a creator's token is migrated to Raydium for additional liquidity. The 5% reserve provides an initial Raydium LP position.

---

## Share Allocation Model

```
1,000,000,000 total shares
├── offered_shares         (variable — configured per creator)
│     └── Transferred to creator-market-v2 pool vault for presale + AMM
├── retained_shares        (variable)
│     └── Locked in vesting program vault; released 5% per dividend round
└── raydium_reserve_shares (5% of total = 50,000,000)
      └── Held in platform reserve ATA; transferred to Raydium at migration
```

The split is enforced at mint time and cannot be changed after `create_creator_token` runs.

---

## Token-2022 Standard

All creator tokens use SPL Token-2022 (`spl_token_2022::ID`). The LP NFTs minted by `creator-market-v2::deposit_liquidity` also use Token-2022.

Key implications:

- All Associated Token Account derivations must use `Token-2022` program ID, not the legacy `Token` program ID.
- The backend and frontend use `getAssociatedTokenAddressSync` with the explicit `TOKEN_2022_PROGRAM_ID` flag.
- Helius webhooks and the RPC indexer filter on the Token-2022 program for transaction indexing.

---

## Integration with creator-market-v2

When `creator-market-v2::initialize_creator` runs, it validates the linked `CreatorProfile` status. The pool's `presale_price_lamports` and `presale_total_shares` are sourced from the `CreatorProfile` at initialization time:

```
pool_state.presale_price_lamports = creator_profile.ipo_price_lamports
pool_state.presale_total_shares   = creator_profile.offered_shares
pool_state.creator_wallet         = creator_profile.creator_wallet
```

These values are immutable once the pool is created.
