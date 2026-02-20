# CLAUDE.md — Creator Economy Stock Market
## Source of Truth für Claude Code

> **Lies diese Datei vollständig bevor du eine einzige Zeile Code schreibst.**
> Diese Datei ist deine einzige Quelle der Wahrheit. Alle Entscheidungen, Architektur, Reihenfolgen und Konventionen sind hier festgelegt. Weiche nicht davon ab ohne explizite Anweisung.

---

## 1. PROJEKTÜBERBLICK — Was wird gebaut?

Eine Plattform auf der Content Creator (YouTuber, Streamer, TikToker etc.) sich wie Unternehmen an einem Börsenmarkt selbst listen können. Investoren kaufen "Shares" eines Creators als SPL-Token und erhalten quartalsweise Dividenden in USDC basierend auf dem verifizierten Einkommen des Creators.

### Kernflows (die du immer im Kopf haben musst)

```
CREATOR FLOW:
  Registrieren → Social APIs verbinden → Einkommen nachweisen (Admin verifiziert)
  → Anteilsquote festlegen (z.B. 20%) → Algorithmus berechnet Bewertung + IPO-Preis
  → IPO startet (Presale-Phase, Fixed-Price) → IPO endet (Zeit ODER ausverkauft)
  → Automatisch: Raydium Pool erstellt → Freies Trading beginnt
  → Quartalsweise: Creator zahlt USDC ein → Holder claimen Dividenden

INVESTOR FLOW:
  Wallet verbinden → Creator entdecken → Im IPO kaufen (Fixed-Price)
  → Nach IPO: Shares auf AMM handeln (Raydium Pool)
  → Quartalsweise: Dividenden in USDC claimen

TOKEN-MECHANIK (KRITISCH — niemals abweichen):
  - Immer exakt 1.000.000.000 Shares pro Creator (fix, unveränderbar)
  - Creator legt Anteilsquote fest, z.B. 20%
  - 200.000.000 Shares → IPO + freies Trading
  - 800.000.000 Shares → Creator Treasury (gelockt, nicht handelbar)
  - IPO: Fixed-Price bis Supply ausverkauft ODER Zeitlimit
  - Nach IPO: Automatische Raydium Migration → freies AMM Trading
  - Dividenden: Quartalsweise in USDC, Merkle-Tree-basiert
```

---

## 2. TECH STACK — Verwende nichts anderes ohne Rückfrage

| Layer | Technologie | Version |
|-------|-------------|---------|
| Blockchain | Solana | Devnet → Mainnet-Beta |
| Smart Contracts | Anchor Framework (Rust) | 0.30.1 |
| Token Standard | SPL Token-2022 | latest |
| Haupt-AMM | Raydium (via CPI nach IPO) | — |
| Temporäre Bonding Curve | Eigene (im creator-market Program) | — |
| Dividend Distribution | Merkle Tree (saber-hq Basis, USDC) | — |
| Backend API | Node.js + TypeScript + Fastify | — |
| ORM | Prisma | — |
| Datenbank | PostgreSQL + Redis | — |
| Job Queue | BullMQ (Redis-basiert) | — |
| Blockchain Indexer | Helius Webhooks | — |
| Auth | Wallet Signature (Solana) + OAuth (Social Platforms) | — |
| Frontend | Next.js 14 (App Router) + TailwindCSS | — |
| Wallet UI | @solana/wallet-adapter | — |
| Charts | TradingView Lightweight Charts | — |
| IPFS | Pinata API (für Merkle Proof Daten) | — |
| Deployment | Railway (Backend) + Vercel (Frontend) + Helius (RPC) | — |

**Paketversionen immer aus package.json / Cargo.toml der Basis-Repos entnehmen (m8s, saber-hq). Nicht raten.**

---

## 3. REPOSITORY-STRATEGIE — Was forkst du, was schreibst du neu?

### PRIMÄRER FORK: `m8s-lab/pump-fun-smart-contract`
```
URL: https://github.com/m8s-lab/pump-fun-smart-contract
Lizenz: Keine (kein Problem, Projekt wird open-source)
Was du daraus machst: das creator-market Program
Was drin ist das du direkt nutzt:
  - Presale-Phase (= unser IPO Fixed-Price Sale)
  - Bonding Curve buy()/sell() mit Virtual + Real Reserves
  - Raydium Migration via CPI (bereits bewiesen auf Devnet!)
  - TypeScript CLI in cli/ als Referenz
  - TypeScript SDK in lib/ als Referenz
Warnung: Das Program erstellt Token intern. Du musst das entfernen
         (Token kommt aus token-factory Program separat).
```

### SEKUNDÄRER FORK: `saber-hq/merkle-distributor`
```
URL: https://github.com/saber-hq/merkle-distributor
Lizenz: GPL-3.0 (kein Problem, Projekt wird open-source)
Was du daraus machst: das dividend-distributor Program
Was drin ist das du direkt nutzt:
  - MerkleDistributor Account
  - ClaimStatus PDA
  - new_distributor() Instruction
  - claim() Instruction mit on-chain Merkle Proof Verifikation
  - TypeScript SDK (@saberhq/merkle-distributor) für Tree-Building
Ergänzungen die du hinzufügst:
  - claim_end Timestamp (90-Tage-Window, fehlt in saber)
  - reclaim_expired() Instruction (fehlt in saber)
  - fund_distributor() Instruction
  - round, period_start, period_end, verified_revenue_usdc, payout_pct Felder
```

### REFERENZ (nicht forken, nur lesen): `princedotrs/dynamic-bonding-curve`
```
URL: https://github.com/princedotrs/dynamic-bonding-curve
Lizenz: ISC
Wofür: Bonding Curve Mathematik verstehen, utils.rs als Referenz für
       Preisberechnung (Virtual/Real Reserve Formeln), State Struct Patterns.
       Lesen wenn du die m8s Curve-Logik nicht verstehst.
```

### REFERENZ (nicht forken, nur lesen): `Benjamin-cup/Solana-Pumpfun-Smart-Contract`
```
URL: https://github.com/Benjamin-cup/Solana-Pumpfun-Smart-Contract
Wofür: SPL Token-2022 Syntax in Anchor (MetadataPointer Extension,
       TransferFee Extension). Nur lesen wenn du token-factory Program baust.
```

---

## 4. VERZEICHNISSTRUKTUR — Exakt so anlegen

```
creator-economy/                          ← Root des Mono-Repos
├── CLAUDE.md                             ← Diese Datei
├── Anchor.toml                           ← Workspace Config für alle Programs
├── Cargo.toml                            ← Workspace Cargo Config
├── package.json                          ← Root package.json (workspaces)
│
├── programs/
│   ├── creator-market/                   ← FORK von m8s-lab (Hauptprogram)
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs                    ← Program Entry + alle Instructions
│   │       ├── state.rs                  ← Alle Account-Structs
│   │       ├── errors.rs                 ← Custom Errors
│   │       ├── constants.rs              ← Konfigurierbare Konstanten
│   │       ├── events.rs                 ← Anchor Events (für Indexer)
│   │       └── instructions/
│   │           ├── mod.rs
│   │           ├── admin/
│   │           │   ├── mod.rs
│   │           │   ├── initialize_global.rs
│   │           │   └── update_params.rs
│   │           └── user/
│   │               ├── mod.rs
│   │               ├── initialize_creator.rs  ← NEU (ersetzt launch())
│   │               ├── buy_presale.rs         ← NEU (IPO Fixed-Price)
│   │               ├── buy.rs                 ← AMM Buy (aus m8s)
│   │               ├── sell.rs                ← AMM Sell (aus m8s)
│   │               ├── migrate.rs             ← Raydium Migration (aus m8s)
│   │               └── get_spot_price.rs      ← NEU (Price Oracle)
│   │
│   ├── token-factory/                    ← Von Scratch (SPL Token-2022)
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── state.rs
│   │       ├── errors.rs
│   │       └── instructions/
│   │           ├── mod.rs
│   │           ├── create_creator_token.rs
│   │           └── finalize_token.rs
│   │
│   └── dividend-distributor/             ← FORK von saber-hq
│       ├── Cargo.toml
│       └── src/
│           ├── lib.rs
│           ├── state.rs
│           ├── errors.rs
│           └── instructions/
│               ├── mod.rs
│               ├── new_distributor.rs
│               ├── fund_distributor.rs
│               ├── claim.rs
│               └── reclaim_expired.rs
│
├── tests/                                ← Anchor TypeScript Tests
│   ├── creator-market.ts
│   ├── token-factory.ts
│   └── dividend-distributor.ts
│
├── backend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── app.ts                        ← Fastify App Entry
│   │   ├── config/
│   │   │   ├── database.ts               ← Prisma Client Singleton
│   │   │   ├── redis.ts                  ← IORedis Connection
│   │   │   └── solana.ts                 ← Connection + Program Clients
│   │   ├── routes/
│   │   │   ├── creators.ts
│   │   │   ├── trading.ts
│   │   │   ├── dividends.ts
│   │   │   └── admin.ts
│   │   ├── services/
│   │   │   ├── valuationService.ts
│   │   │   ├── socialApiService.ts
│   │   │   ├── snapshotService.ts
│   │   │   ├── merkleService.ts
│   │   │   └── solanaService.ts
│   │   ├── jobs/
│   │   │   ├── metricsJob.ts             ← Täglich: Social APIs updaten
│   │   │   ├── snapshotJob.ts            ← Quartalsweise: Dividend Snapshot
│   │   │   └── priceIndexerJob.ts        ← Kontinuierlich: Preis-Events
│   │   └── middleware/
│   │       └── auth.ts                   ← Wallet Signature Verifikation
│   └── prisma/
│       └── schema.prisma
│
└── frontend/
    ├── package.json
    ├── next.config.js
    ├── tailwind.config.js
    └── app/
        ├── page.tsx                      ← Landing / Marktübersicht
        ├── creators/
        │   ├── page.tsx                  ← Creator Listing
        │   └── [handle]/
        │       ├── page.tsx              ← Creator Trading Page
        │       └── dividends/page.tsx    ← Dividend Claim
        ├── ipo/
        │   ├── page.tsx                  ← Aktive IPOs
        │   └── [handle]/page.tsx         ← IPO Teilnahme
        ├── portfolio/page.tsx
        └── creator-onboarding/
            ├── step-1/page.tsx           ← Profil + Social Connect
            ├── step-2/page.tsx           ← Einkommen + Belege
            ├── step-3/page.tsx           ← IPO Konfiguration
            └── step-4/page.tsx           ← Launch
```

