# System Architecture

## Overview

This platform is a decentralized creator IPO and revenue-sharing protocol built on Solana. Content creators tokenize their brand by issuing 1 billion shares via a fixed-price presale (IPO), after which the shares trade on a per-creator constant-product AMM. Holders earn quarterly USDC dividends derived from verified creator revenue, while LP providers earn a share of every trade. Creator teams unlock retained tokens progressively as dividends are funded, aligning incentives across all parties.

The system spans four Solana programs, a Node.js backend, and a Next.js frontend.

---

## High-Level Component Map

```
┌──────────────────────────────────────────────────────────────────────┐
│  Frontend (Next.js 14 / React 18)                                    │
│  Trading UI · LP Panel · Dividend Calendar · Portfolio · Admin       │
└─────────────────────────────┬────────────────────────────────────────┘
                              │ REST + WebSocket
┌─────────────────────────────▼────────────────────────────────────────┐
│  Backend (Fastify / Node.js)                                         │
│  Auth · Creator API · Trading · Dividends · BullMQ Jobs              │
│  Services: Solana · Merkle · Snapshot · YouTube/X/TikTok             │
└──────┬───────────────────────────┬───────────────────────────────────┘
       │ Prisma / PostgreSQL        │ Anchor / Solana RPC
       │ (NeonDB)                   │
┌──────▼──────────┐    ┌───────────▼───────────────────────────────────┐
│  Database        │    │  Solana Devnet / Mainnet                      │
│  Creator         │    │                                               │
│  Metrics         │    │  ┌─────────────────┐  ┌──────────────────┐   │
│  Trade           │    │  │ token-factory   │  │ creator-market-v2│   │
│  DividendRound   │    │  │ (SPL Token-2022 │  │ (AMM + LP + IPO) │   │
│  Holding         │    │  │  mint creation) │  │                  │   │
│  Badge           │    │  └─────────────────┘  └──────────────────┘   │
│  Bundle          │    │                                               │
│  …               │    │  ┌─────────────────┐  ┌──────────────────┐   │
└──────────────────┘    │  │dividend-         │  │    vesting       │   │
                        │  │distributor       │  │ (creator share   │   │
                        │  │(Merkle USDC      │  │  lock/unlock)    │   │
                        │  │ claims)          │  │                  │   │
                        │  └─────────────────┘  └──────────────────┘   │
                        └───────────────────────────────────────────────┘
```

---

## On-Chain Programs

| Program                | Program ID                                     | Role                                                       |
| ---------------------- | ---------------------------------------------- | ---------------------------------------------------------- |
| `token-factory`        | `GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6` | Mint 1B SPL Token-2022 shares, manage creator profiles     |
| `creator-market-v2`    | `5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED` | IPO presale + constant-product AMM + LP NFT system         |
| `dividend-distributor` | `8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU` | Quarterly USDC dividends via Merkle-proof claims           |
| `vesting`              | `97ApgradvGz4agEnAJoBswGt5L95wrboEnsoTZYcLnt`  | Lock creator retained shares; unlock 5% per dividend round |

All programs use the Anchor framework and run on SPL Token-2022.

---

## Complete Creator Lifecycle

### Phase 0 — Registration & Verification

1. Creator applies; backend stores record in `Creator` table.
2. Admin connects YouTube/X/TikTok OAuth, backend calls platform APIs to verify subscriber counts and revenue figures.
3. Admin updates `CreatorProfile.status` to `VerifiedReadyForIpo`.

### Phase 1 — Token Creation

1. Admin calls `token-factory::create_creator_token`.
   - Mints exactly **1,000,000,000** Token-2022 shares.
   - Splits into: offered shares (presale), retained shares (creator vesting), Raydium reserve (5%).
2. Admin calls `token-factory::set_ipo_price` — sets presale price in lamports/share.
3. Admin calls `token-factory::mint_offered_shares` — moves offered shares to `creator-market-v2` pool vault ATA.
4. Admin calls `token-factory::finalize_token` — status → `IpoActive`.

### Phase 2 — IPO Presale

1. Admin calls `creator-market-v2::initialize_creator(presale_start_ts, presale_end_ts)`.
   - Creates `PoolState` (PDA: `["pool_state_v2", mint]`).
   - Creates `LpVaultState` (PDA: `["lp_vault_v2", pool_state]`).
