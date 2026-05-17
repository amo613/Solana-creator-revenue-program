# Creator Economy — Web3 Equity Platform

**A stock market for content creators.** Creators list themselves like public companies; investors buy SPL-token "shares" and earn quarterly USDC dividends from verified creator revenue.

Live on **Solana Devnet** with real users and real on-chain transactions.

---

## What it does

- **Creators** sign up, connect their socials (YouTube, X/Twitter, TikTok …), get their revenue verified, decide what percentage of their Social Earnings they want to offer, and launch an IPO. After the fixed-price sale ends, trading moves to the platform's own AMM and they fund quarterly USDC dividends for holders.
- **Investors** buy shares in the IPO or trade them afterwards on the built-in AMM, and claim USDC dividends every quarter via Merkle-proof claims.
- **LP providers** earn a share of every trade through an NFT-based liquidity position system.

Every creator has exactly **1,000,000,000 shares** (SPL Token-2022, 0 decimals). A configurable portion goes to the IPO + AMM, the rest is vested to the creator over time.

---

## Tech stack

| Layer | Tech |
|---|---|
| Blockchain | Solana Devnet (→ Mainnet planned) |
| Programs | Anchor 0.30.1 (Rust) |
| Token standard | SPL Token-2022 |
| AMM | Own constant-product AMM (`creator-market-v2`) |
| Backend | Node.js, TypeScript, Fastify, Prisma, PostgreSQL (NeonDB), Redis, BullMQ |
| Indexer | Helius webhooks |
| Auth | Wallet signature (Solana) + OAuth (YouTube, X) |
| Security | Arcjet (WAF, bot detection, rate limiting), CSRF, Helmet, JWT |
| Frontend | Next.js 14 (App Router), TailwindCSS, `@solana/wallet-adapter`, TradingView Lightweight Charts |
| IPFS | Pinata (Merkle tree data) |
| Deployment | Railway (backend + frontend), NeonDB, Helius |

---

## On-chain programs (Devnet)

| Program | Purpose | ID |
|---|---|---|
| `token-factory` | Creates SPL Token-2022 mints for each creator | `GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6` |
| `creator-market-v2` | IPO + own CPMM AMM + LP NFTs | `5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED` |
| `vesting` | Locks the creator's share allocation | `97ApgradvGz4agEnAJoBswGt5L95wrboEnsoTZYcLnt` |
| `dividend-distributor` | Merkle-tree based USDC dividend claims | `8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU` |

---

## Repository structure

```
├── backend/      # Fastify API, Prisma, BullMQ jobs, Solana service layer
├── frontend/     # Next.js 14 app (creators, IPO, trading, dividends, LP)
├── programs/     # Anchor (Solana) programs
└── tests/        # Anchor / integration tests
```

---

## Getting started

**Backend**

```bash
cd backend
cp .env.example .env   # DB URL, Redis, Solana RPC, JWT secret, ...
npm install
npx prisma migrate dev
npm run dev
```

**Frontend**

```bash
cd frontend
cp .env.local.example .env.local   # RPC, API URL, program IDs
npm install
npm run dev
```

Required env vars: PostgreSQL URL, Redis URL, Solana RPC (Helius recommended), JWT/cookie secrets. `ARCJET_KEY` is recommended for production.

---

## How an IPO works

1. Creator signs up, connects their socials, gets revenue verified by admin.
2. Creator picks the % of shares to offer and a fixed IPO price.
3. `token-factory` mints exactly 1B shares of an SPL Token-2022.
4. The IPO portion goes into the pool vault, the creator's share is locked in the `vesting` program, a small reserve sits in the token-factory config PDA.
5. The IPO runs until either all offered shares sell out or the time limit hits.
6. Backend ends the presale and atomically activates the AMM:
   - 95% of presale SOL → creator wallet
   - 2.5% → platform treasury
   - 2.5% stays inside the pool as the initial AMM SOL seed
   - Reserve tokens get moved into the pool vault
   - AMM flips to live and free trading starts

After that the price is fully determined by the constant-product curve and on-chain trading fees.

---

## Fee structure

All fees are enforced **on-chain** by the `creator-market-v2` program.

### Presale (fixed-price IPO)
| Recipient | Share of presale proceeds |
|---|---|
| Creator wallet | 95% |
| Platform treasury | 2.5% |
| AMM seed (stays in pool) | 2.5% |

### Secondary market (own CPMM AMM)
The total swap fee is split as follows:

| Recipient | Share |
|---|---|
| Platform treasury | 35% |
| Creator wallet | 30% |
| LP fee pool (NFT holders) | 35% |

Creator fees are routed to the creator's wallet automatically on every swap. LP fees accumulate in a Synthetix-style fee accumulator that NFT-based LP positions claim against.

---

## Dividends

- Quarterly distributions in **USDC**.
- Eligibility is computed off-chain, then a Merkle root is published on-chain via `dividend-distributor`.
- Holders claim with a Merkle proof — no admin can block a valid claim.
- Devnet USDC mint: `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`

---

## Security

The API runs behind **Arcjet** (shield, bot detection, token-bucket rate limiting) globally, with two intentional exclusions:

- `/health` — so load balancers and uptime checks aren't rate-limited.
- `/api/webhooks/*` — so Helius and other webhook providers can deliver freely.

Rules live in [backend/src/middleware/arcjet.ts](backend/src/middleware/arcjet.ts). Without an `ARCJET_KEY` set, the middleware is a no-op so local development still works.

---

## Roadmap

- **Mainnet launch** — current focus.
- **Multi-chain / multi-quote currency** — additional chains or quote tokens beyond SOL/USDC.
- **Creator analytics dashboard** — deeper holder metrics and revenue attribution.
- **Governance** — share-weighted voting on creator and platform parameters.
- **Mobile + embeddable widgets** — native apps and embeddable price charts for creator pages.
- **Compliance / KYC tiers** — opt-in for regulated jurisdictions.
