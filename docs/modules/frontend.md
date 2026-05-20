# frontend — Web Application

The frontend is a Next.js 14 application using the App Router. It provides the complete investor and creator-facing UI: browsing creators, executing trades, providing liquidity, claiming dividends, and managing portfolios. All Solana transactions are constructed client-side and signed by the user's wallet before submission.

> For the complete step-by-step installation guide, see [docs/setup.md](../setup.md).

---

## Configuration & Installation

### Prerequisites

- Node.js 20.x LTS
- A Solana wallet browser extension (Phantom or Backpack) for testing
- Backend running locally or a deployed backend URL

### Local Setup

```bash
cd frontend

# 1. Install dependencies
npm install

# 2. Copy and fill the environment file
cp .env.local.example .env.local

# 3. Start the dev server
npm run dev
# App available at http://localhost:3000
```

### NPM Scripts

| Script          | Description                                           |
| --------------- | ----------------------------------------------------- |
| `npm run dev`   | Start Next.js dev server on port 3000 with hot-reload |
| `npm run build` | Build the production bundle (runs type checks)        |
| `npm start`     | Serve the production bundle                           |
| `npm run lint`  | Run ESLint via `next lint`                            |

### Environment Variables

All frontend env vars use the `NEXT_PUBLIC_` prefix. They are baked into the JavaScript bundle at **build time** — changing them requires a rebuild. Never put secrets in these variables.

| Variable                                | Required | Local Default                   | Description                                                                                                                        |
| --------------------------------------- | -------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_API_URL`                   | Yes      | `http://localhost:3001`         | Backend API base URL. All `lib/api.ts` calls prepend this                                                                          |
| `NEXT_PUBLIC_SOLANA_RPC`                | Yes      | `https://api.devnet.solana.com` | Solana RPC endpoint used for client-side transactions and account reads                                                            |
| `NEXT_PUBLIC_SOLANA_CLUSTER`            | Yes      | `devnet`                        | Cluster identifier used to build Solscan/block explorer links. One of `devnet` or `mainnet-beta`                                   |
| `NEXT_PUBLIC_CREATOR_MARKET_PROGRAM_ID` | Yes      | `5vrwM6...`                     | `creator-market-v2` program ID. Must match the deployed program                                                                    |
| `NEXT_PUBLIC_USDC_MINT`                 | Yes      | `4zMMC9...`                     | USDC mint address. Devnet: `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`. Mainnet: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |
| `NEXT_PUBLIC_PLATFORM_TREASURY_WALLET`  | Yes      | —                               | Platform treasury pubkey — passed as `feeRecipient` in buy/sell transactions. Must match `GlobalConfig.platform_treasury`          |
| `NEXT_PUBLIC_ADMIN_WALLET`              | Yes      | —                               | Admin wallet pubkey — if the connected wallet matches this value, the admin nav link is shown                                      |

### Production Environment Variables

Production values differ for the cluster and API endpoint:

```env
NEXT_PUBLIC_API_URL="https://your-backend.railway.app"
NEXT_PUBLIC_SOLANA_RPC="https://mainnet.helius-rpc.com/?api-key=<key>"
NEXT_PUBLIC_SOLANA_CLUSTER="mainnet-beta"
NEXT_PUBLIC_USDC_MINT="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
```

Use a Helius RPC URL in production (`https://mainnet.helius-rpc.com/?api-key=<key>` or `https://devnet.helius-rpc.com/?api-key=<key>`) — the public RPC endpoints are heavily rate-limited and unsuitable for production traffic.

### Production Deployment (Railway)

```bash
# Install Railway CLI
npm install -g @railway/cli

# Login and link project
railway login
cd frontend && railway link

# Deploy
railway up
```

Railway auto-detects Next.js and runs `npm run build` then `npm start`.

Set all `NEXT_PUBLIC_*` variables in the Railway dashboard under **Variables** before the first deploy — they are baked in at build time.

### Content Security Policy

`next.config.js` sets the following CSP headers on all routes:

```
default-src 'self'
script-src  'self' 'unsafe-eval' 'unsafe-inline'
style-src   'self' 'unsafe-inline' https://fonts.googleapis.com
font-src    'self' https://fonts.googleapis.com https://fonts.gstatic.com
img-src     'self' data: https:
connect-src 'self' wss: https:        (production)
connect-src 'self' ws: wss: http: https:  (development)
frame-ancestors 'none'
```