---

## 5. ANCHOR.TOML KONFIGURATION

```toml
[features]
seeds = false
skip-lint = false

[programs.localnet]
creator_market       = "PLACEHOLDER_REPLACE_AFTER_FIRST_BUILD"
token_factory        = "PLACEHOLDER_REPLACE_AFTER_FIRST_BUILD"
dividend_distributor = "PLACEHOLDER_REPLACE_AFTER_FIRST_BUILD"

[programs.devnet]
creator_market       = "DEVNET_ADDR_AFTER_DEPLOY"
token_factory        = "DEVNET_ADDR_AFTER_DEPLOY"
dividend_distributor = "DEVNET_ADDR_AFTER_DEPLOY"

[registry]
url = "https://api.apr.dev"

[provider]
cluster = "Localnet"
wallet = "~/.config/solana/id.json"

[scripts]
test = "yarn ts-mocha -p ./tsconfig.json -t 1000000 tests/**/*.ts"
```

---

## 6. PROGRAM 1: TOKEN FACTORY (Von Scratch)

### Zweck
Erstellt für jeden Creator einen SPL Token-2022 Mint mit Extensions. Wird als erstes Program in Phase 1 gebaut. Ist die Voraussetzung für alle anderen Programs.

### Abhängigkeiten in Cargo.toml
```toml
[dependencies]
anchor-lang = { version = "0.30.1", features = ["init-if-needed"] }
anchor-spl = { version = "0.30.1", features = ["token_2022", "token_2022_extensions", "associated_token"] }
spl-token-2022 = { version = "3.x", features = ["no-entrypoint"] }
```

### State Accounts

```rust
// state.rs

use anchor_lang::prelude::*;

#[account]
pub struct CreatorProfile {
    pub creator_wallet: Pubkey,      // 32 — Wallet des Creators
    pub mint: Pubkey,                // 32 — SPL Token-2022 Mint Address
    pub total_supply: u64,           // 8  — IMMER 1_000_000_000 (unveränderbar)
    pub offered_shares: u64,         // 8  — z.B. 200_000_000 (20%)
    pub retained_shares: u64,        // 8  — z.B. 800_000_000 (80%)
    pub offered_pct: u8,             // 1  — z.B. 20 für 20%
    pub transfer_fee_bps: u16,       // 2  — 100 = 1% auf alle Transfers → Platform
    pub ipo_price_lamports: u64,     // 8  — wird vom Backend nach Valuation gesetzt
    pub status: CreatorStatus,       // 1  — aktueller Status
    pub bump: u8,                    // 1
}
// Seeds: [b"creator_profile", creator_wallet.key().as_ref()]
// Space: 8 + 32 + 32 + 8 + 8 + 8 + 1 + 2 + 8 + 1 + 1 = 109

#[derive(AnchorSerialize, AnchorDeserialize, Clone, PartialEq, Debug)]
pub enum CreatorStatus {
    PendingVerification,   // Registriert, wartet auf Admin-Bestätigung
    VerifiedReadyForIpo,   // Verifiziert, bereit für IPO
    IpoActive,             // Presale/IPO läuft gerade
    Listed,                // Post-IPO, freies Trading auf Raydium
    Suspended,             // Gesperrt (z.B. Betrug nachgewiesen)
}
```

### Instructions

**`create_creator_token`** (Admin-only, wird vom Backend aufgerufen)
```rust
// Was diese Instruction tut (in Reihenfolge):
// 1. SPL Token-2022 Mint erstellen mit:
//    - MetadataPointer Extension (Name: "@{handle} Shares", Symbol: "${SYMBOL}")
//    - TransferFee Extension (transfer_fee_bps, Fee-Empfänger = platform_treasury)
// 2. Token Metadata initialisieren (via mpl-token-metadata oder Token-2022 built-in)
// 3. Genau 1.000.000.000 Tokens minten
// 4. Aufteilen:
//    - offered_shares → ipo_vault ATA (PDA: [b"ipo_vault", mint])
//    - retained_shares → creator_treasury ATA (Creator's ATA für diesen Mint)
// 5. CreatorProfile Account initialisieren
// 6. Status = PendingVerification

// Accounts die benötigt werden:
// - admin: Signer (Platform Admin Keypair)
// - creator_wallet: Pubkey (nur gespeichert, kein Signer nötig)
// - mint: Account (neu erstellt, PDA: [b"mint", creator_wallet])
// - platform_treasury: Account (Platform-Wallet für Fees)
// - ipo_vault: ATA (PDA für Presale-Token)
// - creator_treasury: ATA (Creator's retained Shares)
// - creator_profile: Account (PDA)
// - system_program, token_2022_program, associated_token_program
```

**`set_ipo_price`** (Admin-only, wird nach Valuation aufgerufen)
```rust
// Setzt ipo_price_lamports in CreatorProfile
// Ändert Status von PendingVerification → VerifiedReadyForIpo
// Nur aufrufbar von Platform Admin
// Parameter: ipo_price_lamports: u64
```

**`finalize_token`** (Admin-only, nach IPO-Ende)
```rust
// Revokt Mint Authority (setzt auf None)
// Danach: Supply ist für immer fix bei 1.000.000.000
// Ändert Status → Listed
```

### Konstanten
```rust
// constants.rs
pub const TOTAL_SUPPLY: u64 = 1_000_000_000;
pub const PLATFORM_TRANSFER_FEE_BPS: u16 = 100; // 1%
pub const MIN_OFFERED_PCT: u8 = 5;   // Minimum 5% anbieten
pub const MAX_OFFERED_PCT: u8 = 50;  // Maximum 50% anbieten
```

---

## 7. PROGRAM 2: CREATOR MARKET (Fork von m8s-lab)

### Vorbereitung (ZUERST LESEN, DANN MODIFIZIEREN)
```bash
# Clone m8s als Referenz (NICHT als dein Arbeitsverzeichnis)
git clone https://github.com/m8s-lab/pump-fun-smart-contract /tmp/m8s-ref

# Lies diese Files in dieser Reihenfolge:
# 1. /tmp/m8s-ref/programs/pump/src/state.rs     → Verstehe alle Accounts
# 2. /tmp/m8s-ref/programs/pump/src/lib.rs        → Verstehe alle Instructions
# 3. /tmp/m8s-ref/programs/pump/src/constants.rs  → Konfiguration
# 4. /tmp/m8s-ref/cli/                            → Wie die Instructions aufgerufen werden
# 5. /tmp/m8s-ref/tests/                          → Wie getestet wird

# Erst danach: Code in dein creator-market Program kopieren und anpassen
```

