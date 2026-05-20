# Installation & Configuration Guide

This document covers the complete setup of the entire monorepo from scratch — local development, devnet deployment, and production deployment on Railway.

---

## Table of Contents

1. [System Prerequisites](#1-system-prerequisites)
2. [Repository Setup](#2-repository-setup)
3. [Solana Programs — Local Build & Test](#3-solana-programs--local-build--test)
4. [Backend — Local Development](#4-backend--local-development)
5. [Frontend — Local Development](#5-frontend--local-development)
6. [Running the Full Stack Locally](#6-running-the-full-stack-locally)
7. [Devnet Deployment](#7-devnet-deployment)
8. [Production Deployment (Railway)](#8-production-deployment-railway)
9. [Environment Variable Reference](#9-environment-variable-reference)

---

## 1. System Prerequisites

### Required Tools

| Tool                  | Version                   | Install                                                                                                        |
| --------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| **Node.js**           | 20.x LTS                  | [nodejs.org](https://nodejs.org) or `nvm install 20`                                                           |
| **npm**               | 10.x (ships with Node 20) | —                                                                                                              |
| **Rust**              | stable (1.75+)            | `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \| sh`                                              |
| **Solana CLI**        | 1.18.x                    | `sh -c "$(curl -sSfL https://release.solana.com/v1.18.26/install)"`                                            |
| **Anchor CLI**        | 0.30.1                    | `cargo install --git https://github.com/coral-xyz/anchor avm --locked && avm install 0.30.1 && avm use 0.30.1` |
| **Docker**            | 24+                       | [docker.com](https://docker.com) — used for local Redis                                                        |
| **PostgreSQL client** | Any                       | Optional; NeonDB provides a web console                                                                        |

### Verify Installation

```bash
node --version        # v20.x.x
rustc --version       # rustc 1.75+
solana --version      # solana-cli 1.18.x
anchor --version      # anchor-cli 0.30.1
docker --version      # Docker 24.x
```

### Solana CLI Setup

Configure the CLI for local development:

```bash
# Generate a new keypair (skip if you already have one)
solana-keygen new --outfile ~/.config/solana/id.json

# Set the default cluster to localnet for development
solana config set --url localhost

# Confirm config
solana config get
# Expected output:
# RPC URL: http://localhost:8899
# WebSocket URL: ws://localhost:8900
# Keypair Path: ~/.config/solana/id.json
```

For devnet work, switch cluster:

```bash
solana config set --url devnet
solana airdrop 2    # fund your keypair on devnet
```

---

## 2. Repository Setup

```bash
# Clone the repository
git clone <repository-url>
cd Solana-creator-revenue-program

# Install all npm workspaces (backend + frontend + root test deps)
npm install
```

The root `package.json` uses npm workspaces. Running `npm install` from the root installs dependencies for `backend/`, `frontend/`, and the root test suite simultaneously.

### Directory Structure Quick Reference

```
/
├── backend/          Node.js API server
├── frontend/         Next.js web app
├── programs/         Anchor Solana programs (Rust)
│   ├── creator-market-v2/
│   ├── token-factory/
│   ├── dividend-distributor/
│   └── vesting/
├── tests/            Integration tests (TypeScript)
├── Anchor.toml       Anchor workspace config
├── Cargo.toml        Rust workspace config
└── package.json      Root npm workspace config
```

---

## 3. Solana Programs — Local Build & Test

### Build All Programs

```bash
# From repo root — builds all programs in the Cargo workspace
anchor build
```

This produces:

- Compiled `.so` binaries at `target/deploy/`
- IDL JSON files at `target/idl/`
- TypeScript types at `target/types/`

To build a single program:

```bash
anchor build -p creator_market_v2
anchor build -p token_factory
anchor build -p dividend_distributor
anchor build -p vesting
```

### Sync IDLs to Backend

After any program change, the IDL files must be copied to `backend/src/idl/` so the backend's Anchor `Program` instances reflect the current interface:

```bash
cp target/idl/creator_market_v2.json  backend/src/idl/creator_market_v2.json
cp target/idl/token_factory.json       backend/src/idl/token_factory.json
cp target/idl/dividend_distributor.json backend/src/idl/dividend_distributor.json
cp target/idl/vesting.json             backend/src/idl/vesting.json
```

> **Important**: Forgetting this step is a common source of confusing runtime errors. If the backend throws `AccountDiscriminatorMismatch` or unknown instruction errors after a program change, always re-sync IDLs first.

### Run the Test Suite (Local Validator)

The Anchor test suite spins up a local Solana validator, deploys all programs, and runs the TypeScript tests:

```bash
# From repo root
anchor test
```

This single command:

1. Starts `solana-test-validator` with cloned devnet accounts (see `Anchor.toml [[test.validator.clone]]`)
2. Builds and deploys all programs to the local validator
3. Runs `npx ts-mocha -p ./tsconfig.json -t 1000000 tests/**/*.ts`
4. Shuts down the validator on exit

Individual test files:

```bash
# Run only the v2 market tests
npx ts-mocha -p ./tsconfig.json -t 1000000 tests/creator-market-v2.ts

# Run only the dividend distributor tests
npx ts-mocha -p ./tsconfig.json -t 1000000 tests/dividend-distributor.ts
```

### Running Tests Against Devnet

For end-to-end devnet tests (requires funded keypair):

```bash
# Switch to devnet
solana config set --url devnet

# Run the devnet e2e suite
npx ts-mocha -p ./tsconfig.json -t 1000000 tests/devnet-e2e.ts
```

---

## 4. Backend — Local Development

### Step 1: Environment File

```bash
cd backend
cp .env.example .env
```

Open `.env` and fill in the required values. See [Section 9](#9-environment-variable-reference) for the full reference. Minimum required for local dev:

```env
# Solana
SOLANA_RPC_URL="https://api.devnet.solana.com"
PLATFORM_ADMIN_KEYPAIR="[...]"          # JSON array from ~/.config/solana/id.json
CREATOR_MARKET_PROGRAM_ID="5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED"
TOKEN_FACTORY_PROGRAM_ID="GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6"
DIVIDEND_DISTRIBUTOR_PROGRAM_ID="8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU"
PLATFORM_TREASURY_WALLET="<your-treasury-pubkey>"
USDC_MINT="4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"

# Database
DATABASE_URL="postgresql://user:password@host/neondb?sslmode=require"

# Redis (local Docker — see Step 2)
REDIS_URL="redis://localhost:6379"

# Auth
JWT_SECRET="local-dev-secret-change-in-production"
COOKIE_SECRET="local-dev-cookie-secret-change-in-production"
TOKEN_ENCRYPTION_KEY="<64-char hex string>"

# App
FRONTEND_URL="http://localhost:3000"
NODE_ENV="development"
PORT="3001"
```

To read your keypair as a JSON array:

```bash
cat ~/.config/solana/id.json
# Paste the output as the value of PLATFORM_ADMIN_KEYPAIR
```

To generate `TOKEN_ENCRYPTION_KEY`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Step 2: Start Redis (Docker)

```bash
docker run -d --name creator-redis -p 6379:6379 redis:7-alpine
```

Verify it is running:

```bash
docker ps | grep creator-redis
```

### Step 3: Database Setup

The backend uses Prisma with a PostgreSQL database (NeonDB recommended for dev parity with production, or a local PostgreSQL instance).

```bash
cd backend

# Generate the Prisma client from schema.prisma
npm run prisma:generate

# Apply all migrations (creates tables on a fresh database)
npm run prisma:migrate

# Optional: open Prisma Studio (visual DB browser at http://localhost:5555)
npm run prisma:studio
```

For a local PostgreSQL instance instead of NeonDB:

```bash
# Install PostgreSQL (Ubuntu/Debian)
sudo apt install postgresql

# Create database
sudo -u postgres createdb creator_economy

# Set DATABASE_URL in .env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/creator_economy"
```

### Step 4: Start the Backend

```bash
cd backend
npm run dev
```

The server starts on `http://localhost:3001`. Watch the output for:

```
Server listening at http://0.0.0.0:3001
Connected to database
Redis ready
BullMQ queues initialized
```

Confirm the health endpoint:

```bash
curl http://localhost:3001/health
# {"status":"ok"}
```

### Backend NPM Scripts Reference

| Script            | Command                                | Description                                           |
| ----------------- | -------------------------------------- | ----------------------------------------------------- |
| `dev`             | `nodemon --exec ts-node src/server.ts` | Start with hot-reload                                 |
| `build`           | `tsc && cp -r src/idl dist/`           | Compile TypeScript + copy IDLs                        |
| `start`           | `node dist/server.js`                  | Start compiled production build                       |
| `prisma:migrate`  | `npx prisma migrate dev`               | Apply pending migrations + generate client            |
| `prisma:generate` | `npx prisma generate`                  | Regenerate Prisma client without migrating            |
| `prisma:push`     | `npx prisma db push`                   | Push schema changes without migration file (dev only) |
| `prisma:studio`   | `npx prisma studio`                    | Open visual DB browser at port 5555                   |

---

## 5. Frontend — Local Development

### Step 1: Environment File

```bash
cd frontend
cp .env.local.example .env.local
```

Minimum required values:

```env
NEXT_PUBLIC_API_URL="http://localhost:3001"
NEXT_PUBLIC_SOLANA_RPC="https://api.devnet.solana.com"
NEXT_PUBLIC_SOLANA_CLUSTER="devnet"
NEXT_PUBLIC_CREATOR_MARKET_PROGRAM_ID="5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED"
NEXT_PUBLIC_USDC_MINT="4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
NEXT_PUBLIC_PLATFORM_TREASURY_WALLET="<your-treasury-pubkey>"
NEXT_PUBLIC_ADMIN_WALLET="<your-admin-wallet-pubkey>"
```

### Step 2: Start the Frontend

```bash
cd frontend
npm run dev
```

The app is available at `http://localhost:3000`.

### Frontend NPM Scripts Reference

| Script          | Description                                          |
| --------------- | ---------------------------------------------------- |
| `npm run dev`   | Start Next.js dev server with hot-reload (port 3000) |
| `npm run build` | Build production bundle                              |
| `npm run start` | Start production server from built bundle            |
| `npm run lint`  | Run ESLint                                           |

### Webpack Polyfills

`next.config.js` sets the following Node.js module fallbacks to `false` for browser compatibility with `@solana/web3.js`:

```js
config.resolve.fallback = { fs: false, net: false, tls: false, crypto: false };
```

This is required because Solana's SDK imports Node-specific modules that browsers do not have. Next.js's bundler handles the shimming.

---

## 6. Running the Full Stack Locally

With the backend, frontend, and Redis all running, start each in a separate terminal:

```bash
# Terminal 1 — Redis
docker run --rm -p 6379:6379 redis:7-alpine

# Terminal 2 — Backend
cd backend && npm run dev

# Terminal 3 — Frontend
cd frontend && npm run dev
```

Or from the repo root using the workspace scripts:

```bash
# Backend only
npm run dev:backend

# Frontend only
npm run dev:frontend
```

**Expected local URLs:**

| Service       | URL                                  |
| ------------- | ------------------------------------ |
| Frontend      | http://localhost:3000                |
| Backend API   | http://localhost:3001                |
| Prisma Studio | http://localhost:5555 (when running) |
| Redis         | localhost:6379                       |

### Connecting a Wallet

1. Install [Phantom](https://phantom.app) or [Backpack](https://backpack.app) browser extension.
2. Switch the wallet to **Devnet** (in wallet settings).
3. Airdrop devnet SOL: `solana airdrop 2 <your-wallet-pubkey> --url devnet`
4. Navigate to `http://localhost:3000` and connect wallet.

---

## 7. Devnet Deployment

### Prerequisites

- Funded devnet keypair (`solana airdrop 2` or request via devnet faucet)
- Anchor CLI configured for devnet (`solana config set --url devnet`)
- All programs built (`anchor build`)

### Deploy All Programs

```bash
# From repo root
anchor deploy --provider.cluster devnet
```

Or using the root npm script:

```bash
npm run deploy:devnet
```

This deploys all programs in the workspace to devnet using the program IDs declared in `Anchor.toml [programs.devnet]`.

### Deploy a Single Program

```bash
anchor deploy --provider.cluster devnet --program-name creator_market_v2
```

### Post-Deployment: Initialize Global State

After deploying (or after a program upgrade), the global config PDAs must be initialized. This is done via the backend admin API or a one-off script:

```bash
# Example: initialize GlobalConfig for creator-market-v2
# (replace with actual admin script in scripts/)
cd backend
npx ts-node scripts/initialize-global.ts
```

### Upgrading a Deployed Program

Solana programs are upgradeable if the upgrade authority keypair is retained:

```bash
anchor upgrade target/deploy/creator_market_v2.so \
  --program-id 5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED \
  --provider.cluster devnet
```

After upgrade:

1. Regenerate the IDL: `anchor build -p creator_market_v2`
2. Sync IDL to backend: `cp target/idl/creator_market_v2.json backend/src/idl/`
3. Redeploy the backend so it picks up the new IDL.

### Helius Webhook Registration

After deploying to devnet (or mainnet), register Helius webhooks so the backend receives real-time transaction events:

1. Go to [helius.dev](https://helius.dev) → Dashboard → Webhooks
2. Create a new webhook:
   - **URL**: `https://your-backend.railway.app/api/webhooks/helius`
   - **Transaction types**: All
   - **Account addresses**: Add each creator mint address as creators are onboarded
3. Copy the webhook auth token into `HELIUS_WEBHOOK_AUTH_TOKEN` in the backend `.env`

The backend's `heliusWebhookService` also programmatically registers new creator mints as they are onboarded via `POST /api/admin/onboard-creator`.

---

## 8. Production Deployment (Railway)

The backend and frontend are each deployed as separate Railway services. The database runs on NeonDB (PostgreSQL serverless) and Redis runs as a Railway managed service or Upstash.

### Architecture

```
Railway Project
├── backend-service      (Node.js, Dockerfile or Nixpacks)
├── frontend-service     (Next.js, Dockerfile or Nixpacks)
└── redis-service        (Redis add-on or separate service)

External Services
├── NeonDB               PostgreSQL (database)
├── Helius               Solana RPC + webhook delivery
├── Cloudflare R2        File storage (avatars, proofs)
├── Pinata               IPFS (Merkle tree data)
└── Arcjet               WAF + rate limiting
```

### Step 1: Create Railway Project

```bash
# Install Railway CLI
npm install -g @railway/cli

# Login
railway login

# Create a new project
railway init
```

### Step 2: Deploy Backend Service

From `backend/`:

```bash
cd backend
railway up
```

Railway auto-detects Node.js and uses `npm run build` + `npm start`.

Set all production environment variables in the Railway dashboard under **Variables**. See [Section 9](#9-environment-variable-reference) for the complete list.

Critical production values that differ from local dev:

```env
NODE_ENV="production"
DATABASE_URL="<neondb-connection-string>?sslmode=require"
REDIS_URL="<railway-redis-url-or-upstash>"
FRONTEND_URL="https://your-frontend.railway.app"
WEBHOOK_BASE_URL="https://your-backend.railway.app"
ARCJET_ENABLED="true"
ARCJET_ENV="production"
```

### Step 3: Deploy Frontend Service

From `frontend/`:

```bash
cd frontend
railway up
```

Railway auto-detects Next.js and runs `npm run build` + `npm start`.

Production env vars differ from local:

```env
NEXT_PUBLIC_API_URL="https://your-backend.railway.app"
NEXT_PUBLIC_SOLANA_RPC="https://mainnet.helius-rpc.com/?api-key=<key>"
NEXT_PUBLIC_SOLANA_CLUSTER="mainnet-beta"    # or "devnet" while on devnet
```

### Step 4: NeonDB Setup

1. Create account at [neon.tech](https://neon.tech)
2. Create a new project and database
3. Copy the connection string → set as `DATABASE_URL` in backend Railway service
4. Run migrations against production database:

```bash
cd backend
DATABASE_URL="<production-url>" npx prisma migrate deploy
```

> Use `migrate deploy` (not `migrate dev`) in production — it applies pending migrations without prompting or creating new ones.

### Step 5: Redis Setup

Option A — Railway Redis add-on:

- In Railway dashboard → Add service → Redis
- Railway automatically injects `REDIS_URL` into linked services

Option B — Upstash (serverless Redis, free tier available):

1. Create account at [upstash.com](https://upstash.com)
2. Create a Redis database → copy the `redis://` URL
3. Set `REDIS_URL` in Railway backend service variables

### Step 6: Cloudflare R2 Setup

1. Create a Cloudflare account → R2 → Create bucket
2. Create an API token with R2 Read/Write permissions
3. Set in backend Railway variables:

```env
R2_ACCOUNT_ID="<cloudflare-account-id>"
R2_ACCESS_KEY_ID="<r2-api-token-key-id>"
R2_SECRET_ACCESS_KEY="<r2-api-token-secret>"
R2_BUCKET_NAME="creator-assets"
R2_PUBLIC_URL="https://pub-<hash>.r2.dev"
```

### Step 7: Verify Production Health

```bash
# Backend health check
curl https://your-backend.railway.app/health
# Expected: {"status":"ok"}

# Confirm database connected
curl https://your-backend.railway.app/api/platform
# Should return platform stats (not an error)
```

### Continuous Deployment

Railway supports automatic deploys on git push. Connect the Railway project to the GitHub repository in the Railway dashboard under **Settings → Source**.

Recommended: deploy backend and frontend as separate Railway services linked to the same GitHub repo, with different **Root Directory** settings (`/backend` and `/frontend` respectively).

---

## 9. Environment Variable Reference

### Backend (`backend/.env`)

#### Solana

| Variable                          | Required   | Description                                                   | Example                         |
| --------------------------------- | ---------- | ------------------------------------------------------------- | ------------------------------- |
| `SOLANA_RPC_URL`                  | Yes        | Solana RPC endpoint                                           | `https://api.devnet.solana.com` |
| `HELIUS_API_KEY`                  | Yes (prod) | Helius API key for webhooks and enhanced RPC                  | `abc123...`                     |
| `HELIUS_WEBHOOK_AUTH_TOKEN`       | Yes (prod) | Bearer token Helius sends with webhook requests               | `secret-token`                  |
| `WEBHOOK_BASE_URL`                | Yes (prod) | Public URL of this backend — used to register Helius webhooks | `https://api.yourapp.com`       |
| `PLATFORM_ADMIN_KEYPAIR`          | Yes        | JSON array of the admin keypair bytes                         | `[1,2,3,...]`                   |
| `CREATOR_MARKET_PROGRAM_ID`       | Yes        | `creator-market-v2` program ID                                | `5vrwM6...`                     |
| `TOKEN_FACTORY_PROGRAM_ID`        | Yes        | `token-factory` program ID                                    | `GQMff...`                      |
| `DIVIDEND_DISTRIBUTOR_PROGRAM_ID` | Yes        | `dividend-distributor` program ID                             | `8t5iv...`                      |
| `PLATFORM_TREASURY_WALLET`        | Yes        | Platform treasury Solana wallet pubkey                        | `ABC123...`                     |
| `USDC_MINT`                       | Yes        | USDC mint address for the target cluster                      | `4zMMC9...` (devnet)            |

#### Database & Cache

| Variable       | Required | Description                  | Example                                          |
| -------------- | -------- | ---------------------------- | ------------------------------------------------ |
| `DATABASE_URL` | Yes      | PostgreSQL connection string | `postgresql://user:pass@host/db?sslmode=require` |
| `REDIS_URL`    | Yes      | Redis connection string      | `redis://localhost:6379`                         |

#### Social APIs

| Variable                     | Required | Description                                           |
| ---------------------------- | -------- | ----------------------------------------------------- |
| `YOUTUBE_API_KEY`            | Yes      | YouTube Data API v3 key (read-only metrics)           |
| `GOOGLE_CLIENT_ID`           | Yes      | OAuth 2.0 client ID for YouTube Analytics             |
| `GOOGLE_CLIENT_SECRET`       | Yes      | OAuth 2.0 client secret                               |
| `YOUTUBE_OAUTH_REDIRECT_URI` | Yes      | OAuth callback URL (must match Google Console config) |
| `TWITCH_CLIENT_ID`           | Optional | Twitch Helix API client ID                            |
| `TWITCH_CLIENT_SECRET`       | Optional | Twitch Helix API client secret                        |
| `TIKTOK_CLIENT_KEY`          | Optional | TikTok Display API client key                         |
| `INSTAGRAM_APP_ID`           | Optional | Instagram Basic Display API app ID                    |

#### Storage

| Variable               | Required   | Description                               |
| ---------------------- | ---------- | ----------------------------------------- |
| `R2_ACCOUNT_ID`        | Yes (prod) | Cloudflare account ID                     |
| `R2_ACCESS_KEY_ID`     | Yes (prod) | R2 API token key ID                       |
| `R2_SECRET_ACCESS_KEY` | Yes (prod) | R2 API token secret                       |
| `R2_BUCKET_NAME`       | Yes (prod) | R2 bucket name                            |
| `R2_PUBLIC_URL`        | Yes (prod) | Public CDN URL for the bucket             |
| `PINATA_API_KEY`       | Yes (prod) | Pinata IPFS API key (Merkle tree storage) |
| `PINATA_API_SECRET`    | Yes (prod) | Pinata IPFS API secret                    |

#### Security & Auth

| Variable               | Required   | Description                                                       |
| ---------------------- | ---------- | ----------------------------------------------------------------- |
| `ARCJET_KEY`           | Yes (prod) | Arcjet WAF + rate-limiting key. No-op if omitted (local dev OK)   |
| `ARCJET_ENABLED`       | Yes (prod) | `"true"` to activate Arcjet middleware                            |
| `ARCJET_ENV`           | Yes (prod) | `"production"` or `"development"`                                 |
| `TOKEN_ENCRYPTION_KEY` | Yes        | 64-character hex string for encrypting OAuth tokens at rest       |
| `JWT_SECRET`           | Yes        | Secret for signing JWTs. Use a long random string in production   |
| `COOKIE_SECRET`        | Yes        | Secret for cookie signing. Use a long random string in production |

#### Misc

| Variable            | Required | Description                              |
| ------------------- | -------- | ---------------------------------------- |
| `COINGECKO_API_KEY` | Optional | CoinGecko API key for SOL price fetching |
| `FRONTEND_URL`      | Yes      | Frontend origin for CORS policy          |
| `NODE_ENV`          | Yes      | `"development"` or `"production"`        |
| `PORT`              | No       | HTTP server port. Defaults to `3001`     |

---

### Frontend (`frontend/.env.local`)

| Variable                                | Required | Description                                         | Example                         |
| --------------------------------------- | -------- | --------------------------------------------------- | ------------------------------- |
| `NEXT_PUBLIC_API_URL`                   | Yes      | Backend API base URL                                | `http://localhost:3001`         |
| `NEXT_PUBLIC_SOLANA_RPC`                | Yes      | Solana RPC endpoint for client-side transactions    | `https://api.devnet.solana.com` |
| `NEXT_PUBLIC_SOLANA_CLUSTER`            | Yes      | Cluster name for block explorer links               | `devnet` or `mainnet-beta`      |
| `NEXT_PUBLIC_CREATOR_MARKET_PROGRAM_ID` | Yes      | `creator-market-v2` program ID                      | `5vrwM6...`                     |
| `NEXT_PUBLIC_USDC_MINT`                 | Yes      | USDC mint address                                   | `4zMMC9...` (devnet)            |
| `NEXT_PUBLIC_PLATFORM_TREASURY_WALLET`  | Yes      | Platform treasury pubkey                            | `ABC123...`                     |
| `NEXT_PUBLIC_ADMIN_WALLET`              | Yes      | Admin wallet pubkey — controls admin nav visibility | `XYZ456...`                     |

> All `NEXT_PUBLIC_` variables are baked into the browser bundle at build time. Never put secrets in these variables — they are publicly visible.

---

### Anchor.toml (Program IDs)

Program IDs are declared in `Anchor.toml` and must match the keypairs in `target/deploy/`:

```toml
[programs.localnet]
creator_market_v2 = "5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED"
token_factory = "GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6"
dividend_distributor = "8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU"
vesting = "97ApgradvGz4agEnAJoBswGt5L95wrboEnsoTZYcLnt"

[programs.devnet]
# Same IDs as localnet — programs are deployed to devnet with matching keypairs
```

If you need to deploy fresh programs with new program IDs (e.g., after keypair loss):

```bash
# Generate new program keypairs
solana-keygen new -o target/deploy/creator_market_v2-keypair.json
# Get the public key
solana-keygen pubkey target/deploy/creator_market_v2-keypair.json

# Update Anchor.toml and programs/creator-market-v2/src/lib.rs declare_id!(...) with the new pubkey
# Rebuild and redeploy
anchor build && anchor deploy --provider.cluster devnet
```

---

## Troubleshooting

### `anchor build` fails with `error: package 'token-factory' not found`

Ensure you are running from the repo root (where `Cargo.toml` defines the workspace). Do not run `anchor build` from inside a program subdirectory.

### Backend fails with `AccountDiscriminatorMismatch`

IDL files in `backend/src/idl/` do not match the deployed programs. Re-sync:

```bash
anchor build
cp target/idl/*.json backend/src/idl/
```

### `prisma migrate dev` fails with `SSL connection required`

NeonDB requires SSL. Ensure `?sslmode=require` is appended to `DATABASE_URL`.

### Frontend shows stale program ID

`NEXT_PUBLIC_*` vars are baked in at build time. After changing `.env.local`, kill the dev server and restart — hot-reload does not pick up env changes.

### Redis connection refused

Ensure Docker is running and the container is up:

```bash
docker ps | grep redis
# If missing:
docker run -d --name creator-redis -p 6379:6379 redis:7-alpine
```

### Devnet airdrop fails (`airdrop request failed`)

Devnet airdrop is rate-limited. Use the [Solana devnet faucet](https://faucet.solana.com) as an alternative.

### Helius webhooks not delivering locally

Helius cannot reach `localhost`. For local webhook testing use [ngrok](https://ngrok.com):

```bash
ngrok http 3001
# Copy the https URL → set as WEBHOOK_BASE_URL in .env
# Re-register webhooks via heliusWebhookService or Helius dashboard
```
