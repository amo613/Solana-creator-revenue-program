import { PublicKey, SystemProgram } from "@solana/web3.js";
import logger from "../config/logger";
import prisma from "../config/database";
import { getProvider } from "../config/solana";
import { getCreatorMarketProgram, getCreatorMarketV2Program, endPresaleAndActivateAmmV2 } from "../services/solanaService";
import { runMigrateToRaydium, splitLpTokens } from "../services/raydiumMigration";
import { maybeCreateReferralEarning } from "../services/referralService";
import { notify, notifyMany } from "../services/notificationService";

const IPO_MONITOR_INTERVAL_MS = 30_000;

let ipoMonitorTimer: NodeJS.Timeout | null = null;

type PoolStateAccount = {
  presaleEndTs?: any;
  presale_end_ts?: any;
  presaleTotalShares?: any;
  presale_total_shares?: any;
  presaleSharesSold?: any;
  presale_shares_sold?: any;
  presaleComplete?: boolean;
  presale_complete?: boolean;
  migratedToRaydium?: boolean;
  migrated_to_raydium?: boolean;
  ammLive?: boolean;
  amm_live?: boolean;
  raydiumPoolId?: any;
  raydium_pool_id?: any;
  creatorWallet?: any;
  creator_wallet?: any;
};

function asNumber(value: any): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (value && typeof value.toNumber === "function") return value.toNumber();
  return Number(value ?? 0);
}

function asBigInt(value: any): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  if (value && typeof value.toString === "function") return BigInt(value.toString());
  return BigInt(0);
}

/** Run migration for LISTED creators that don't have raydiumPoolId yet (catch-up). */
async function runPendingMigrationsOnce(): Promise<void> {
  const creators = await prisma.creator.findMany({
    where: {
      status: "LISTED",
      tokenMint: { not: null },
      poolStatePda: { not: null },
      raydiumPoolId: null,
      // V2 creators use own AMM — they never get a Raydium pool ID
      marketProgramVersion: { not: "v2" },
    },
  });
  if (creators.length === 0) return;

  const provider = getProvider();
  const marketProgram = getCreatorMarketProgram(provider);

  for (const creator of creators) {
    if (!creator.poolStatePda || !creator.tokenMint) continue;
    const poolStatePda = new PublicKey(creator.poolStatePda);
    try {
      const poolState = (await (marketProgram.account as any).poolState.fetch(
        poolStatePda
      )) as PoolStateAccount;
      const migrated =
        poolState.migratedToRaydium ?? poolState.migrated_to_raydium ?? false;
      if (migrated) {
        const raydiumPoolIdRaw =
          poolState.raydiumPoolId ?? poolState.raydium_pool_id;
        let raydiumPoolId: string | null = null;
        if (raydiumPoolIdRaw) {
          raydiumPoolId =
            typeof raydiumPoolIdRaw === "string"
              ? raydiumPoolIdRaw
              : (raydiumPoolIdRaw as any).toBase58?.() ?? null;
        }
        await prisma.creator.update({
          where: { id: creator.id },
          data: { raydiumPoolId },
        });
        continue;
      }
      const creatorMintPk = new PublicKey(creator.tokenMint);
      const creatorWalletPkCatchUp = new PublicKey(creator.walletAddress);
      await runMigrateToRaydium(
        creatorMintPk,
        poolStatePda,
        marketProgram,
        provider,
        creatorWalletPkCatchUp
      );
      const updated = (await (marketProgram.account as any).poolState.fetch(
        poolStatePda
      )) as PoolStateAccount;
      const rid = updated.raydiumPoolId ?? updated.raydium_pool_id;
      await prisma.creator.update({
        where: { id: creator.id },
        data: {
          raydiumPoolId: rid
            ? typeof rid === "string"
              ? rid
              : (rid as any).toBase58?.()
            : null,
        },
      });
      logger.info("[IpoMonitor] Catch-up migration done for creator %s", creator.id);
    } catch (err: any) {
      logger.error(
        { err },
        "[IpoMonitor] Catch-up migration failed for %s",
        creator.id
      );
    }
  }
}