### Was du aus m8s 1:1 übernimmst (ohne Änderung)

```
✅ BondingCurve State Struct → umbenennen zu PoolState
✅ Global State Struct → umbenennen zu GlobalConfig
✅ buy() Instruction (AMM Phase) → nur Fee-Routing anpassen
✅ sell() Instruction (AMM Phase) → nur Fee-Routing anpassen
✅ Virtual/Real Reserve Mathematik (Constant Product)
✅ Slippage Protection (max_sol_cost in buy, min_sol_output in sell)
✅ Emergency Pause (global.paused check in allen Instructions)
✅ Raydium Migration CPI Code → NUR Trigger-Mechanismus ändern (siehe unten)
✅ Fee Basis Points Konfiguration
✅ PDA Derivations für Bonding Curve + Vault
✅ Alle Error Definitionen als Basis (ergänzen, nicht ersetzen)
```

### State Accounts (nach Umbenennung und Erweiterung)

```rust
// state.rs — VOLLSTÄNDIG, nicht kürzen

#[account]
pub struct GlobalConfig {
    pub admin: Pubkey,               // 32 — Platform Admin
    pub platform_treasury: Pubkey,   // 32 — Platform Fee Empfänger
    pub fee_basis_points: u64,       // 8  — Gesamt-Trading-Fee (z.B. 100 = 1%)
    pub migration_fee_lamports: u64, // 8  — Kosten für Raydium Migration
    pub paused: bool,                // 1  — Emergency Pause
    pub bump: u8,                    // 1
}
// Seeds: [b"global"]

#[account]
pub struct PoolState {
    // === Identifiers ===
    pub creator_profile: Pubkey,     // 32 — Ref zu token-factory CreatorProfile
    pub mint: Pubkey,                // 32 — SPL Token-2022 Mint

    // === Presale / IPO Phase ===
    pub presale_price_lamports: u64, // 8  — Fixed-Price während IPO
    pub presale_total_shares: u64,   // 8  — = offered_shares aus CreatorProfile
    pub presale_shares_sold: u64,    // 8  — Wie viele schon verkauft
    pub presale_sol_raised: u64,     // 8  — Eingenommenes SOL in Presale
    pub presale_start_ts: i64,       // 8  — Startzeitpunkt
    pub presale_end_ts: i64,         // 8  — Endzeitpunkt (IPO-Deadline)
    pub presale_complete: bool,      // 1  — True wenn Presale beendet

    // === AMM / Bonding Curve Phase (aus m8s) ===
    pub virtual_token_reserves: u64, // 8
    pub virtual_sol_reserves: u64,   // 8
    pub real_token_reserves: u64,    // 8
    pub real_sol_reserves: u64,      // 8
    pub token_total_supply: u64,     // 8  — immer 1_000_000_000

    // === Fee Routing ===
    pub creator_revenue_accumulated: u64, // 8 — SOL das Creator aus Fees verdient hat
    //   (50% aller Trading Fees gehen hier rein, genutzt für Dividend-Nachweis)

    // === Status ===
    pub curve_active: bool,          // 1  — True = AMM Phase aktiv
    pub migrated_to_raydium: bool,   // 1  — True = auf Raydium migriert
    pub raydium_pool_id: Option<Pubkey>, // 33 — Nach Migration gesetzt

    // === Misc ===
    pub creator_wallet: Pubkey,      // 32 — Creator's Wallet (für Fee-Splits)
    pub bump: u8,                    // 1
    pub vault_bump: u8,              // 1
}
// Seeds: [b"pool_state", mint.key().as_ref()]
// WICHTIG: Space großzügig berechnen, lieber 50 Bytes mehr als zu wenig
```

### Instructions — Detaillierte Beschreibung

#### `initialize_global` (Admin-only, einmalig)
```rust
// Erstellt GlobalConfig PDA
// Parameter: fee_basis_points: u64, migration_fee_lamports: u64
// Nur einmal deployen, danach update_params für Änderungen
```

#### `initialize_creator` (Admin-only, ERSETZT m8s launch())
```rust
// WICHTIG: Diese Instruction erstellt KEINEN neuen Token.
// Der Token existiert bereits aus dem token-factory Program.
// Diese Instruction:
// 1. Erstellt PoolState PDA
// 2. Liest creator_profile aus token-factory um offered_shares + price zu bekommen
// 3. Setzt Presale-Parameter (start_ts, end_ts vom Admin angegeben)
// 4. presale_complete = false, curve_active = false
// 5. Bewegt offered_shares aus ipo_vault in pool_vault (ATA des PoolState)
// 6. Aktualisiert CreatorProfile.status = IpoActive

// Parameters:
// presale_start_ts: i64  — Unix Timestamp IPO Start
// presale_end_ts: i64    — Unix Timestamp IPO Ende (deadline)

// Accounts:
// - admin: Signer
// - creator_profile: Account<CreatorProfile> (aus token-factory, read-only)
// - pool_state: Account<PoolState> (neu erstellt)
// - mint: Account (Token-2022 Mint, bereits existierend)
// - ipo_vault: ATA (aus token-factory, enthält offered_shares)
// - pool_vault: ATA (neu, PDA: [b"pool_vault", mint])
// - global_config: Account<GlobalConfig>
```

#### `buy_presale` (User, während Presale)
```rust
// Fixed-Price Kauf während IPO Phase
// Voraussetzungen:
//   - pool_state.presale_complete == false
//   - pool_state.curve_active == false  
//   - Clock::unix_timestamp >= pool_state.presale_start_ts
//   - Clock::unix_timestamp <= pool_state.presale_end_ts
//   - pool_state.presale_shares_sold < pool_state.presale_total_shares

// Berechnung:
//   tokens_to_buy: u64  (vom User angegeben)
//   cost = tokens_to_buy * pool_state.presale_price_lamports
//   require!(sol_sent >= cost, ErrorCode::InsufficientPayment)
//   require!(presale_shares_sold + tokens_to_buy <= presale_total_shares, 
//            ErrorCode::ExceedsPresaleAllocation)

// Nach Kauf:
//   pool_state.presale_shares_sold += tokens_to_buy
//   pool_state.presale_sol_raised += cost
//   Transfer: SOL von User → pool_state vault
//   Transfer: tokens_to_buy Shares von pool_vault → User ATA

// Auto-Complete Check (KRITISCH):
//   if presale_shares_sold == presale_total_shares {
//       trigger_presale_complete(ctx)?;  // Interne Funktion
//   }

// Event emittieren:
//   emit!(PresaleBuyEvent { buyer, tokens_to_buy, cost, remaining_shares });
```

#### `end_presale` (AUTOMATISCH oder Admin-Aufruf nach Zeitablauf)
```rust
// Beendet die Presale-Phase und startet Raydium Migration
// KANN aufgerufen werden von:
//   - Jedem (permissionless) wenn presale_end_ts überschritten
//   - Wird auch automatisch von buy_presale() aufgerufen wenn ausverkauft

// Was diese Instruction tut:
// 1. Validierung: entweder Zeit abgelaufen ODER ausverkauft
//    require!(
//        Clock::unix_timestamp > pool_state.presale_end_ts
//        || pool_state.presale_shares_sold == pool_state.presale_total_shares,
//        ErrorCode::PresaleStillActive
//    )
// 2. pool_state.presale_complete = true
// 3. SOL-Verteilung des gesammelten Presale-SOLs:
//    - 97.5% → Creator Wallet
//    - 2.5%  → Platform Treasury
// 4. Raydium Migration triggern (CPI, siehe migrate_to_raydium unten)
// 5. pool_state.curve_active = true (nach Migration)
// 6. pool_state.migrated_to_raydium = true
// 7. Event: emit!(IpoCompletedEvent { mint, sol_raised, shares_sold, raydium_pool })
```

#### `migrate_to_raydium` (Intern, von end_presale aufgerufen)
```rust
// NICHT direkt von extern aufrufbar — nur interner CPI
// Übernimm diesen Code 1:1 aus m8s-lab/pump-fun-smart-contract/programs/pump/src/
// Lies die migrate() Instruction in m8s und kopiere die Raydium CPI Logik

// Was es tut:
// 1. Erstellt Raydium CPMM Pool (via CPI zu Raydium Program)
// 2. Seeded mit:
//    - Alle verbliebenen Tokens aus pool_vault (nicht verkaufte Shares)
//    - Initial Liquidity SOL (aus migration_fee_lamports)
// 3. pool_state.raydium_pool_id = Some(neuer Pool Address)
// 4. Mint Authority revoken (via CPI zu token-factory finalize_token)

// WICHTIG: Raydium Program IDs (Devnet vs. Mainnet unterscheiden!)
// Devnet Raydium CPMM: aus m8s Repo entnehmen
// Mainnet Raydium CPMM: aus m8s Repo entnehmen
```

