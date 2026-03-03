# Creator Economy — Web3 Equity Platform

**A stock market for content creators.** Creators list themselves like companies; investors buy SPL-token “shares” and earn quarterly USDC dividends from verified creator revenue.

---

## What it does

- **Creators** register, connect socials (YouTube, Twitch, TikTok, etc.), prove income (admin-verified), set a share percentage, and launch an IPO. After the fixed-price sale, trading moves to Raydium; they fund quarterly USDC dividends for holders.
- **Investors** buy shares in the IPO or on the AMM, then claim dividends each quarter via Merkle-proof claims.

Each creator has exactly **1 billion shares** (SPL Token-2022); a configurable portion is sold in the IPO, the rest stays in the creator treasury.

---

## Tech stack

| Layer        | Tech |
|-------------|------|
| Blockchain  | Solana (Anchor programs: creator-market, token-factory, dividend-distributor) |
| Backend     | Node.js, TypeScript, Fastify, Prisma, PostgreSQL, Redis, BullMQ |
| Security    | Arcjet (WAF, bot detection, rate limiting), CSRF, Helmet, JWT + wallet auth |
| Frontend    | Next.js 14 (App Router), Tailwind, Solana wallet-adapter, Lightweight Charts |
| Indexing    | Helius webhooks for trade/event indexing |

---

## Repository structure

```
├── backend/          # Fastify API, Prisma, jobs, Arcjet middleware
├── frontend/          # Next.js app (creators, IPO, trading, dividends)
├── programs/          # Anchor (Solana) programs
├── CLAUDE.md          # Full spec and source-of-truth for development
└── README.md          # This file
```

---

## Getting started

**Backend**

```bash
cd backend
cp .env.example .env   # Fill in DB, RPC, Arcjet key, etc.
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

Environment variables are documented in `backend/.env.example` and your frontend env example. Required: database URL, Redis, Solana RPC (e.g. Helius), JWT/cookie secrets; optional but recommended: `ARCJET_KEY` for production security.

---

## Security

The API is protected by **Arcjet** (shield, bot detection, token-bucket rate limiting). It runs globally for all routes except:

- `/health` — no protection so load balancers and health checks work.
- `/api/webhooks/*` — webhooks (e.g. Helius) are excluded so they are not rate-limited or blocked.

Configuration lives in `backend/src/middleware/arcjet.ts` (one place to adjust rules and exclusions). Set `ARCJET_KEY` and optionally `ARCJET_ENV` in your environment; without a key, the middleware is a no-op so the app still runs.

---

## Fee structure

All fees are enforced **on-chain** by the `creator-market` Anchor program — no trusted intermediary.

### Presale (fixed-price IPO)
| Recipient | Share |
|---|---|
| Creator wallet | **97.5%** of presale proceeds |
| Platform treasury | **2.5%** of presale proceeds |

### Secondary market (AMM bonding curve)
The total trading fee is set in `GlobalConfig.fee_basis_points` (currently **1% = 100 BPS**). That 1% is split:

| Recipient | Share of the 1% fee |
|---|---|
| Platform treasury | **0.5%** (50% of fee) |
| Creator wallet | **0.5%** (50% of fee) — paid instantly on every trade |

Creator fees are transferred **immediately** on every buy and sell transaction — no claim step required. The cumulative amount is also tracked in `PoolState.creator_revenue_accumulated` for analytics.

> The fee split constants live in `programs/creator-market/src/constants.rs` (`TRADING_FEE_PLATFORM_SHARE_BPS`, `TRADING_FEE_CREATOR_SHARE_BPS`). The total fee cap is enforced at `MAX_FEE_BPS = 1000` (10%).

---

## Future potential

- **Multi-chain / multi-token** — support other chains or quote currencies alongside SOL/USDC.
- **Shorting / derivatives** — optional product layer for hedging or speculation.
- **Creator analytics dashboard** — deeper metrics, revenue attribution, holder demographics.
- **Governance** — share-weighted voting on creator or platform parameters.
- **Mobile / embedded widgets** — native apps or embeddable charts for creator pages.
- **Compliance and KYC** — optional tiers for regulated jurisdictions.

---

## Reference

For architecture, program specs, and implementation details see **CLAUDE.md**.