2. Users call `buy_presale(tokens_to_buy)` during the open window.
   - Fixed price: `lamports = tokens × presale_price_lamports`.
   - SOL flows directly into the `PoolState` PDA (system account).
   - `pool_state.presale_shares_sold` and `presale_sol_raised` increment.
3. After `presale_end_ts`, anyone calls `end_presale` (permissionless).
   - SOL split: **95%** → creator wallet, **2.5%** → platform treasury, **2.5%** stays in pool.
   - `presale_complete` flag set to `true`.
4. Anyone calls `activate_amm` (permissionless).
   - Snapshots token vault balance → `real_token_reserves`.
   - Snapshots pool SOL balance → `real_sol_reserves`.
   - Sets `virtual_sol_reserves` = `presale_price × INITIAL_VIRTUAL_TOKEN_RESERVES` (price continuity).
   - Sets `amm_live = true`.

### Phase 3 — Secondary Market (AMM Trading)

- `buy(amount, max_sol_cost, min_tokens_out)`: constant-product swap, fee-on-input.
- `sell(amount, min_sol_output)`: constant-product swap, fee-on-output.
- Fee split per trade: **35% platform**, **30% creator**, **35% LP pool**.
- If no LPs are active, the LP 35% deepens the pool reserve instead of sitting unclaimed.

### Phase 4 — LP Provisioning

- Users call `deposit_liquidity(sol_amount)` (min 0.1 SOL).
  - Mints a Token-2022 NFT (supply = 1) representing the position.
  - Records `fixed_weight` (hyperbolic integral, immutable) in `LpNftPosition`.
  - 7-day lock applied.
- Users call `claim_lp_fees` at any time to harvest accumulated fees.
- After 7-day lock, users call `withdraw_liquidity` — returns SOL, auto-claims pending fees, burns NFT.

### Phase 5 — Dividend Distributions (Quarterly)

1. Backend snapshots all share holdings into `Holding` records.
2. `merkleService` builds a Merkle tree: leaves = `keccak256(wallet_32 || amount_8_le)`.
3. Admin calls `dividend-distributor::new_distributor(merkle_root, metadata)`.
4. Admin funds the distributor vault with USDC via `fund_distributor`.
5. Holders call `claim(amount, proof[])` — on-chain Merkle verification, USDC transferred.
6. Unclaimed USDC is reclaimed by admin after expiry via `reclaim_expired`.

### Phase 6 — Vesting Release

1. Creator's retained shares are locked at `vesting::initialize_vesting`.
2. After each funded dividend round, backend calls `vesting::release_dividend_tranche`.
   - Unlocks **5% of total locked shares** (500 BPS) per round (max 20 rounds = 100%).
   - Idempotent per round via `released_rounds` bitmap.
3. Unlocked shares transferred to creator's ATA.

---

## Data Flow Diagram

```
User Wallet
    │
    │  1. buy_presale / buy / sell
    ▼
creator-market-v2 (PoolState PDA)
    │ 95% SOL           │ 2.5% SOL         │ 35% trading fee
    ▼                   ▼                   ▼
Creator Wallet     Platform Treasury    LP Fee Pool (stays in PoolState)
                                            │
                                            ▼
                                       LpNftPosition holders
                                       (claim_lp_fees / withdraw_liquidity)

Backend (snapshot job)
    │
    ▼
Merkle Tree → DividendDistributor (USDC vault)
    │
    ▼
Holder calls claim(amount, proof) → USDC to holder
```

---

## Account PDA Seeds Reference