#### `buy` (AMM Phase, nach Migration — übernehmen aus m8s)
```rust
// ACHTUNG: Nach Raydium-Migration werden Buy/Sell direkt auf Raydium abgewickelt.
// Diese Instruction ist für den Fall dass noch eine interne Curve vorher existiert.
// Prüfe in m8s ob buy() nach Migration noch relevant ist oder direkt zu Raydium geht.
// Implementiere entsprechend.

// Fee-Routing (ÄNDERUNG gegenüber m8s):
// Gesamtfee = sol_in * fee_basis_points / 10_000
// platform_fee = Gesamtfee / 2  → platform_treasury
// creator_fee  = Gesamtfee / 2  → creator_wallet
// pool_state.creator_revenue_accumulated += creator_fee
```

#### `sell` (AMM Phase, analog zu buy)
```rust
// Symmetrisch zu buy(), gleiches Fee-Routing
```

#### `get_spot_price` (View, permissionless)
```rust
// Gibt aktuellen Preis pro Share in Lamports zurück
// Aus Pool Reserves berechnet:
// price = (real_sol_reserves * 1_000_000) / real_token_reserves

pub fn get_spot_price(ctx: Context<GetSpotPrice>) -> Result<u64> {
    let state = &ctx.accounts.pool_state;
    if state.migrated_to_raydium {
        // Nach Migration: Preis aus Raydium Pool lesen (CPI oder Backend)
        // Für V1: Fehler werfen, Backend liest Preis direkt von Raydium
        return err!(ErrorCode::PriceFromRaydiumDirectly);
    }
    let price = state.real_sol_reserves
        .checked_mul(1_000_000)
        .ok_or(ErrorCode::MathOverflow)?
        .checked_div(state.real_token_reserves)
        .ok_or(ErrorCode::DivisionByZero)?;
    Ok(price)
}
```

### Events (alle emittieren für Backend-Indexer)
```rust
// events.rs

#[event]
pub struct PresaleBuyEvent {
    pub buyer: Pubkey,
    pub mint: Pubkey,
    pub tokens_bought: u64,
    pub sol_paid: u64,
    pub remaining_presale_shares: u64,
    pub timestamp: i64,
}

#[event]
pub struct IpoCompletedEvent {
    pub mint: Pubkey,
    pub creator_wallet: Pubkey,
    pub total_sol_raised: u64,
    pub total_shares_sold: u64,
    pub raydium_pool_id: Pubkey,
    pub timestamp: i64,
}

#[event]
pub struct TradeEvent {
    pub trader: Pubkey,
    pub mint: Pubkey,
    pub is_buy: bool,
    pub token_amount: u64,
    pub sol_amount: u64,
    pub price_per_token: u64,
    pub timestamp: i64,
}
```

---

## 8. PROGRAM 3: DIVIDEND DISTRIBUTOR (Fork von saber-hq)

### Vorbereitung
```bash
git clone https://github.com/saber-hq/merkle-distributor /tmp/saber-ref

# Lies zuerst:
# /tmp/saber-ref/programs/merkle-distributor/src/lib.rs
# /tmp/saber-ref/programs/merkle-distributor/src/state.rs (falls separat)
# /tmp/saber-ref/src/sdk.ts  (TypeScript SDK)
# /tmp/saber-ref/tests/      (Test-Patterns)

# Dann: Code in dein dividend-distributor Program kopieren
# und die unten beschriebenen Ergänzungen hinzufügen
```

### Was du aus saber 1:1 übernimmst
```
✅ MerkleDistributor Account Struct (Basis)
✅ ClaimStatus Account Struct
✅ new_distributor() Instruction
✅ claim() Instruction inkl. Merkle Proof Verifikation on-chain
✅ verify_proof() Hilfsfunktion
✅ create_leaf() Hilfsfunktion (wallet + amount → keccak256 Hash)
```

### Ergänzungen zum saber State

```rust
// state.rs — Saber's MerkleDistributor + deine Ergänzungen

#[account]
pub struct DividendDistributor {
    // === Aus saber übernommen ===
    pub mint: Pubkey,              // 32 — Token Mint (USDC Mint)
    pub merkle_root: [u8; 32],    // 32 — Merkle Tree Root
    pub max_total_claim: u64,     // 8  — Maximaler Gesamtbetrag (USDC in Atomic Units)
    pub max_num_nodes: u64,       // 8  — Anzahl der Holder im Snapshot
    pub total_amount_claimed: u64,// 8
    pub num_nodes_claimed: u64,   // 8

    // === Deine Ergänzungen ===
    pub creator_mint: Pubkey,     // 32 — Creator Share Token Mint
    pub creator_wallet: Pubkey,   // 32 — Für reclaim_expired()
    pub claim_start: i64,         // 8  — Ab wann claimen möglich
    pub claim_end: i64,           // 8  — Nach 90 Tagen abgelaufen
    pub round: u8,                // 1  — Quartals-Nummer (1-4)
    pub year: u16,                // 2  — Jahr (z.B. 2025)
    pub period_start: i64,        // 8  — Beginn der Earning-Periode
    pub period_end: i64,          // 8  — Ende der Earning-Periode
    pub verified_revenue_usdc: u64,// 8 — Vom Admin verifiziertes Einkommen
    pub payout_pct: u8,           // 1  — Wie viel % ausgeschüttet (z.B. 10)
    pub is_funded: bool,          // 1  — Hat Creator USDC eingezahlt?
    pub bump: u8,                 // 1
}
// Seeds: [b"dividend_distributor", creator_mint.key().as_ref(), &[round], year.to_le_bytes()]
// WICHTIG: Seeds so wählen dass pro Creator pro Quartal genau 1 Distributor existiert

#[account]
pub struct ClaimStatus {           // Aus saber übernommen
    pub is_claimed: bool,          // 1
    pub claimant: Pubkey,          // 32
    pub claimed_at: i64,           // 8
    pub amount: u64,               // 8
    pub bump: u8,                  // 1
}
// Seeds: [b"claim_status", distributor.key().as_ref(), claimant.key().as_ref()]
```

### Neue Instructions (zusätzlich zu saber's)

#### `fund_distributor` (Creator-only)
```rust
// Creator zahlt den gesamten Dividend-Betrag in USDC ein
// Voraussetzung: distributor.is_funded == false
// Was es tut:
// 1. Validieren: signer == distributor.creator_wallet
// 2. USDC Transfer: Creator ATA → Distributor Vault ATA
//    Amount = distributor.max_total_claim (der volle Betrag)
// 3. distributor.is_funded = true
// 4. distributor.claim_start = Clock::unix_timestamp
// 5. distributor.claim_end = claim_start + (90 * 24 * 60 * 60)  // 90 Tage
```

#### `claim` (Angepasst von saber)
```rust
// Zusätzliche Checks gegenüber saber:
// require!(distributor.is_funded, ErrorCode::DistributorNotFunded)
// require!(Clock::unix_timestamp >= distributor.claim_start, ErrorCode::ClaimNotStarted)
// require!(Clock::unix_timestamp <= distributor.claim_end, ErrorCode::ClaimExpired)
// Rest: Proof Verifikation und USDC Transfer wie in saber
```

#### `reclaim_expired` (Creator-only, fehlt in saber)
```rust
// Holt nicht geclaimte USDC nach Ablauf der 90-Tage-Frist zurück
// Voraussetzungen:
//   Clock::unix_timestamp > distributor.claim_end
//   signer == distributor.creator_wallet
// Was es tut:
//   Restbetrag = distributor.max_total_claim - distributor.total_amount_claimed
//   USDC Transfer: Distributor Vault → Creator ATA
//   Distributor Account schließen (Rent zurück)
```

### USDC Mint Adressen (KRITISCH — nie verwechseln)
```rust
// constants.rs

// Devnet USDC (für Tests):
pub const USDC_MINT_DEVNET: &str = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

// Mainnet USDC (echtes USDC):
pub const USDC_MINT_MAINNET: &str = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

// Im Program: Welches zu verwenden ist, hängt vom Cluster ab.
// Feature-Flag oder Config-Account für Cluster-Auswahl verwenden.
```