/**
 * Backfill referral earnings for LISTED creators whose earning was never created. The
 * LISTED-transition hook (below) runs exactly once and swallows failures; since LISTED
 * creators leave the IPO_ACTIVE working set, a transient error there (e.g. a DB drop) loses
 * the earning permanently with no retry (confirmed live for TEST_NO108, KNOWN-ISSUES #14A).
 *
 * Safe to run every tick: `maybeCreateReferralEarning` is idempotent (ReferralEarning
 * .referredCreatorId is @unique → P2002-guarded), so it cannot double-create / double-pay,
 * and it returns false when no row was written. Bounded: only scans wallets that actually
 * have an attribution (a tiny table), only LISTED v2 creators, only within a 7-day catch-up
 * window (a real transient failure heals within a tick — the window just lets the set drain).
 */
async function backfillMissingReferralEarningsOnce(): Promise<void> {
  const attributions = await prisma.referralAttribution.findMany({
    select: { referredWallet: true, createdAt: true },
  });
  if (attributions.length === 0) return;
  const attributedAtByWallet = new Map(attributions.map((a) => [a.referredWallet, a.createdAt]));

  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const candidates = await prisma.creator.findMany({
    where: {
      walletAddress: { in: [...attributedAtByWallet.keys()] },
      status: "LISTED",
      marketProgramVersion: "v2",
      poolStatePda: { not: null },
      ammLiveAt: { gte: cutoff },
    },
    select: { id: true, walletAddress: true, poolStatePda: true, ammLiveAt: true },
  });
  if (candidates.length === 0) return;

  // referredCreatorId is @unique → one earning per creator; skip those that already have one.
  const existing = await prisma.referralEarning.findMany({
    where: { referredCreatorId: { in: candidates.map((c) => c.id) } },
    select: { referredCreatorId: true },
  });
  const haveEarning = new Set(existing.map((e) => e.referredCreatorId));

  const missing = candidates.filter((c) => {
    if (haveEarning.has(c.id)) return false;
    // Mirror maybeCreateReferralEarning's F2 guard here so we don't re-trigger its
    // "retroactive earning" warning every tick for attributions that postdate listing.
    const attributedAt = attributedAtByWallet.get(c.walletAddress);
    if (c.ammLiveAt && attributedAt && attributedAt.getTime() > c.ammLiveAt.getTime()) return false;
    return true;
  });
  if (missing.length === 0) return;

  const provider = getProvider();
  const marketProgram = getCreatorMarketV2Program(provider);

  for (const c of missing) {
    if (!c.poolStatePda) continue;
    try {
      const poolState = (await (marketProgram.account as any).poolState.fetch(
        new PublicKey(c.poolStatePda)
      )) as PoolStateAccount;
      const presaleSolRaised = asBigInt(
        (poolState as any).presaleSolRaised ?? (poolState as any).presale_sol_raised
      );
      const created = await maybeCreateReferralEarning({
        creatorId: c.id,
        creatorWallet: c.walletAddress,
        presaleSolRaised,
        listedAt: c.ammLiveAt ?? undefined,
      });
      if (created) {
        logger.info(
          "[IpoMonitor] Backfilled missing referral earning for creator %s (raised %s lamports)",
          c.id,
          presaleSolRaised.toString()
        );
      }
    } catch (err: any) {
      logger.error({ err }, "[IpoMonitor] Referral earning backfill failed for %s", c.id);
    }
  }
}

