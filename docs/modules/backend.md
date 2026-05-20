# backend — API, Jobs & Services

The backend is a Node.js server built on Fastify. It serves as the bridge between the frontend UI and the Solana programs, provides authenticated REST endpoints, runs background jobs for time-sensitive on-chain operations, integrates with social media APIs for creator verification, and indexes blockchain events into a relational database for fast querying.

---

## Technology Stack

| Component          | Library / Service          | Version |
| ------------------ | -------------------------- | ------- |
| HTTP framework     | Fastify                    | 4.28    |
| ORM                | Prisma                     | 5.17    |
| Database           | PostgreSQL (NeonDB)        | —       |
| Job queue          | BullMQ                     | 5.12    |
| Redis client       | Ioredis                    | 5.4     |
| Solana SDK         | `@solana/web3.js` + Anchor | —       |
| Blockchain indexer | Helius webhooks            | —       |
| Email              | MailerSend                 | —       |
| Security           | Arcjet + Helmet            | —       |

---

## Project Structure

```
backend/
├── src/
│   ├── server.ts              Application entry point; registers routes + plugins
│   ├── config/
│   │   ├── solana.ts          RPC connection, admin keypair, Anchor provider
│   │   ├── database.ts        Prisma client singleton
│   │   ├── redis.ts           Ioredis client
│   │   └── logger.ts          Pino logger configuration
│   ├── routes/
│   │   ├── creators.ts        Creator profiles + metrics
│   │   ├── trading.ts         Buy/sell instruction building + spot price
│   │   ├── dividends.ts       Dividend rounds + Merkle proofs
│   │   ├── auth.ts            OAuth + wallet signature auth
│   │   ├── admin.ts           Creator onboarding, status transitions
│   │   ├── webhooks.ts        Helius blockchain event receiver
│   │   ├── liquidity.ts       LP position queries
│   │   ├── leaderboard.ts     Creator rankings
│   │   ├── activity.ts        Transaction history feed
│   │   ├── bundles.ts         Curated creator bundles
│   │   ├── alerts.ts          Price alert CRUD
│   │   ├── badges.ts          User badge data
│   │   ├── comments.ts        Share-gated creator comments
│   │   ├── watchlist.ts       User watchlists
│   │   ├── preLaunch.ts       Pre-IPO waitlist
│   │   ├── valuation.ts       Creator valuation models
│   │   ├── milestones.ts      Creator milestones
│   │   └── platform.ts        Platform-wide metrics
│   ├── services/
│   │   ├── solanaService.ts         On-chain program calls (Anchor wrapper)
│   │   ├── heliusWebhookService.ts  Helius subscription management
│   │   ├── merkleService.ts         Merkle tree build + proof generation
│   │   ├── snapshotService.ts       Holdings + metrics snapshots
│   │   ├── youtubeAnalyticsService.ts  YouTube Data + Analytics APIs
│   │   ├── xApiService.ts           X (Twitter) API v2
│   │   ├── tiktokApiService.ts      TikTok Display API
│   │   ├── socialApiService.ts      Generic social API wrapper
│   │   ├── valuationService.ts      Creator valuation computation
│   │   ├── alertService.ts          Price alert processing
│   │   ├── activityFeed.ts          Trade event aggregation
│   │   ├── tradeSubscriptions.ts    WebSocket subscriptions for live trades
│   │   ├── mailerSendService.ts     Transactional emails
│   │   ├── rpcIndexerService.ts     RPC-based transaction indexer
│   │   └── raydiumMigration.ts      Raydium pool initialization (V1 legacy)
│   ├── jobs/
│   │   ├── ipoMonitorJob.ts         Watches presale end times; calls end_presale + activate_amm
│   │   ├── snapshotJob.ts           Quarterly holder snapshot + dividend trigger
│   │   ├── preLaunchJob.ts          Pre-launch campaign monitoring
│   │   ├── badgeJob.ts              Badge computation
│   │   ├── bundleRefreshJob.ts      Bundle composition refresh
│   │   ├── vestingRetryJob.ts       Retry failed vesting releases
│   │   ├── priceIndexerJob.ts       Price data updates
│   │   └── metricsJob.ts            Creator metrics computation
│   └── middleware/
│       ├── arcjet.ts                Rate-limiting + bot detection
│       ├── csrf.ts                  CSRF token validation
│       └── auth.ts                  JWT validation
└── prisma/
    └── schema.prisma                Database schema
```

---

## Database Schema

### Creator

Master record for each creator.

```
id                    Int       Primary key
wallet                String    Creator's Solana wallet (unique)
handle                String    URL-friendly username (unique)
name                  String    Display name
mint                  String?   Token-2022 mint address (set after token creation)
status                String    Maps to CreatorStatus enum
ipoPrice              BigInt?   Presale price in lamports
totalSupply           BigInt    Always 1,000,000,000
offeredShares         BigInt
retainedShares        BigInt
verifiedRevenue       BigInt?   Most recent verified revenue in micro-USDC
vestingEnabled        Boolean
socials               Json      { youtube, twitter, tiktok } OAuth tokens + metadata
avatarUrl             String?
bannerUrl             String?
bio                   String?
createdAt             DateTime
updatedAt             DateTime
```