### TypeScript Off-Chain (Merkle Service)

```typescript
// backend/src/services/merkleService.ts

import { MerkleTree } from "merkletreejs";     // npm install merkletreejs
import { keccak256 } from "js-sha3";           // npm install js-sha3
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

// KRITISCH: Leaf-Encoding MUSS identisch zur on-chain create_leaf() Funktion sein
// On-chain (Rust): keccak256(wallet_bytes_32 ++ amount_bytes_8_le)
// Off-chain (TS):

function createLeaf(wallet: PublicKey, amount: BN): Buffer {
    const walletBuffer = wallet.toBuffer(); // 32 bytes
    const amountBuffer = Buffer.alloc(8);
    amountBuffer.writeBigUInt64LE(BigInt(amount.toString()));
    const combined = Buffer.concat([walletBuffer, amountBuffer]);
    return Buffer.from(keccak256(combined), "hex");
}

export interface HolderAllocation {
    wallet: PublicKey;
    amount: BN; // USDC in atomic units (6 decimals: 1 USDC = 1_000_000)
}

export function buildMerkleTree(allocations: HolderAllocation[]): {
    tree: MerkleTree;
    root: Buffer;
    proofs: Map<string, Buffer[]>;
} {
    const leaves = allocations.map(a => createLeaf(a.wallet, a.amount));
    const tree = new MerkleTree(leaves, keccak256, { sortPairs: true });
    const root = tree.getRoot();
    
    const proofs = new Map<string, Buffer[]>();
    allocations.forEach((alloc, i) => {
        const proof = tree.getProof(leaves[i]).map(p => p.data);
        proofs.set(alloc.wallet.toString(), proof);
    });
    
    return { tree, root, proofs };
}

// Snapshot: Alle Holder eines Creator-Tokens ermitteln
export async function takeHolderSnapshot(
    connection: Connection,
    creatorMint: PublicKey,
    excludeWallets: PublicKey[] // Creator Treasury ATA ausschließen
): Promise<{ wallet: PublicKey; balance: BN }[]> {
    const accounts = await connection.getParsedProgramAccounts(
        TOKEN_2022_PROGRAM_ID,
        {
            filters: [
                { memcmp: { offset: 0, bytes: creatorMint.toBase58() } }
            ]
        }
    );
    // ... Parsing und Filtering
}

// Dividend Allocation berechnen
export function calculateAllocations(
    snapshots: { wallet: PublicKey; balance: BN }[],
    totalPayoutUsdc: BN,
    excludeWallets: Set<string>
): HolderAllocation[] {
    const eligible = snapshots.filter(s => !excludeWallets.has(s.wallet.toString()));
    const totalShares = eligible.reduce((sum, s) => sum.add(s.balance), new BN(0));
    
    return eligible.map(s => ({
        wallet: s.wallet,
        amount: totalPayoutUsdc.mul(s.balance).div(totalShares)
    }));
}
```

---

## 9. BACKEND — Vollständige Spezifikation

### Setup
```bash
cd backend
npm init -y
npm install fastify @fastify/cors @fastify/jwt @fastify/multipart
npm install @prisma/client prisma
npm install @solana/web3.js @coral-xyz/anchor @solana/spl-token
npm install bullmq ioredis
npm install merkletreejs js-sha3 bn.js
npm install axios dotenv
npm install -D typescript @types/node ts-node nodemon
```

### Prisma Schema (vollständig)

```prisma
// backend/prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model Creator {
  id                    String   @id @default(uuid())
  handle                String   @unique
  walletAddress         String   @unique
  displayName           String
  avatarUrl             String?
  
  // Social Platform Connections
  youtubeChannelId      String?
  twitchUserId          String?
  tiktokUserId          String?
  instagramUserId       String?
  
  // Revenue Verification (Admin verifiziert manuell)
  declaredMonthlyRevenueCents  BigInt?
  revenueVerifiedAt            DateTime?
  revenueVerifiedByAdmin       String?
  revenueProofUrls             String[]
  
  // Token Config
  offeredPct             Int?      // z.B. 20 für 20%
  totalShares            BigInt    @default(1000000000)
  offeredShares          BigInt?
  retainedShares         BigInt?
  
  // On-Chain References
  tokenMint              String?   @unique
  poolStatePda           String?
  raydiumPoolId          String?
  
  // Valuation
  valuationUsd           BigInt?   // Letzter berechneter Wert in USD Cents
  ipoPricePerShareLamports BigInt?
  
  // Status (spiegelt CreatorStatus on-chain wider)
  status                 CreatorStatus @default(PENDING_VERIFICATION)
  
  // IPO Timing
  ipoStartAt             DateTime?
  ipoEndAt               DateTime?
  
  // Relations
  metrics                CreatorMetrics[]
  dividendRounds         DividendRound[]
  
  createdAt              DateTime  @default(now())
  updatedAt              DateTime  @updatedAt
}

enum CreatorStatus {
  PENDING_VERIFICATION
  VERIFIED_READY_FOR_IPO
  IPO_ACTIVE
  LISTED
  SUSPENDED
}

model CreatorMetrics {
  id              String   @id @default(uuid())
  creatorId       String
  creator         Creator  @relation(fields: [creatorId], references: [id])
  snapshotAt      DateTime @default(now())
  
  // Per Platform (speichere alle als separate Rows mit platform field)
  platform        Platform
  subscribers     BigInt
  avgViews        BigInt
  avgLikes        BigInt
  avgComments     BigInt
  engagementRate  Float
  
  // Wachstum
  subscriberGrowthPctLastMonth Float?
  
  // Berechneter Score
  influenceScore  Float?
  
  @@index([creatorId, snapshotAt])
}

enum Platform {
  YOUTUBE
  TWITCH
  TIKTOK
  INSTAGRAM
}

model DividendRound {
  id                    String   @id @default(uuid())
  creatorId             String
  creator               Creator  @relation(fields: [creatorId], references: [id])
  
  quarter               Int      // 1-4
  year                  Int
  periodStart           DateTime
  periodEnd             DateTime
  
  verifiedRevenueUsdc   BigInt?  // Verifiziertes Einkommen in USDC (6 decimals)
  payoutPct             Int?     // Wie viel % der Creator ausschüttet
  totalPayoutUsdc       BigInt?  // Berechneter Gesamtbetrag
  
  // Merkle Tree
  merkleRoot            String?  // Hex
  merkleTreeIpfsCid     String?  // Pinata CID
  
  // On-chain
  distributorPda        String?
  
  status                DividendStatus @default(PENDING)
  snapshotAt            DateTime?
  fundedAt              DateTime?
  claimStartAt          DateTime?
  claimEndAt            DateTime?
  
  claims                DividendClaim[]
  createdAt             DateTime @default(now())
}

enum DividendStatus {
  PENDING          // Noch nicht gestartet
  SNAPSHOT_DONE    // Token Holder Snapshot gemacht
  VERIFIED         // Admin hat Revenue verifiziert
  FUNDED           // Creator hat USDC eingezahlt, Claiming möglich
  CLAIM_EXPIRED    // 90-Tage-Window abgelaufen
}

model DividendClaim {
  id              String        @id @default(uuid())
  roundId         String
  round           DividendRound @relation(fields: [roundId], references: [id])
  
  holderWallet    String
  sharesHeld      BigInt
  claimAmountUsdc BigInt
  merkleProof     Json          // String[]
  
  claimed         Boolean       @default(false)
  claimedAt       DateTime?
  txSignature     String?
  
  @@unique([roundId, holderWallet])
}

model TradeEvent {
  id              String   @id @default(uuid())
  creatorMint     String
  traderWallet    String
  isBuy           Boolean
  tokenAmount     BigInt
  solAmount       BigInt
  pricePerToken   BigInt   // Lamports pro Share
  phase           TradePhase
  txSignature     String   @unique
  slot            BigInt
  timestamp       DateTime
  
  @@index([creatorMint, timestamp])
}

enum TradePhase {
  PRESALE
  BONDING_CURVE
  RAYDIUM
}
```

### Route Definitionen

