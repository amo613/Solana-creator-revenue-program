# Tokenomics & Vesting Update Plan (Revalidated)

This plan has been revalidated against the current codebase and updated to include missing implementation-critical details.

## Goals
1. Change IPO end split from `97.5 / 2.5` to `95 / 2.5 / 2.5` (Creator / Platform / Raydium SOL treasury).
2. Reserve `5%` of total token supply specifically for Raydium migration liquidity.
3. Split LP ownership `50/50` between platform and creator after migration.
4. Add creator vesting that unlocks `5%` of locked tokens per funded dividend round.

## Current Baseline (Verified)
- `creator-market/end_presale` currently sends presale SOL to creator and platform only (`97.5 / 2.5`).
- `token-factory/create_creator_token` currently mints all retained shares directly to creator treasury ATA.
- `creator-market/migrate_to_raydium` currently migrates only tokens available in pool vault plus payer-provided SOL.
- LP tokens are minted to payer ATA and use the SPL Token program path (`TOKEN_PROGRAM_ID`) in current integration.
- Backend `ipoMonitorJob` calls `endPresale` then `migrateToRaydium`; backend `dividends` route marks rounds as funded but does not unlock vesting.

## Non-Negotiable Safety Requirements
- Any new treasury account must be anchored to an on-chain config account (never trust an arbitrary runtime account).
- Preserve checked arithmetic (`checked_add/sub/mul/div`) for all amount calculations.
- Preserve existing authorization model:
  - `end_presale`: permissionless once conditions are met.
  - `migrate_to_raydium`: admin-only.
- Keep token-program correctness explicit:
  - creator token = Token-2022 path
  - WSOL + LP token path = SPL Token
- Add idempotency guards for all backend post-migration and post-funding side effects.

## 1) IPO SOL Split Update (95 / 2.5 / 2.5)

### Required changes
- In `programs/creator-market/src/constants.rs`:
  - set `PRESALE_CREATOR_SHARE_BPS = 9500`
  - keep platform share at `250`
  - add `PRESALE_RAYDIUM_SHARE_BPS = 250`
- In `programs/creator-market/src/state.rs` (`GlobalConfig`):
  - add `raydium_liquidity_treasury: Pubkey`
- In `programs/creator-market/src/instructions/admin/initialize_global.rs`:
  - initialize the new treasury field
- In `programs/creator-market/src/instructions/admin/update_params.rs`:
  - allow admin rotation of the new treasury field
- In `programs/creator-market/src/instructions/user/end_presale.rs`:
  - add `raydium_liquidity_treasury` account
  - enforce `raydium_liquidity_treasury.key() == global_config.raydium_liquidity_treasury`
  - compute `creator_share`, `platform_share`, `raydium_share`
  - transfer all three shares from pool PDA signer

### Backend alignment
- Update `backend/src/jobs/ipoMonitorJob.ts` account list for `endPresale` to pass the new treasury.
- Ensure backend config includes this pubkey and validates format at startup.

### Acceptance criteria
- `end_presale` distributes exactly `10000 bps`.
- Incorrect treasury account fails with explicit error.
- Existing flow remains permissionless at instruction level.

## 2) 5% Token Reserve for Raydium

### Required changes
- In `programs/token-factory/src/constants.rs`:
  - add `RAYDIUM_RESERVE_BPS: u64 = 500`
- In `programs/token-factory/src/state.rs` (`TokenFactoryConfig`):
  - add `raydium_token_vault_authority` and/or deterministic vault owner design
- In `programs/token-factory/src/instructions/create_creator_token.rs`:
  - compute:
    - `offered_shares = TOTAL_SUPPLY * offered_pct / 100`
    - `raydium_reserve_shares = TOTAL_SUPPLY * 500 / 10000`
    - `retained_shares = TOTAL_SUPPLY - offered_shares - raydium_reserve_shares`
  - mint `retained_shares` to vesting vault (not creator liquid ATA)
  - mint `raydium_reserve_shares` to platform-controlled Raydium reserve vault (Token-2022 ATA)
  - persist reserve amount in profile/state for migration-time verification