### CreatorMetrics

Historical snapshots of social media metrics per creator.

```
id              Int
creatorId       Int       → Creator.id
platform        String    "youtube" | "twitter" | "tiktok"
subscribers     BigInt
views           BigInt
engagement      Float     Engagement rate (0–1)
revenue         BigInt?   Platform-reported revenue estimate
snapshotAt      DateTime
```

### Trade

On-chain trade events indexed from Helius webhooks.

```
id              Int
mint            String    Creator mint address
trader          String    Trader wallet
isBuy           Boolean
tokenAmount     BigInt
solAmount       BigInt
pricePerToken   BigInt    Scaled by 10^6 (matches get_spot_price)
signature       String    Transaction signature (unique)
blockTime       DateTime
```

### Holding

Holder balance snapshots (used for dividend Merkle tree construction).

```
id              Int
mint            String
wallet          String
balance         BigInt    Shares held at snapshot time
snapshotAt      DateTime
```

### DividendRound

Tracks each quarterly distribution for each creator.

```
id                    Int
creatorId             Int
mint                  String
round                 Int       1–4
year                  Int
merkleRoot            String?
maxTotalClaim         BigInt?   Micro-USDC
amountClaimed         BigInt
funded                Boolean
vestingReleased       Boolean
distributorAddress    String?   On-chain PDA address
periodStart           DateTime
periodEnd             DateTime
verifiedRevenue       BigInt?
payoutPct             Int
expiryTs              DateTime?
```

### Badge, Bundle, BundleItem, PreLaunchSubscriber, CreatorComment, CreatorMilestone

Supporting tables for gamification, curated creator lists, pre-launch waitlists, share-gated comments, and creator milestones. Not detailed here as they are non-critical business logic.

---

## Routes

### `GET /api/creators`

Returns a paginated list of creators with current price, market cap, 24h price change, and holder count. Supports filtering by status.

### `GET /api/creators/:handle`

Full creator profile including social metrics, IPO status, current AMM price, LP state, and token allocation breakdown.

### `GET /api/creators/:handle/price-history`

Returns price snapshots for the price chart. Sourced from `Trade` table (indexed by Helius webhooks).

### `POST /api/trading/buy`

Builds an unsigned Solana transaction for `creator-market-v2::buy`. Returns serialized transaction bytes. The frontend signs and submits.

```
Body: { mint, solAmount, minTokensOut, userWallet }
Response: { transaction: base64 }
```

### `POST /api/trading/sell`

Same as `/buy` but for sells.

```
Body: { mint, tokenAmount, minSolOutput, userWallet }
```

### `GET /api/trading/price/:mint`

Returns current spot price from `get_spot_price` instruction (or cached from database).

### `GET /api/dividends/:creatorHandle`

Returns all dividend rounds for a creator including funding status, payout amounts, and claim deadlines.

### `GET /api/dividends/:round/proof`

Returns a Merkle proof for a specific wallet.

```
Query: ?wallet=<pubkey>&creatorMint=<mint>
Response: { amount: string, proof: string[] }
```

### `POST /api/auth/wallet`

Wallet signature authentication. Client signs a challenge message; server verifies and issues JWT.

### `POST /api/auth/youtube`, `/auth/twitter`, `/auth/tiktok`

OAuth flow initiation and callback for social account verification.

### `POST /api/admin/onboard-creator`

Admin-only. Creates a `CreatorProfile` on-chain via `token-factory`, records in database, triggers token distribution.

### `POST /api/webhooks/helius`

Receives parsed blockchain events from Helius. Processes `TradeEvent`, `PresaleBuyEvent`, `LpDepositEvent`, etc. and writes to `Trade`, `Holding`, `ActivityFeed` tables.

---

## Background Jobs

All jobs use BullMQ with Redis. Each job type has a dedicated queue, retry policy, and concurrency setting.

### ipoMonitorJob

**Schedule**: Runs every ~60 seconds.

**Purpose**: Ensures presale transitions happen on-chain without requiring admin manual intervention.

**Logic:**

1. Query database for creators where `status = 'IpoActive'` and `presale_end_ts < now`.
2. For each: check if `pool_state.presale_complete = false` on-chain.
3. If not complete: submit `end_presale` transaction (permissionless).
4. After `end_presale` confirmed: check if `pool_state.amm_live = false`.
5. If not live: submit `activate_amm` transaction (permissionless).
6. Update creator `status → Listed` in database.