```typescript
// Alle Routes in backend/src/routes/

// === creators.ts ===
GET    /api/creators              → Alle gelisteten Creator (mit Paginierung)
GET    /api/creators/:handle      → Creator Profil + aktuelle Metriken
POST   /api/creators/register     → Neuer Creator registriert sich (Wallet Auth)
POST   /api/creators/:id/connect-social → OAuth für YouTube/Twitch etc.
GET    /api/creators/:id/valuation → Berechnete Bewertung (für Admin)

// === trading.ts ===
GET    /api/trading/:mint/price   → Aktueller Preis (aus DB/Chain)
GET    /api/trading/:mint/history → Preis-History (OHLCV)
GET    /api/trading/:mint/holders → Top Holder
WebSocket /ws/price/:mint         → Live-Preis Stream

// === dividends.ts ===
GET    /api/dividends/:creatorId         → Alle Dividend Rounds
GET    /api/dividends/:roundId/proof/:wallet → Merkle Proof für Claim
POST   /api/dividends/:roundId/claim     → Claim registrieren (nach on-chain TX)

// === admin.ts (JWT Auth erforderlich) ===
POST   /api/admin/creators/:id/verify    → Revenue verifizieren
POST   /api/admin/creators/:id/set-price → IPO-Preis setzen (ruft on-chain auf)
POST   /api/admin/creators/:id/launch-ipo → IPO starten (ruft on-chain auf)
POST   /api/admin/dividends/:creatorId/start-round → Neue Dividend Runde starten
POST   /api/admin/dividends/:roundId/snapshot → Snapshot triggern
```

### Valuation Service (vollständige Implementierung)

```typescript
// backend/src/services/valuationService.ts

interface ValuationInput {
    // Verifizierte Daten
    monthlyRevenueUsd: number;       // Aus Admin-Verifikation
    activeBrandDeals: number;
    
    // API-Daten (aggregiert über alle Plattformen)
    totalSubscribers: number;
    avgMonthlyViews: number;
    engagementRate: number;          // 0.0 - 1.0
    monthlySubscriberGrowthPct: number;
    platformCount: number;           // 1-5
    viralMomentScore: number;        // 0-100 (basierend auf View-Peaks)
}

export interface ValuationResult {
    totalValuationUsd: number;
    pricePerShareUsd: number;
    ipoPricePerShareLamports: number;
    confidenceScore: number;         // 0-100
    breakdown: {
        revenueValuation: number;
        audienceValuation: number;
        brandValuation: number;
        appliedMultiple: number;
    };
}

export function calculateValuation(
    input: ValuationInput,
    offeredPct: number,              // z.B. 20 für 20%
    solPriceUsd: number             // Aktueller SOL-Preis (von API)
): ValuationResult {
    const annualRevenue = input.monthlyRevenueUsd * 12;
    
    // Revenue Multiple: 5x Basis + Boni
    const growthBonus = Math.min(input.monthlySubscriberGrowthPct / 10, 3.0);
    const engagementBonus = Math.min(input.engagementRate * 10, 2.0);
    const multiple = 5 + growthBonus + engagementBonus;
    const revenueValuation = annualRevenue * multiple;
    
    // Audience Value: $3 pro engaged Subscriber
    const audienceValuation =
        input.totalSubscribers * input.engagementRate * 3.0;
    
    // Brand Pipeline
    const avgBrandDealAnnual = input.monthlyRevenueUsd * 0.4 * 12;
    const brandValuation = input.activeBrandDeals * avgBrandDealAnnual;
    
    // Gewichtung
    const rawValuation =
        revenueValuation * 0.45 +
        audienceValuation * 0.30 +
        brandValuation * 0.25;
    
    // Multipliers
    const diversityMultiplier = 1 + (input.platformCount - 1) * 0.05;
    const viralMultiplier = 1 + (input.viralMomentScore / 100) * 0.30;
    const totalValuationUsd = rawValuation * diversityMultiplier * viralMultiplier;
    
    // Preis pro Share
    const offeredShares = 1_000_000_000 * (offeredPct / 100);
    const marketCapOfOffered = totalValuationUsd * (offeredPct / 100);
    const pricePerShareUsd = marketCapOfOffered / offeredShares;
    
    // In Lamports (1 SOL = 1e9 Lamports)
    const pricePerShareSol = pricePerShareUsd / solPriceUsd;
    const ipoPricePerShareLamports = Math.floor(pricePerShareSol * 1e9);
    
    // Confidence Score
    const confidenceScore = Math.min(
        40 +
        (input.monthlyRevenueUsd > 0 ? 20 : 0) +
        (input.activeBrandDeals > 0 ? 15 : 0) +
        Math.min(input.totalSubscribers / 100_000, 25),
        100
    );
    
    return {
        totalValuationUsd,
        pricePerShareUsd,
        ipoPricePerShareLamports,
        confidenceScore,
        breakdown: {
            revenueValuation,
            audienceValuation,
            brandValuation,
            appliedMultiple: multiple * diversityMultiplier * viralMultiplier,
        }
    };
}
```

### BullMQ Jobs

```typescript
// backend/src/jobs/metricsJob.ts
// Täglich um 03:00 UTC: Alle Creator Social-Metriken updaten
// Cron: "0 3 * * *"
// Für jeden Creator: YouTube API, Twitch API, TikTok API aufrufen
// Neue CreatorMetrics Row in DB schreiben

// backend/src/jobs/snapshotJob.ts
// Quartalsweise: 1. Januar, 1. April, 1. Juli, 1. Oktober, 09:00 UTC
// Cron: "0 9 1 1,4,7,10 *"
// Für jeden Creator mit Status LISTED:
//   1. Token Holder Snapshot via RPC
//   2. Dividend Allokationen berechnen
//   3. Merkle Tree bauen
//   4. Auf IPFS (Pinata) hochladen
//   5. DividendRound in DB mit Status SNAPSHOT_DONE anlegen
//   6. Admin wird benachrichtigt (E-Mail/Webhook)

// backend/src/jobs/priceIndexerJob.ts
// Kontinuierlich: Helius Webhook empfängt on-chain Events
// Parsed PresaleBuyEvent, TradeEvent
// Schreibt in TradeEvent Tabelle
// Aktualisiert Redis-Cache mit aktuellem Preis (für WebSocket Broadcast)
```

---

## 10. FRONTEND — Schlüsselseiten

### Creator Trading Page (wichtigste Seite)

```typescript
// frontend/app/creators/[handle]/page.tsx
// Zeigt:
// 1. Creator Info (Avatar, Stats, Valuation)
// 2. TradingView Chart (Preis-History via WebSocket)
// 3. Buy Panel:
//    - Wenn IPO_ACTIVE: Fixed-Price Kauf (buy_presale instruction)
//    - Wenn LISTED: AMM Kauf (auf Raydium umleiten oder via AMM)
// 4. Sell Panel (nur LISTED)
// 5. IPO Progress Bar (shares_sold / total_presale_shares)
// 6. Holder Table (Top 10 Holder)
// 7. Creator Metrics (Subscriber, Views, Engagement)
```

### IPO Launchpad

```typescript
// frontend/app/ipo/page.tsx
// Zeigt aktive + kommende IPOs
// Countdown-Timer für IPO-Ende
// Progress Bar für Shares-Verkauf
// Klick → /ipo/[handle] → Kauf-Flow
```

### Dividend Claim

```typescript
// frontend/app/creators/[handle]/dividends/page.tsx
// Zeigt alle Dividend Rounds dieses Creators
// Für jede Round:
//   - Status (Funded/Claimbar, Abgelaufen)
//   - Dein Anspruch (Shares gehalten zum Snapshot-Zeitpunkt × Preis)
//   - Claim Button (wenn funded + nicht abgelaufen + nicht geclaimed)
//   - Countdown bis claim_end
// Claim Flow:
//   1. Backend: GET /api/dividends/:roundId/proof/:wallet → Proof holen
//   2. On-chain: claim(amount, proof) Instruction senden
//   3. Backend: POST /api/dividends/:roundId/claim → DB updaten
```

---

## 11. PHASENPLAN — Exakte Reihenfolge (kein Abweichen)

### PHASE 0 — Setup (Woche 1)
```
SCHRITT 1: Repository Setup
  □ git clone https://github.com/m8s-lab/pump-fun-smart-contract /tmp/m8s-ref
  □ git clone https://github.com/saber-hq/merkle-distributor /tmp/saber-ref
  □ Beide Repos vollständig lesen (jede Datei in src/)
  □ mkdir creator-economy && cd creator-economy && git init

SCHRITT 2: Anchor Workspace
  □ anchor init . (Grundstruktur)
  □ Anchor.toml: 3 Programs eintragen (creator-market, token-factory, dividend-distributor)
  □ Cargo.toml workspace einrichten
  □ Programs-Ordner anlegen (Struktur aus Abschnitt 4)

SCHRITT 3: Backend Setup
  □ cd backend && npm init
  □ Alle Packages installieren (Abschnitt 9)
  □ Prisma Schema anlegen + erste Migration: npx prisma migrate dev
  □ docker-compose.yml für PostgreSQL + Redis lokal

SCHRITT 4: Toolchain sicherstellen
  □ rustc --version (>= 1.75)
  □ anchor --version (muss 0.30.1 sein!)
  □ solana --version (>= 1.18)
  □ solana config set --url devnet
  □ solana airdrop 2 (für Devnet Tests)
```