| Account               | Seeds                                                  | Program              |
| --------------------- | ------------------------------------------------------ | -------------------- |
| `GlobalConfig`        | `["global_v2"]`                                        | creator-market-v2    |
| `PoolState`           | `["pool_state_v2", mint]`                              | creator-market-v2    |
| `PoolVault` (ATA)     | ATA derivation: owner=PoolState PDA, mint=creator mint | SPL ATA              |
| `LpVaultState`        | `["lp_vault_v2", pool_state]`                          | creator-market-v2    |
| `LpNftPosition`       | `["lp_pos_v2", nft_mint]`                              | creator-market-v2    |
| `TokenFactoryConfig`  | `["config"]`                                           | token-factory        |
| `CreatorProfile`      | `["creator_profile", mint]`                            | token-factory        |
| `DividendConfig`      | `["config"]`                                           | dividend-distributor |
| `DividendDistributor` | `["distributor", creator_mint, round, year]`           | dividend-distributor |
| `ClaimStatus`         | `["claim_status", distributor, claimant]`              | dividend-distributor |
| `VestingAccount`      | `["vesting", creator_wallet, mint]`                    | vesting              |

---

## Fee Architecture Summary

### Presale (IPO)

```
Total SOL raised
  ├── 95.00% → creator wallet
  ├──  2.50% → platform treasury
  └──  2.50% → AMM seed SOL (stays in PoolState as initial real_sol_reserves)
```

### Secondary Trading (AMM)

```
Trading fee (configurable, max 10%)
  ├── 35% → platform treasury    (direct SOL transfer per trade)
  ├── 30% → creator wallet       (direct SOL transfer per trade)
  └── 35% → LP fee pool          (stays in PoolState; distributed via accumulator)
              │
              └── If no LPs: deepens pool reserves instead
```

---

## Technology Stack

| Layer                    | Technology                                  |
| ------------------------ | ------------------------------------------- |
| Blockchain               | Solana (Devnet / Mainnet-Beta)              |
| Smart Contract Framework | Anchor 0.30                                 |
| Token Standard           | SPL Token-2022                              |
| Backend Runtime          | Node.js 20 / Fastify 4.28                   |
| ORM                      | Prisma 5.17                                 |
| Database                 | PostgreSQL (NeonDB)                         |
| Job Queue                | BullMQ 5.12 + Redis (Ioredis 5.4)           |
| Frontend Framework       | Next.js 14 (App Router)                     |
| Frontend Styling         | TailwindCSS 3.4                             |
| Charts                   | Lightweight Charts 4.2 (TradingView)        |
| Blockchain Indexer       | Helius webhooks + RPC polling               |
| File Storage             | Cloudflare R2                               |
| Backend Deployment       | Railway                                     |
| Frontend Deployment      | Railway                                     |
| Security Middleware      | Arcjet (rate-limit, bot detection) + Helmet |

---

## Security Architecture

### On-Chain

- All PDAs validated via Anchor `seeds` and `bump` constraints — no spoofable account substitution.
- All arithmetic uses checked operations (`checked_add`, `checked_mul`, etc.) with explicit `MarketError` codes — no silent overflow/underflow.
- `presale_complete` and `amm_live` flags gate phase transitions; neither can be skipped.
- Fee recipients validated against `GlobalConfig` on every trade — no treasury substitution.
- LP positions gated by NFT ownership — caller must hold the Token-2022 NFT to claim/withdraw.
- Emergency pause via `GlobalConfig.paused` — blocks all user operations instantly.

### Backend

- Arcjet middleware on all routes: rate-limiting, bot detection (excludes `/health` and webhook paths).
- CSRF token validation on all state-changing endpoints.
- JWT + wallet-signature authentication.
- Helmet security headers (CSP, X-Frame-Options, HSTS).
- CORS restricted to known frontend origins.

### Dividend Merkle System

- Leaf format: `keccak256(wallet_32 || amount_8_le)` — prevents admin front-running.
- Claim status stored on-chain — double-claim impossible.
- Amounts are public in the Merkle tree; root is binding once published.

---

## Documentation Index

### Setup

- [Installation & Configuration Guide](setup.md) — prerequisites, local dev, devnet deploy, production (Railway)

### Module Deep-Dives

- [creator-market-v2 — AMM, IPO & LP](modules/creator-market-v2.md)
- [token-factory — Share Minting & Creator Profiles](modules/token-factory.md)
- [dividend-distributor — Quarterly USDC Payouts](modules/dividend-distributor.md)
- [vesting — Creator Share Lock & Release](modules/vesting.md)
- [backend — API, Jobs & Services](modules/backend.md)
- [frontend — Web Application](modules/frontend.md)

### Business & Strategy

- [Business Model & Market Analysis](business-model.md)