### Critical coupling with migration
- Current migration reads tokens only from `pool_token_account` (pool vault).
- Therefore migration must be extended to also source the reserve tokens from reserve vault, or reserve strategy is ineffective.

### Acceptance criteria
- Sum invariant always holds: `offered + retained + reserve = TOTAL_SUPPLY`.
- Reserve tokens are not liquid in creator wallet before migration.

## 3) LP Fee Sharing (50/50 LP Ownership)

### Required changes
- Keep current on-chain migration minting LP to payer first (no protocol break).
- Add backend post-step in `backend/src/services/raydiumMigration.ts`:
  - fetch LP ATA balance after confirmed migration
  - transfer exactly `50%` LP to creator LP ATA
  - use SPL Token transfer path for LP token account handling
- Add idempotency marker in DB to avoid double distribution on retries.

### Safety and operability
- If LP transfer fails, creator must not be marked fully completed for LP split.
- Add retry-safe flow keyed by `(creatorId, migrationTx)` or equivalent unique key.
- Verify creator LP ATA derivation before transfer.

### Acceptance criteria
- Platform and creator each hold 50% of minted LP after successful post-step.
- Re-running the job does not over-transfer LP.

## 4) Dividend-Triggered Vesting (5% per funded round)

### Architecture choice
- Implement vesting in a dedicated Anchor program (`programs/vesting`) to keep responsibilities clean.
- Use PDA vault custody and explicit state machine.

### Vesting state and instructions
- `VestingAccount` fields:
  - `creator`
  - `mint`
  - `vault`
  - `total_locked_amount`
  - `released_amount`
  - `tranche_bps` (default `500`)
  - `released_rounds` (or bitmap/counter)
  - `bump`
- `initialize_vesting`:
  - called from token creation flow
  - sets vault + metadata and receives retained tokens
- `release_dividend_tranche`:
  - callable by authorized backend signer
  - requires unique round identifier
  - enforces one release per funded round
  - clamps final tranche to remaining amount to avoid overflow/over-release

### Backend integration
- In `backend/src/routes/dividends.ts` after funding is verified and DB is moved to `FUNDED`:
  - call vesting release instruction with deterministic round identifier
  - only finalize full success when both funding status update and vesting release are consistent
  - if vesting call fails, keep explicit retry state

### Acceptance criteria
- Each funded round unlocks exactly one tranche.
- Duplicate calls for same round do not release extra tokens.
- Total released never exceeds total locked.

## Migration Flow Changes (Must be specified now)

Because reserve tokens live outside `pool_token_account`, migration must support dual-source creator tokens:
1. transfer unsold tokens from pool vault to payer creator ATA (existing behavior),
2. transfer reserve tokens from reserve vault to payer creator ATA (new behavior),
3. use combined payer creator balance for Raydium initialization.

Without this, the 5% reserve objective is not fulfilled in practice.

## Deployment and Integration Pitfalls (Explicit)

- Devnet/mainnet Raydium IDs must match build feature and backend constants.
- For devnet deployment, creator-market must be built/deployed with `devnet` feature alignment.
- After deploy/upgrade, required config PDAs must be initialized/updated before jobs run.
- Backend IDLs must match deployed programs before job execution.
- Keep `Anchor.toml`, backend constants, and runtime cluster config aligned to same cluster.

## Testing Requirements Before Rollout

- Unit tests:
  - new split math and sum invariants
  - vesting release boundaries and replay protection
- Integration tests:
  - full flow: create token → presale → end presale → migrate → LP split
  - full flow: funded dividend round → vesting release
- Devnet e2e:
  - migration success with reserve + unsold merge
  - retry/idempotency behavior for backend jobs
- Regression:
  - existing presale and migration flows remain functional for legacy creators where possible