### PHASE 1 — Token Factory Program (Woche 2-3)
```
LESEN: Benjamin-cup programs/pump/src/ für SPL-2022 Syntax

IMPLEMENTIEREN:
  □ state.rs: CreatorProfile Account (Abschnitt 6)
  □ errors.rs: Alle Custom Errors definieren
  □ constants.rs: TOTAL_SUPPLY, Fee-Konstanten
  □ create_creator_token.rs:
    □ SPL Token-2022 Mint erstellen
    □ MetadataPointer Extension
    □ TransferFee Extension (100 bps)
    □ 1.000.000.000 Tokens minten
    □ Split offered/retained
    □ CreatorProfile initialisieren
  □ set_ipo_price.rs (Admin-only)
  □ finalize_token.rs (Mint Authority revoken)
  □ lib.rs: Alle Instructions re-exportieren

TESTEN (tests/token-factory.ts):
  □ Normaler Create-Flow
  □ Transfer Fee wird abgezogen
  □ Double-Initialize schlägt fehl
  □ Wrong Admin schlägt fehl
  □ anchor test → alle grün

DEPLOYEN:
  □ anchor build
  □ anchor keys sync
  □ anchor build (nochmal nach key sync)
  □ anchor deploy --provider.cluster devnet
```

### PHASE 2 — Creator Market Program (Woche 3-7)
```
LESEN (PFLICHT): /tmp/m8s-ref/programs/pump/src/ vollständig

WOCHE 3 — Basis aus m8s kopieren:
  □ m8s State Structs in creator-market/src/state.rs kopieren
  □ Umbenennen: BondingCurve → PoolState, Global → GlobalConfig
  □ Eigene Felder ergänzen (Presale-Felder, Fee-Routing, Events) wie Abschnitt 7
  □ m8s errors.rs übernehmen + eigene ergänzen
  □ m8s constants.rs übernehmen + anpassen
  □ initialize_global.rs aus m8s übernehmen
  □ buy.rs aus m8s übernehmen (Fee-Routing noch nicht ändern)
  □ sell.rs aus m8s übernehmen
  □ Raydium migrate Code aus m8s kopieren → wird intern verwendet
  □ anchor build → muss compilieren

WOCHE 4 — initialize_creator (Hauptänderung):
  □ m8s launch() ENTFERNEN
  □ initialize_creator.rs NEU schreiben (Abschnitt 7)
  □ buy_presale.rs NEU schreiben (Fixed-Price IPO)
  □ end_presale.rs NEU schreiben (Auto-Trigger nach Zeit/Supply)
  □ end_presale ruft intern migrate_to_raydium auf
  □ Tests: Normaler IPO-Kauf, Ausverkauft, Zeit-abgelaufen, Double-Buy
  □ anchor build && anchor test

WOCHE 5 — Fee-Routing + Events:
  □ buy.rs: Dual-Fee-Routing (50% Platform, 50% Creator)
  □ sell.rs: Dual-Fee-Routing
  □ events.rs: Alle Events implementieren (Abschnitt 7)
  □ Tests: Fee-Split korrekt berechnet
  □ anchor build && anchor test

WOCHE 6 — Oracle + Integration:
  □ get_spot_price.rs implementieren
  □ Tests: Korrekte Preisberechnung
  □ Integration Test: Vollständiger Flow
    initialize_creator → buy_presale (bis ausverkauft) → end_presale
    → (Raydium Migration auf Devnet prüfen)
  □ anchor deploy --provider.cluster devnet
  □ CLI-Test mit m8s CLI-Patterns als Vorlage

WOCHE 7 — Raydium Migration validieren:
  □ Devnet TX für Raydium Migration verifizieren
  □ Raydium Pool ID korrekt im PoolState gespeichert?
  □ IpoCompletedEvent korrekt emittiert?
  □ CreatorProfile.status = Listed nach Migration?
  □ Alle Tests grün
```

### PHASE 3 — Dividend Distributor (Woche 7-9)
```
LESEN (PFLICHT): /tmp/saber-ref/ vollständig

WOCHE 7-8 — Fork + Anpassen:
  □ saber-hq Rust Code in dividend-distributor/src/ kopieren
  □ State Struct: saber's Account + eigene Ergänzungen (Abschnitt 8)
  □ new_distributor.rs: Saber's Logik + eigene Parameter
  □ fund_distributor.rs: NEU (Creator zahlt USDC ein)
  □ claim.rs: Saber's Logik + claim_end Check
  □ reclaim_expired.rs: NEU
  □ constants.rs: USDC Mint Adressen (Devnet + Mainnet)
  □ anchor build && anchor test

WOCHE 8-9 — TypeScript Off-Chain:
  □ npm install merkletreejs js-sha3 @saberhq/merkle-distributor bn.js
  □ snapshotService.ts implementieren (Abschnitt 8)
  □ merkleService.ts implementieren (Abschnitt 8)
    KRITISCH: createLeaf() muss 1:1 mit on-chain übereinstimmen!
  □ Test: Leaf-Encoding off-chain vs. on-chain Verifikation
  □ snapshotJob.ts in BullMQ implementieren
  □ Integration Test: Snapshot → Tree → Distributor → Claim
  □ Devnet Deploy + manueller End-to-End Test
```

### PHASE 4 — Backend API (Woche 8-12, parallel zu Phase 3)
```
WOCHE 8-9 — Core:
  □ Fastify App Setup (app.ts)
  □ Solana Connection + Anchor Program Clients (solana.ts)
  □ Wallet Signature Auth Middleware (auth.ts)
  □ Creator Routes: GET/POST (creators.ts)
  □ Admin Routes (admin.ts)

WOCHE 9-10 — Social APIs:
  □ YouTube Data API v3 Integration
  □ Twitch Helix API Integration
  □ TikTok Display API Integration
  □ Instagram Graph API Integration
  □ metricsJob.ts: Alle APIs täglich updaten

WOCHE 10-11 — Valuation + IPO Management:
  □ valuationService.ts (Abschnitt 9)
  □ Admin: Creator verifizieren → set_ipo_price on-chain → IPO starten
  □ priceIndexerJob.ts: Helius Webhooks einrichten
  □ WebSocket Live-Preis (trading.ts)
  □ SOL-Preis von CoinGecko/Jupiter API für Valuation

WOCHE 11-12 — Dividend Backend:
  □ Dividend Routes (dividends.ts)
  □ Proof-Abruf Endpoint
  □ Admin: Snapshot triggern, Revenue verifizieren, Round starten
```

### PHASE 5 — Frontend (Woche 10-14, parallel)
```
WOCHE 10-11:
  □ Next.js + Wallet Adapter Setup
  □ Creator Listing Page
  □ Creator Profil (Metriken Display)

WOCHE 11-12:
  □ Trading Page (Chart + Buy/Sell Panel)
  □ IPO Launchpad (Presale UI)
  □ Portfolio Page

WOCHE 12-13:
  □ Dividend Claim UI
  □ Creator Onboarding Wizard (4 Steps)
  □ Admin Dashboard

WOCHE 13-14:
  □ UI Polish + Mobile Responsive
  □ Error Handling + Loading States
  □ Wallet-Disconnect-Handling
```

### PHASE 6 — Testing + Deploy (Woche 14-17)
```
WOCHE 14-15 — Testing:
  □ Alle Anchor Tests: Edge Cases, Overflow, Account Substitution
  □ Backend: Integration Tests für alle Routes
  □ End-to-End: Kompletter Creator-Lifecycle von Register bis Dividend Claim
  □ Frontend: Manuelle Tests aller User Flows

WOCHE 15-16 — Security:
  □ Anchor Security Checklist durchgehen:
    - Signer-Validierung bei Admin-Instructions
    - PDA Bump Checking
    - Account Constraint Überprüfung
    - Integer Overflow Protection (checked_mul, checked_add überall)
    - Reentrancy (Solana hat kein Reentrancy, aber CPI-Sicherheit prüfen)
  □ Upgrade Authority → Squads Multisig (3-of-5) BEVOR Mainnet

WOCHE 16-17 — Launch:
  □ anchor deploy --provider.cluster mainnet-beta (alle 3 Programs)
  □ 3-5 Beta-Creator onboarden
  □ Erste IPOs
  □ Monitoring: Sentry (Errors) + Grafana (Metrics)
```