This was introduced after observing that slow devnet RPC could leave tokens in a post-presale limbo state where `presale_complete = false` even after the window closed. The retry mechanism runs every tick until both transactions confirm.

### snapshotJob

**Schedule**: CronJob — runs at the end of each quarter (approximately).

**Purpose**: Takes a snapshot of all holder balances for dividend computation.

**Logic:**

1. For each listed creator mint:
2. Fetch all Token-2022 accounts for that mint via RPC (`getProgramAccounts` with filter).
3. For accounts with balance > 0: write `Holding` records with `snapshotAt = now`.
4. Hand off to `merkleService` to build the distribution tree.
5. Trigger `dividendDistributor::new_distributor` and `fund_distributor`.
6. After funding confirmed: trigger `vestingRetryJob` for this creator.

The snapshot uses chunked RPC fetches (max 50 accounts per call) to avoid RPC provider limits.

### vestingRetryJob

**Schedule**: Runs after `snapshotJob` completes, and also on a periodic schedule to catch failures.

**Purpose**: Ensure every funded dividend round triggers its corresponding vesting tranche.

**Logic:**

1. Query `DividendRound` records where `funded = true AND vestingReleased = false`.
2. For each: submit `vesting::release_dividend_tranche(round)`.
3. On confirmation: set `vestingReleased = true` in database.
4. On failure: enqueue retry with exponential backoff (max 120 seconds per run per creator).

The on-chain idempotency check (bitmask) means retries are safe.

### priceIndexerJob

**Schedule**: Runs every few minutes.

**Purpose**: Cache current spot prices and 24h price changes in the database for fast API responses. Avoids RPC calls on every `GET /creators` request.

### metricsJob

**Schedule**: Runs daily.

**Purpose**: Refresh `CreatorMetrics` records by querying YouTube/X/TikTok APIs for latest subscriber counts, view counts, and engagement rates.

### badgeJob

**Schedule**: Runs daily or triggered by specific events.

**Purpose**: Compute and award badges (e.g., "Early Investor", "Diamond Hands", "Top Holder") based on portfolio data.

---

## Services

### solanaService.ts

Thin wrapper around the Anchor `Program` instances for all four on-chain programs. Provides typed method calls with automatic PDA derivation.

Key methods:

- `buyPresale(mint, tokensAmount, userKeypair)`
- `endPresale(mint, adminKeypair)`
- `activateAmm(mint, adminKeypair)`
- `buildBuyTransaction(mint, solAmount, minOut, userWallet)` — returns unsigned tx
- `buildSellTransaction(mint, tokenAmount, minOut, userWallet)`
- `getSpotPrice(mint)`
- `getPoolState(mint)` — deserializes `PoolState` account
- `getLpVaultState(mint)`
- `newDistributor(params, adminKeypair)`
- `fundDistributor(mint, round, year, amount, adminKeypair)`
- `releaseDividendTranche(creatorWallet, mint, round, adminKeypair)`

### merkleService.ts

Builds Merkle trees for dividend distributions and generates proofs on demand.

```
buildTree(holders: { wallet: string, amount: bigint }[]) → MerkleTree
getRoot(tree) → Buffer
getProof(tree, wallet, amount) → Buffer[]
verifyProof(proof, root, wallet, amount) → boolean
```

Uses `keccak256` (not SHA-256). Leaf encoding: `wallet[32] || amount_le[8]`.

### snapshotService.ts

Queries the Solana RPC for all Token-2022 token accounts belonging to a creator's mint. Uses chunked pagination to handle mints with large numbers of holders (devnet limit: 50 per RPC call).

### youtubeAnalyticsService.ts / xApiService.ts / tiktokApiService.ts

OAuth-authenticated API clients for the respective platforms. Used during creator verification to fetch:

- Subscriber/follower counts
- Total view counts
- Revenue estimates (YouTube Analytics only)
- Engagement rates

These are called both during onboarding and by the daily `metricsJob`.

### heliusWebhookService.ts

Manages Helius webhook subscriptions. On server start, registers webhooks for all active creator mints to receive parsed transaction events (trades, LP deposits, etc.) in near-real-time without polling.

---

## Security Middleware

### arcjet.ts

Arcjet is applied to all routes except `/api/health` and `/api/webhooks/*`. It provides:

- **Shield**: Blocks common web attacks (SQLi, XSS in request params).
- **Bot detection**: Blocks automated scrapers.
- **Rate limiting**: Per-IP sliding window limits on sensitive endpoints (auth, trading).

Webhook routes are excluded because Helius sends high-frequency events from known IPs that would otherwise trigger rate limits.

### auth.ts

JWT middleware validates the `Authorization: Bearer <token>` header. Tokens are issued by `/api/auth/wallet` after wallet signature verification. Admin routes additionally check the wallet address against the configured admin pubkey.

### csrf.ts

CSRF token is set as a cookie on initial page load and validated as a header on all non-GET requests. Protects against cross-site form submissions.