## File-Level Change Map

- `programs/creator-market/src/constants.rs`
- `programs/creator-market/src/state.rs`
- `programs/creator-market/src/instructions/admin/initialize_global.rs`
- `programs/creator-market/src/instructions/admin/update_params.rs`
- `programs/creator-market/src/instructions/user/end_presale.rs`
- `programs/creator-market/src/instructions/user/migrate.rs`
- `programs/token-factory/src/constants.rs`
- `programs/token-factory/src/state.rs`
- `programs/token-factory/src/instructions/create_creator_token.rs`
- `backend/src/jobs/ipoMonitorJob.ts`
- `backend/src/services/raydiumMigration.ts`
- `backend/src/routes/dividends.ts`
- `backend/src/config/solana.ts` (or equivalent runtime config source)
- `tests/creator-market.ts`
- `tests/devnet-e2e.ts`
- `tests/token-factory.ts`
- new vesting program + tests

## Implementation Notes

- Do not update code partially across programs/backend; these changes are tightly coupled.
- Roll out in this order:
  1. on-chain state schema + instruction updates,
  2. backend account wiring and idempotent post-steps,
  3. test updates,
  4. deployment config + IDL sync,
  5. staged devnet validation.

## Prioritized Execution Plan (Low-Risk Sequence)

### Phase 1 — Safety-Critical On-Chain Foundation
- Scope:
  - `creator-market`: add Raydium SOL treasury to `GlobalConfig`, update `end_presale` split to `95/2.5/2.5`, keep permissionless trigger.
  - `token-factory`: add 5% reserve math + state fields, route retained tokens to vesting custody design.
  - define vesting program interfaces and account model.
- Why first:
  - these are state/layout and authority fundamentals; everything else depends on them.
- Exit criteria:
  - deterministic split math passes tests,
  - treasury account substitution attempts fail,
  - supply invariant holds on every token creation path.

### Phase 2 — Migration and Liquidity Ownership Path
- Scope:
  - `migrate_to_raydium`: support dual-source token flow (unsold pool tokens + 5% reserve tokens).
  - backend migration service: add post-migration LP 50/50 transfer and retry-safe idempotency.
  - IPO monitor job: wire new end-presale account inputs and LP split state progression.
- Why second:
  - this phase operationalizes tokenomics and prevents reserve/LP logic from being only theoretical.
- Exit criteria:
  - migration succeeds with combined token sources,
  - creator/platform each hold 50% LP after completion,
  - repeated job runs do not double-transfer LP.

### Phase 3 — Dividend-Triggered Vesting Integration
- Scope:
  - implement `initialize_vesting` and `release_dividend_tranche`,
  - integrate funded-dividend backend route to trigger one unlock per funded round,
  - add replay protection keyed by deterministic round identifier.
- Why third:
  - depends on finalized token custody and migration behavior from Phases 1–2.
- Exit criteria:
  - each funded round unlocks exactly one tranche,
  - duplicate trigger for same round releases nothing extra,
  - total released is always bounded by total locked.

### Phase 4 — Hardening, Deploy Alignment, and Devnet Sign-off
- Scope:
  - update/regen IDLs and ensure backend consumes matching versions,
  - align cluster/feature/program IDs across Anchor build and backend constants,
  - run full integration and devnet e2e validation with rollback checks.
- Why fourth:
  - catches cross-system drift before rollout and prevents the known deploy mismatch failures.
- Exit criteria:
  - tests green across updated flows,
  - devnet run confirms end-to-end lifecycle,
  - deployment checklist completed with no config/IDL mismatch.

### Suggested Release Gates
- Gate A (after Phase 1): no backend rollout before on-chain schema/maths are stable.
- Gate B (after Phase 2): no creator onboarding before LP split idempotency is proven.
- Gate C (after Phase 3): no vesting activation before replay protection is verified.
- Gate D (after Phase 4): no production deployment without devnet sign-off evidence.