---

## 12. KRITISCHE REGELN — NIEMALS ABWEICHEN

```
1. TOTAL_SUPPLY ist immer exakt 1.000.000.000. Niemals mehr, niemals weniger.
   Nicht parameterisierbar. Hardcoded als Konstante.

2. RAYDIUM MIGRATION ist immer automatisch am IPO-Ende.
   Es gibt KEINEN Admin-Button dafür. end_presale() ist permissionless
   und jeder kann es aufrufen wenn die Bedingungen erfüllt sind.

3. SHORT PROGRAM existiert nicht in V1. Nicht bauen, nicht planen.
   Kommt in einer späteren Version.

4. USDC ist die primäre Dividend-Währung (nicht SOL).
   Exakte Mint-Adressen: Abschnitt 8 (Devnet und Mainnet separat!)

5. LEAF-ENCODING für Merkle Tree MUSS off-chain und on-chain identisch sein.
   Immer zuerst testen: create_leaf() on-chain == createLeaf() off-chain.
   Bei Abweichung: alle Claims brechen.

6. ANCHOR VERSION: Exakt 0.30.1. Nicht updaten ohne explizite Anweisung.
   Raydium CPIs sind versionsabhängig.

7. PROGRAM UPGRADES: Immer via Squads Multisig. Nie mit single Keypair deployen
   für Produktions-Deployments.

8. ADMIN-ONLY Constraints: Jede administrative Instruction MUSS prüfen:
   require!(ctx.accounts.admin.key() == ctx.accounts.global_config.admin)
   Keine Ausnahmen.

9. INTEGERS: Immer checked_mul, checked_add, checked_sub, checked_div verwenden.
   Niemals rohe Arithmetik bei Lamports/Token-Mengen.

10. KEINE THIRD-PARTY COMPONENTS im Frontend die private Keys oder Wallet-Daten
    anfassen könnten. Nur @solana/wallet-adapter-* und offizielle Solana-Libraries.
```

---

## 13. ENVIRONMENT VARIABLES

```bash
# backend/.env.example

# Solana
SOLANA_RPC_URL="https://api.devnet.solana.com"  # Devnet
HELIUS_API_KEY="dein-helius-key"
PLATFORM_ADMIN_KEYPAIR="[1,2,3,...]"  # JSON Array des Platform Admin Keypairs
CREATOR_MARKET_PROGRAM_ID="..."
TOKEN_FACTORY_PROGRAM_ID="..."
DIVIDEND_DISTRIBUTOR_PROGRAM_ID="..."
PLATFORM_TREASURY_WALLET="..."

# Database
DATABASE_URL="postgresql://user:password@localhost:5432/creator_economy"
REDIS_URL="redis://localhost:6379"

# Social APIs
YOUTUBE_API_KEY="..."
TWITCH_CLIENT_ID="..."
TWITCH_CLIENT_SECRET="..."
TIKTOK_CLIENT_KEY="..."
INSTAGRAM_APP_ID="..."

# Storage
PINATA_API_KEY="..."
PINATA_API_SECRET="..."
AWS_S3_BUCKET="..."  # Für Revenue-Belege der Creator

# Pricing
COINGECKO_API_KEY="..."  # SOL-Preis für Valuation

# Frontend
NEXT_PUBLIC_SOLANA_RPC="..."
NEXT_PUBLIC_CREATOR_MARKET_PROGRAM_ID="..."
NEXT_PUBLIC_DIVIDEND_DISTRIBUTOR_PROGRAM_ID="..."
NEXT_PUBLIC_USDC_MINT="4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"  # Devnet
```

---

## 14. HÄUFIGE FEHLER UND WIE MAN SIE VERMEIDET

```
FEHLER: "Error: Account does not exist or has no data"
  URSACHE: PDA-Seeds falsch berechnet
  FIX: Seeds in Rust und TypeScript müssen exakt übereinstimmen.
       Immer mit findProgramAddressSync() in TS überprüfen.

FEHLER: "Error: custom program error: 0x1"
  URSACHE: Insufficient Lamports für Rent
  FIX: Account Space großzügig berechnen + 8 Bytes Discriminator nicht vergessen.
       Nutze anchor's space Macro oder berechne manuell + 100 Bytes Buffer.

FEHLER: "Merkle Proof invalid" bei claim()
  URSACHE: Leaf-Encoding unterschiedlich on-chain und off-chain
  FIX: Beide createLeaf() Implementierungen mit gleichen Testdaten verifizieren.
       Der keccak256-Hash muss bytewise identisch sein.

FEHLER: Raydium CPI schlägt fehl
  URSACHE: Falsche Raydium Program IDs (Devnet vs. Mainnet)
  FIX: Aus m8s-ref die korrekten IDs für den jeweiligen Cluster entnehmen.
       Niemals manuell eingeben, immer aus m8s kopieren.

FEHLER: "Error: invalid account data for instruction"
  URSACHE: Account-Typ stimmt nicht überein (z.B. Token statt Token-2022)
  FIX: Bei SPL Token-2022: TOKEN_2022_PROGRAM_ID nicht TOKEN_PROGRAM_ID verwenden.
       Alle ATAs mit dem richtigen Program erstellen.

FEHLER: Transfer Fee wird nicht abgezogen
  URSACHE: transfer_checked statt transfer_checked_with_fee verwendet
  FIX: Für Token-2022 mit TransferFee Extension:
       transfer_fee_checked verwenden, nicht einfaches transfer.

FEHLER: Admin kann Instructions nicht aufrufen
  URSACHE: Admin-Wallet in GlobalConfig stimmt nicht mit Signer überein
  FIX: Bei Tests: anchor.provider.wallet.publicKey als Admin nutzen.
       In Produktion: Squads Multisig Public Key.
```

---

## 15. NÜTZLICHE KOMMANDOS (Referenz)

```bash
# Anchor
anchor build                           # Alle Programs bauen
anchor keys sync                       # Program IDs nach Build synchronisieren
anchor test                            # Tests auf Localnet
anchor deploy --provider.cluster devnet # Auf Devnet deployen

# Solana
solana-keygen new -o keypair.json      # Neues Keypair
solana airdrop 2 --url devnet         # Devnet SOL
solana account <PUBKEY> --url devnet  # Account-Daten ansehen
solana program show <PROGRAM_ID>      # Program-Info

# Prisma
npx prisma migrate dev --name "migration_name"   # Migration erstellen
npx prisma db push                               # Schema pushen (kein Migration-File)
npx prisma studio                               # DB GUI

# BullMQ / Redis
redis-cli                              # Redis CLI

# Nützlich beim Debuggen
anchor idl parse --file target/idl/creator_market.json  # IDL prüfen
solana logs --url devnet | grep <PROGRAM_ID>            # Live Logs
```

---

## 16. REPO-VERWENDUNGS-SCHNELLREFERENZ

```
WENN du an creator-market arbeitest:
  → Lese /tmp/m8s-ref/programs/pump/src/ (Basis)
  → Lese /tmp/saber-ref/ NUR für Konzepte, nicht für creator-market Code

WENN du an token-factory arbeitest:
  → Lese /tmp/benjamin-ref/programs/pump/src/ für SPL-2022 Syntax
  → (Optional) https://spl.solana.com/token-2022 offizielle Docs

WENN du an dividend-distributor arbeitest:
  → Lese /tmp/saber-ref/programs/merkle-distributor/src/ (Basis-Code)
  → Lese /tmp/saber-ref/src/ (TypeScript SDK Patterns)

WENN du die Bonding-Curve-Mathematik nicht verstehst:
  → Lese /tmp/princedotrs-ref/programs/dynamic-bonding-curve/src/utils.rs
  → Das ist eine saubere, gut kommentierte Implementierung

WENN du Backend Services schreibst:
  → Keine externe Code-Basis. Reine Implementierung nach den Spezifikationen
    in Abschnitt 9 dieser Datei.
```

---

*Letzte Aktualisierung: Erstellt als vollständige Source of Truth für das Creator Economy Projekt. Alle Entscheidungen in diesem Dokument sind final und begründet. Frage nach bei Widersprüchen.*