async function checkAndEndIposOnce(): Promise<void> {
  const creators = await prisma.creator.findMany({
    where: {
      status: "IPO_ACTIVE",
      poolStatePda: { not: null },
    },
  });

  if (creators.length === 0) {
    await runPendingMigrationsOnce();
    await backfillMissingReferralEarningsOnce();
    return;
  }

  const provider = getProvider();

  // ── V1 treasury config (only needed for V1 creators) ─────────────────────
  const marketProgramV1 = getCreatorMarketProgram(provider);
  const [globalConfigPdaV1] = PublicKey.findProgramAddressSync(
    [Buffer.from("global")],
    marketProgramV1.programId
  );

  let v1PlatformTreasury: PublicKey | null = null;
  let v1RaydiumLiquidityTreasury: PublicKey | null = null;

  const hasV1Creators = creators.some(c => (c as any).marketProgramVersion !== "v2");
  if (hasV1Creators) {
    try {
      const globalConfig = (await (marketProgramV1.account as any).globalConfig.fetch(
        globalConfigPdaV1
      )) as any;
      const ptRaw = globalConfig.platformTreasury ?? globalConfig.platform_treasury;
      const rltRaw = globalConfig.raydiumLiquidityTreasury ?? globalConfig.raydium_liquidity_treasury;
      if (ptRaw) {
        v1PlatformTreasury = new PublicKey(
          typeof ptRaw === "string" ? ptRaw : (ptRaw as any).toBase58()
        );
      }
      if (rltRaw) {
        v1RaydiumLiquidityTreasury = new PublicKey(
          typeof rltRaw === "string" ? rltRaw : (rltRaw as any).toBase58()
        );
      }
    } catch (err: any) {
      logger.error({ err }, "[IpoMonitor] Failed to load V1 GlobalConfig");
    }
  }

  const now = Math.floor(Date.now() / 1000);

  for (const creator of creators) {
    if (!creator.poolStatePda) continue;

    const isV2 = (creator as any).marketProgramVersion === "v2";
    const marketProgram = isV2
      ? getCreatorMarketV2Program(provider)
      : marketProgramV1;

    const poolStatePda = new PublicKey(creator.poolStatePda);

    try {
      const poolState = (await (marketProgram.account as any).poolState.fetch(
        poolStatePda
      )) as PoolStateAccount;

      const presaleEndRaw = poolState.presaleEndTs ?? poolState.presale_end_ts;
      const presaleTotalRaw = poolState.presaleTotalShares ?? poolState.presale_total_shares;
      const presaleSoldRaw = poolState.presaleSharesSold ?? poolState.presale_shares_sold;
      const presaleComplete = poolState.presaleComplete ?? poolState.presale_complete ?? false;
      const ammLive = poolState.ammLive ?? poolState.amm_live ?? false;

      const presaleEndTs = asNumber(presaleEndRaw);
      const presaleTotalShares = asBigInt(presaleTotalRaw);
      const presaleSharesSold = asBigInt(presaleSoldRaw);

      const shouldEndByTime = now > presaleEndTs;
      const shouldEndBySoldOut =
        presaleSharesSold > BigInt(0) &&
        presaleTotalShares > BigInt(0) &&
        presaleSharesSold >= presaleTotalShares;

      // Skip only when fully done, or when not yet time to end
      if ((presaleComplete && ammLive) || (!presaleComplete && !shouldEndByTime && !shouldEndBySoldOut)) {
        continue;
      }

      // ── Soft cap (NEW-IPO.md): a time-expired V2 presale below MIN_RAISE_BPS is a
      // FAILED IPO. Do NOT end/activate — end_presale would now reject it on-chain
      // (PresaleBelowSoftCap) and we'd log that error every 30s. Mark IPO_FAILED so the
      // frontend shows the refund panel and the creator leaves the IPO_ACTIVE working set.
      // MUST mirror MIN_RAISE_BPS in programs/creator-market-v2/src/constants.rs.
      const MIN_RAISE_BPS = 7000n;
      const softCapShares =
        presaleTotalShares > 0n ? (presaleTotalShares * MIN_RAISE_BPS) / 10000n : 0n;
      const belowSoftCap =
        presaleTotalShares > 0n &&
        presaleSharesSold < softCapShares &&
        presaleSharesSold !== presaleTotalShares;

      if (isV2 && !presaleComplete && shouldEndByTime && !shouldEndBySoldOut && belowSoftCap) {
        logger.warn(
          "[IpoMonitor] V2 presale FAILED soft cap for creator %s (sold %s / softCap %s / total %s) → IPO_FAILED",
          creator.id,
          presaleSharesSold.toString(),
          softCapShares.toString(),
          presaleTotalShares.toString()
        );
        await prisma.creator.update({
          where: { id: creator.id },
          data: { status: "IPO_FAILED" },
        });
        notify(creator.walletAddress, "CREATOR_IPO_FAILED", {
          dedupeKey: `ipofailed:${creator.id}`,
          payload: { handle: creator.handle, displayName: creator.displayName },
        }).catch(() => {});

        // Notify every presale buyer that they can claim their refund (money-critical).
        // NB: TradeEvent has NO `type` column — presale buys are phase="PRESALE" + isBuy=true
        // (identical query to badgeJob's EARLY_BACKER). notifyMany chunks to 50 in-flight +
        // allSettled (Resend rate-limits); this branch runs once so batching protects delivery.
        if (creator.tokenMint) {
          try {
            const buyers = await prisma.tradeEvent.findMany({
              where: { creatorMint: creator.tokenMint, phase: "PRESALE", isBuy: true },
              distinct: ["traderWallet"],
              select: { traderWallet: true },
            });
            await notifyMany(
              buyers.map((b) => b.traderWallet),
              "HELD_CREATOR_IPO_FAILED",
              (w) => ({
                dedupeKey: `ipofailed-refund:${creator.id}:${w}`,
                payload: { handle: creator.handle, displayName: creator.displayName },
              })
            );
          } catch (err: any) {
            logger.error({ err }, "[IpoMonitor] refund-notify failed for %s", creator.id);
          }
        }
        continue;
      }

      logger.info(
        "[IpoMonitor] Ending presale for creator %s mint %s poolState %s version %s reason %s",
        creator.id,
        creator.tokenMint,
        creator.poolStatePda,
        isV2 ? "v2" : "v1",
        shouldEndBySoldOut ? "sold_out" : "time_elapsed"
      );

      // ── V2 path: end_presale + activate_amm (own AMM, no Raydium) ────────
      if (isV2) {
        try {
          // IPO-Retain: high-trust creators keep 50% of their 95% share (= 47.5% of raised)
          // in escrow, released 25%/quarter on dividends or swept on default. "none" → 0.
          const presaleSolRaised = asBigInt(
            (poolState as any).presaleSolRaised ?? (poolState as any).presale_sol_raised
          );
          const isHighTrust = (creator as any).retentionTier === "high";
          const retainedLamports = isHighTrust ? (presaleSolRaised * 4750n) / 10000n : 0n;

          const { endTx, activateTx } = await endPresaleAndActivateAmmV2(
            creator.walletAddress,
            creator.poolStatePda,
            retainedLamports
          );
          logger.info(
            "[IpoMonitor] V2 AMM activated for creator %s endTx=%s activateTx=%s retained=%s",
            creator.id,
            endTx,
            activateTx,
            retainedLamports.toString()
          );
          await prisma.creator.update({
            where: { id: creator.id },
            data: {
              status: "LISTED",
              ammLiveAt: new Date(),
              retainedIpoTotalLamports: retainedLamports,
            },
          });
          logger.info("[IpoMonitor] V2 creator %s → LISTED", creator.id);

          notify(creator.walletAddress, "CREATOR_LISTED", {
            dedupeKey: `listed:${creator.id}`,
            payload: { handle: creator.handle, displayName: creator.displayName },
          }).catch(() => {});

          // Referral: create the CLAIMABLE earning if this creator was referred.
          // Non-fatal — never block the LISTED transition. presaleSolRaised is the raw
          // on-chain lamports raised; listedAt=now (F2 guard is a no-op on the live path).
          try {
            await maybeCreateReferralEarning({
              creatorId: creator.id,
              creatorWallet: creator.walletAddress,
              presaleSolRaised,
              listedAt: new Date(),
            });
          } catch (refErr: any) {
            logger.error({ refErr }, "[IpoMonitor] referral earning failed for creator %s", creator.id);
          }
        } catch (err: any) {
          logger.error({ err }, "[IpoMonitor] V2 end+activate failed for creator %s", creator.id);
        }
        continue;
      }

      // ── V1 path: end_presale + migrate_to_raydium ────────────────────────
      if (!v1PlatformTreasury || !v1RaydiumLiquidityTreasury) {
        logger.error("[IpoMonitor] V1 treasuries not loaded, skipping creator %s", creator.id);
        continue;
      }

      const creatorWalletPk = new PublicKey(creator.walletAddress);

      await marketProgramV1.methods
        .endPresale()
        .accounts({
          caller: provider.wallet.publicKey,
          globalConfig: globalConfigPdaV1,
          platformTreasury: v1PlatformTreasury,
          raydiumLiquidityTreasury: v1RaydiumLiquidityTreasury,
          creatorWallet: creatorWalletPk,
          poolState: poolStatePda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      if (!creator.tokenMint) {
        logger.error("[IpoMonitor] Creator has no tokenMint, skipping migration %s", creator.id);
        continue;
      }

      try {
        const creatorMintPk = new PublicKey(creator.tokenMint);
        const migrateTx = await runMigrateToRaydium(
          creatorMintPk,
          poolStatePda,
          marketProgramV1,
          provider,
          creatorWalletPk
        );
        logger.info("[IpoMonitor] Raydium migration tx for creator %s: %s", creator.id, migrateTx);
      } catch (migErr: any) {
        logger.error({ err: migErr }, "[IpoMonitor] Raydium migration failed for creator %s", creator.id);
        continue;
      }

      let raydiumPoolId: string | null = null;
      let migrated = false;

      for (let attempt = 0; attempt < 10; attempt++) {
        const updatedPoolState = (await (marketProgramV1.account as any).poolState.fetch(
          poolStatePda
        )) as PoolStateAccount;

        const raydiumPoolIdRaw = updatedPoolState.raydiumPoolId ?? updatedPoolState.raydium_pool_id;
        const migratedRaw = updatedPoolState.migratedToRaydium ?? updatedPoolState.migrated_to_raydium;
        migrated = typeof migratedRaw === "boolean" ? migratedRaw : Boolean(migratedRaw);

        if (raydiumPoolIdRaw && migrated) {
          raydiumPoolId = typeof raydiumPoolIdRaw === "string"
            ? raydiumPoolIdRaw
            : (raydiumPoolIdRaw as any).toBase58?.() ?? null;
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }

      if (!migrated || !raydiumPoolId) {
        logger.warn(
          "[IpoMonitor] Migration tx sent but PoolState not yet migrated for creator %s",
          creator.id
        );
        continue;
      }

      await prisma.creator.update({
        where: { id: creator.id },
        data: { status: "LISTED", raydiumPoolId },
      });

      logger.info("[IpoMonitor] V1 creator %s → LISTED raydiumPoolId=%s", creator.id, raydiumPoolId);

      try {
        await splitLpTokens(
          new PublicKey(creator.tokenMint),
          creatorWalletPk,
          creator.id,
          provider
        );
      } catch (lpErr: any) {
        logger.error({ err: lpErr }, "[IpoMonitor] LP split failed for creator %s", creator.id);
      }
    } catch (err: any) {
      logger.error({ err }, "[IpoMonitor] Failed to process creator %s", creator.id);
    }
  }

  await runPendingMigrationsOnce();
  await backfillMissingReferralEarningsOnce();
}

export function startIpoMonitorJob() {
  if (ipoMonitorTimer) return;

  // Run once on startup to catch already-ended IPOs
  checkAndEndIposOnce().catch((err) => {
    logger.error(
      { err },
      "[IpoMonitor] Initial IPO scan failed"
    );
  });

  ipoMonitorTimer = setInterval(() => {
    checkAndEndIposOnce().catch((err) => {
      logger.error({ err }, "[IpoMonitor] Periodic IPO scan failed");
    });
  }, IPO_MONITOR_INTERVAL_MS);
}