`unsafe-eval` and `unsafe-inline` in `script-src` are required for Solana wallet adapters which use WebAssembly and inline scripts. If you add new third-party scripts, extend `script-src` explicitly rather than widening the entire policy.

### Image Domains

The `next.config.js` allows `next/image` optimization for these remote domains:

```js
remotePatterns: [
  { hostname: "pub-5780221d520142f584d4a574ae944e2d.r2.dev" },
  { hostname: "*.r2.dev" },
];
```

If the Cloudflare R2 bucket URL changes, update both the bucket hostname and the `R2_PUBLIC_URL` backend env var and add the new pattern here.

### Webpack Polyfills

`next.config.js` disables Node.js built-in module shims for the browser bundle:

```js
config.resolve.fallback = { fs: false, net: false, tls: false, crypto: false };
```

This is required because `@solana/web3.js` imports Node-specific modules at the package level. Setting them to `false` tells Webpack to omit them — the SDK only uses these code paths in Node environments, not in the browser.

### Wallet Setup for Local Testing

1. Install [Phantom](https://phantom.app) or [Backpack](https://backpack.app)
2. Switch wallet to **Devnet** (Settings → Developer Settings → Change Network)
3. Fund the wallet: `solana airdrop 2 <pubkey> --url devnet`
4. Navigate to `http://localhost:3000` and connect

---

## Technology Stack

| Component      | Library                          | Version |
| -------------- | -------------------------------- | ------- |
| Framework      | Next.js (App Router)             | 14      |
| UI library     | React                            | 18      |
| Styling        | TailwindCSS                      | 3.4     |
| Price charts   | Lightweight Charts (TradingView) | 4.2     |
| Wallet adapter | `@solana/wallet-adapter-react`   | —       |
| Solana SDK     | `@solana/web3.js` + Anchor       | —       |
| Token standard | `@solana/spl-token` (Token-2022) | —       |

---

## Project Structure

```
frontend/
├── app/
│   ├── (app)/                   Authenticated application routes
│   │   ├── admin/               Admin dashboard (creator onboarding, status)
│   │   ├── creators/            Creator discovery list
│   │   ├── creator/[handle]/    Individual creator page (chart, trading, LP, dividends)
│   │   ├── portfolio/           User's holdings + unrealised P&L
│   │   ├── trading/             Trade execution interface
│   │   ├── ipo/                 Active presale browser
│   │   ├── dividends/           Dividend claim interface
│   │   ├── leaderboard/         Creator rankings
│   │   ├── whale-watch/         Top holder tracking
│   │   └── bundles/             Curated bundle browser and buy flow
│   ├── (marketing)/             Public marketing pages
│   │   ├── page.tsx             Landing page
│   │   └── pitch/               Pitch deck web view
│   ├── one-pager/               One-page product summary
│   └── layout.tsx               Root layout (wallet adapter, providers)
├── components/
│   ├── TradingPanel.tsx         Buy/sell form + transaction execution
│   ├── PriceChart.tsx           TradingView chart with real-time updates
│   ├── LiquidityPoolPanel.tsx   LP deposit / withdraw / claim fees
│   ├── HoldersList.tsx          Top shareholders table
│   ├── DividendCalendar.tsx     Quarterly dividend schedule view
│   ├── ActivityTicker.tsx       Live trade feed (WebSocket)
│   ├── Navbar.tsx               Top navigation bar
│   ├── Sidebar.tsx              Desktop sidebar navigation
│   ├── BottomNav.tsx            Mobile bottom navigation
│   ├── Badges/                  Achievement badge display
│   └── creators/                Creator card components (grid + list variants)
├── lib/
│   ├── solana/
│   │   ├── ammSwap.ts           Build buy/sell transactions for creator-market-v2
│   │   ├── buyPresale.ts        Build presale purchase transaction
│   │   ├── bundleBuy.ts         Multi-creator bundle buy (batched)
│   │   ├── lpOperations.ts      deposit_liquidity / claim_lp_fees / withdraw_liquidity
│   │   ├── jupiterSwap.ts       Jupiter aggregator (SOL ↔ USDC for dividend claims)
│   │   ├── raydiumSwap.ts       Raydium LP swaps (legacy V1)
│   │   ├── constants.ts         Program IDs, token mints, cluster endpoint
│   │   └── confirmTx.ts         Transaction confirmation with polling + retry
│   ├── api.ts                   Backend API client (typed fetch wrapper)
│   ├── format.ts                Number formatting, address truncation
│   ├── hooks.ts                 React hooks (useCreator, usePrice, useHolding, etc.)
│   └── explorer.ts              Solscan / explorer.solana.com URL helpers
├── context/
│   └── CreatorContext.tsx       Global state: active creator, prices, holdings
├── public/                      Static assets (images, whitepaper PDF)
└── next.config.js               Image domains (Cloudflare R2), CSP headers
```

---

## Routing Architecture

Next.js App Router is used throughout. The `(app)` route group applies the authenticated layout (wallet connection required). The `(marketing)` group is publicly accessible.

### Creator Page — `app/(app)/creator/[handle]/`

The most complex page. Uses parallel route segments or tabs for:

- **Overview**: Creator bio, social stats, verified revenue, current price.
- **Chart**: `PriceChart` with TradingView Lightweight Charts. Fetches `GET /api/creators/:handle/price-history`.
- **Trade**: `TradingPanel` — buy/sell with slippage controls.
- **Liquidity**: `LiquidityPoolPanel` — LP deposit, active positions, fee claims.
- **Dividends**: `DividendCalendar` — quarterly history, claim buttons.
- **Holders**: `HoldersList` — top 50 holders (chunked RPC fetch).

---

## Solana Interaction Layer

### lib/solana/ammSwap.ts

Builds unsigned `buy` and `sell` transactions for `creator-market-v2`.

```typescript
buildBuyTransaction(params: {
  connection: Connection,
  wallet: PublicKey,
  mint: PublicKey,
  solAmount: bigint,        // lamports
  minTokensOut: bigint,
  maxSolCost: bigint,
  globalConfig: PublicKey,
  feeRecipient: PublicKey,
  creatorWallet: PublicKey,
}) → Promise<Transaction>
```

Account derivation:

- `poolState` — `PDA(["pool_state_v2", mint])`
- `lpVaultState` — `PDA(["lp_vault_v2", poolState])`
- `poolVault` — `getAssociatedTokenAddressSync(poolState, mint, TOKEN_2022_PROGRAM_ID)`
- `userTokenAccount` — `getAssociatedTokenAddressSync(wallet, mint, TOKEN_2022_PROGRAM_ID)`

Creates the user's ATA as part of the transaction if it doesn't exist (prepends `createAssociatedTokenAccountInstruction`).

### lib/solana/lpOperations.ts

Three transaction builders mirroring the on-chain instructions:

**depositLiquidity**: Transfers SOL from wallet to pool, initializes NFT mint and ATA, creates `LpNftPosition`.

**claimLpFees**: Verifies NFT ownership, builds `claim_lp_fees` instruction, transfers accumulated SOL fees.

**withdrawLiquidity**: Verifies 7-day lock expired, builds `withdraw_liquidity` instruction (auto-claims + returns principal + burns NFT).

### lib/solana/buyPresale.ts

Builds `buy_presale` transaction. Handles the Token-2022 ATA creation for the user if needed.

### lib/solana/bundleBuy.ts

Builds a single transaction containing multiple `buy_presale` or `buy` instructions across different creator mints. Used by the bundles feature to let users invest in a curated set of creators in one click.

Batching is limited by Solana's per-transaction account limit (~35 unique accounts). The frontend splits large bundles into multiple transactions if needed.

### lib/solana/confirmTx.ts

Wraps `connection.confirmTransaction` with retry logic:

- Polls for confirmation every 2 seconds.
- Retries up to 60 times (120 seconds total).
- Handles `TransactionExpiredBlockheightExceededError` by re-submitting with a fresh blockhash.

This was introduced after devnet RPC slowness caused transactions to appear stuck while they were actually pending.

### lib/solana/constants.ts

```typescript
export const CREATOR_MARKET_V2_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_CREATOR_MARKET_V2_PROGRAM_ID!
);
export const TOKEN_FACTORY_PROGRAM_ID = ...;
export const DIVIDEND_DISTRIBUTOR_PROGRAM_ID = ...;
export const VESTING_PROGRAM_ID = ...;
export const USDC_MINT = new PublicKey(process.env.NEXT_PUBLIC_USDC_MINT!);
export const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
```

---

## Key Components

### TradingPanel.tsx

The primary trading interface. Manages:

- Buy/sell toggle.
- SOL amount input → estimated token output (calls `GET /api/trading/price/:mint` for real-time price).
- Slippage tolerance setting (0.1%, 0.5%, 1%, custom).
- Transaction building via `ammSwap.ts`.
- Wallet signing via `useWallet()`.
- Confirmation polling via `confirmTx.ts`.
- Success/error feedback with Solscan link.

For presale phase (`!amm_live`), swaps to the `buyPresale.ts` path automatically based on `pool_state.amm_live` fetched from the backend.

### PriceChart.tsx

Uses Lightweight Charts for a TradingView-style candlestick and line chart.

- Fetches OHLCV data from `GET /api/creators/:handle/price-history`.
- Subscribes to live trade events via WebSocket for real-time candle updates.
- Supports 1H, 4H, 1D, 1W timeframes.

### LiquidityPoolPanel.tsx

Three-tab panel:

1. **Deposit**: SOL amount input, weight preview (computed from `calc_weight` mirrored in frontend JS), submit.
2. **Positions**: Lists user's LP NFT positions with: deposited SOL, fixed weight, pending fees (computed locally from `reward_per_weight_acc` and `reward_checkpoint`), lock expiry countdown, Claim / Withdraw buttons.
3. **Stats**: Total pool SOL, total LP count, cumulative fees distributed.

Pending fee calculation mirrors the on-chain formula:

```typescript
const pending = (fixedWeight * (currentAcc - checkpoint)) / LP_PRECISION;
```

where `LP_PRECISION = 1_000_000_000_000n`.

### ActivityTicker.tsx

Scrolling live feed of recent trades across all creators. Connects to a backend WebSocket endpoint (`/ws/activity`) that broadcasts `TradeEvent` data indexed by Helius webhooks.

### DividendCalendar.tsx

Renders a quarterly grid showing each round's:

- Period dates.
- Verified revenue.
- Payout amount.
- Claim status (Not Funded / Funded / Claimed / Expired).
- Claim button (triggers Merkle proof fetch from backend + on-chain `claim`).

---

## Context

### CreatorContext.tsx

Provides global state for the currently-viewed creator. Holds:

- `creatorProfile` — fetched from backend.
- `poolState` — deserialized `PoolState` from RPC.
- `lpVaultState` — deserialized `LpVaultState`.
- `userHolding` — user's Token-2022 balance for the current mint.
- `currentPrice` — latest spot price.
- `priceChange24h`.

Child components consume this context instead of making individual RPC calls, reducing latency and RPC usage.

---

## Environment Variables

```
NEXT_PUBLIC_SOLANA_RPC                          RPC endpoint URL
NEXT_PUBLIC_CREATOR_MARKET_V2_PROGRAM_ID        creator-market-v2 program pubkey
NEXT_PUBLIC_TOKEN_FACTORY_PROGRAM_ID            token-factory program pubkey
NEXT_PUBLIC_DIVIDEND_DISTRIBUTOR_PROGRAM_ID     dividend-distributor program pubkey
NEXT_PUBLIC_VESTING_PROGRAM_ID                  vesting program pubkey
NEXT_PUBLIC_USDC_MINT                           USDC mint address (devnet or mainnet)
NEXT_PUBLIC_API_URL                             Backend base URL
```

---

## next.config.js

Key settings:

- **Image remote patterns**: Cloudflare R2 bucket domains are allowlisted for `next/image` optimization (creator avatars, banner images).
- **Content Security Policy headers**: Restricts `connect-src` to the configured RPC endpoint and API domain; prevents Solana key material from leaking to third-party domains.
- **Strict mode**: React strict mode enabled for development.

---

## Wallet Integration

Solana Wallet Adapter is configured in the root `app/layout.tsx`. Supported wallets:

- Phantom
- Solflare
- Backpack
- Ledger (hardware)

All transaction signing is performed by the adapter — the frontend never holds private keys. Build and sign flow:

```
1. Component calls buildBuyTransaction(params) → Transaction
2. Component calls sendTransaction(tx, connection) via useWallet()
3. Wallet popup: user reviews + approves
4. Frontend calls confirmTx(signature, connection)
5. On confirmation: refresh portfolio + chart data
```

---

## Admin Dashboard

`app/(app)/admin/` is accessible only to the wallet configured as the platform admin. Features:

- Creator onboarding form (triggers `POST /api/admin/onboard-creator`).
- Creator status management (verification, suspension, activation).
- Dividend round creation and funding.
- Platform fee configuration (`update_params` via backend).
- Activity monitoring.
