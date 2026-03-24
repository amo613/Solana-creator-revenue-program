import { PublicKey } from "@solana/web3.js";
import logger from "../config/logger";
import prisma from "../config/database";
import { connection, programIds } from "../config/solana";
import { TOKEN_DECIMALS } from "../constants";
import { publishActivity, publishWhaleActivity, publishFeedItem, makeFeedId, checkMilestone, WHALE_THRESHOLD_LAMPORTS } from "./activityFeed";
import { checkPriceAlerts } from "./alertService";

// Raydium CPMM devnet — vault authority PDA is the owner of all pool token vaults
const RAYDIUM_CPMM_PROGRAM_ID = new PublicKey("CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW");
const RAYDIUM_VAULT_AUTHORITY = PublicKey.findProgramAddressSync(
  [Buffer.from("vault_and_lp_mint_auth_seed")],
  RAYDIUM_CPMM_PROGRAM_ID
)[0].toBase58();

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

interface CreatorInfo {
  id: string;
  handle: string;
  tokenMint: string;
  walletAddress: string;
  poolStatePda: string | null;
  raydiumPoolId: string | null;
  status: string;
  marketProgramVersion: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// State
// ─────────────────────────────────────────────────────────────────────────────

/** creator-market program-wide subscription (covers presale/bonding-curve trades) */
let creatorMarketSubId: number | null = null;

/** creator-market-v2 program-wide subscription (covers V2 presale + own-AMM trades) */
let creatorMarketV2SubId: number | null = null;

/** Raydium-pool-specific subscriptions: raydiumPoolId → subscriptionId */
const raydiumPoolSubs = new Map<string, number>();

/** Re-subscribe timers */
let creatorMarketResubTimer: ReturnType<typeof setInterval> | null = null;
let poolDiscoveryTimer: ReturnType<typeof setInterval> | null = null;

const RESUBSCRIBE_INTERVAL_MS = 10 * 60 * 1000; // re-subscribe every 10 min (survive silent drops)
const POOL_DISCOVERY_INTERVAL_MS = 60 * 1000;    // check for newly-listed creators every 60s

// ─────────────────────────────────────────────────────────────────────────────
// Parsing helpers (shared between both log handlers)
// ─────────────────────────────────────────────────────────────────────────────

async function processSignatureForCreator(
  signature: string,
  creator: CreatorInfo
): Promise<void> {
  // Deduplicate
  const existing = await prisma.tradeEvent.findUnique({
    where: { txSignature: signature },
    select: { txSignature: true },
  });
  if (existing) return;

  const tx = await connection.getParsedTransaction(signature, {
    maxSupportedTransactionVersion: 0,
    commitment: "confirmed",
  });
  if (!tx || !tx.meta || tx.meta.err) return;

  const mint = creator.tokenMint;
  const preTokenBalances = tx.meta.preTokenBalances || [];
  const postTokenBalances = tx.meta.postTokenBalances || [];

  // Build owner → balance change map for this creator's mint
  const tokenBalanceChanges = new Map<string, { pre: bigint; post: bigint }>();
  for (const b of preTokenBalances) {
    if (b.mint === mint && b.owner) {
      const cur = tokenBalanceChanges.get(b.owner) ?? { pre: 0n, post: 0n };
      cur.pre += BigInt(b.uiTokenAmount.amount || "0");
      tokenBalanceChanges.set(b.owner, cur);
    }
  }
  for (const b of postTokenBalances) {
    if (b.mint === mint && b.owner) {
      const cur = tokenBalanceChanges.get(b.owner) ?? { pre: 0n, post: 0n };
      cur.post += BigInt(b.uiTokenAmount.amount || "0");
      tokenBalanceChanges.set(b.owner, cur);
    }
  }
  if (tokenBalanceChanges.size === 0) return;

  const accountKeys = tx.transaction.message.accountKeys.map((k) =>
    k.pubkey.toBase58()
  );

  // Internal addresses to skip (pools, vaults, Raydium vault authority)
  const internalAddrs = new Set<string>();
  if (creator.poolStatePda) internalAddrs.add(creator.poolStatePda);
  if (creator.raydiumPoolId) internalAddrs.add(creator.raydiumPoolId);
  internalAddrs.add(RAYDIUM_VAULT_AUTHORITY); // owner of all Raydium vault token accounts

  // Pick the candidate with the largest absolute change (that isn't a pool/vault)
  let bestOwner: string | null = null;
  let bestDiff = 0n;

  for (const [owner, change] of tokenBalanceChanges) {
    if (internalAddrs.has(owner)) continue;
    const diff = change.post - change.pre;
    const abs = diff > 0n ? diff : -diff;
    if (abs === 0n) continue;
    if (abs > bestDiff) { bestDiff = abs; bestOwner = owner; }
  }
  if (!bestOwner || bestDiff === 0n) return;

  const change = tokenBalanceChanges.get(bestOwner)!;
  const isBuy = change.post > change.pre;
  const tokenAmountRaw = isBuy ? change.post - change.pre : change.pre - change.post;

  // SOL change for this owner
  const accountIndex = accountKeys.findIndex((k) => k === bestOwner);
  let solAmountRaw = 0;
  if (accountIndex !== -1) {
    const preSol = tx.meta.preBalances[accountIndex];
    const postSol = tx.meta.postBalances[accountIndex];
    let diffLamports = Math.abs(preSol - postSol);
    if (accountIndex === 0) diffLamports = Math.max(0, diffLamports - (tx.meta.fee ?? 0));
    solAmountRaw = diffLamports;
  }
  if (solAmountRaw === 0 && !(!isBuy)) return; // sells can have 0 SOL in simple cases

  const solAmount = BigInt(solAmountRaw);
  const decimalsMultiplier = 10 ** TOKEN_DECIMALS;
  let pricePerToken = 0n;
  if (tokenAmountRaw > 0n) {
    pricePerToken = (solAmount * BigInt(decimalsMultiplier)) / tokenAmountRaw;
  }

  const phase = creator.status === "IPO_ACTIVE"
    ? "PRESALE"
    : creator.marketProgramVersion === "v2"
    ? "BONDING_CURVE"
    : "RAYDIUM";

  try {
    await prisma.tradeEvent.upsert({
      where: { txSignature: signature },
      create: {
        creatorMint: mint,
        traderWallet: bestOwner,
        isBuy,
        tokenAmount: tokenAmountRaw,
        solAmount,
        pricePerToken,
        phase,
        txSignature: signature,
        slot: BigInt(tx.slot ?? 0),
        timestamp: tx.blockTime != null ? new Date(tx.blockTime * 1000) : new Date(),
      },
      update: {},
    });
  } catch (e: any) {
    // P2002 = unique constraint — Helius webhook already wrote this tx, skip silently
    if (e?.code === "P2002") return;
    throw e;
  }

  // Event-based price alert check (second source: RPC subscription)
  if (pricePerToken > 0n) {
    checkPriceAlerts(mint, pricePerToken).catch(() => {});
  }

  // Publish to live activity feed
  const solAmt = Number(solAmount) / 1e9;
  const tokens = Number(tokenAmountRaw);
  await publishActivity({
    type: isBuy ? (phase === "PRESALE" ? "PRESALE_BUY" : "BUY") : "SELL",
    handle: creator.handle,
    label: `@${creator.handle}`,
    detail: isBuy
      ? `+${tokens.toLocaleString()} shares · ${solAmt.toFixed(3)} SOL`
      : `-${tokens.toLocaleString()} shares · ${solAmt.toFixed(3)} SOL`,
    timestamp: Date.now(),
  });

  // Whale Watch: publish if trade exceeds threshold
  if (solAmount >= WHALE_THRESHOLD_LAMPORTS) {
    const creatorData = await prisma.creator.findUnique({
      where: { id: creator.id },
      select: { avatarUrl: true, offeredShares: true },
    });
    const offeredShares = Number(creatorData?.offeredShares ?? 1_000_000_000);
    const holdingPct = offeredShares > 0
      ? (Number(tokenAmountRaw) / offeredShares) * 100
      : 0;
    const whaleTimestamp = Date.now();
    publishWhaleActivity({
      type: "WHALE_TRADE",
      traderWallet: bestOwner,
      creatorHandle: creator.handle,
      creatorAvatarUrl: creatorData?.avatarUrl ?? null,
      creatorMint: mint,
      isBuy,
      tokenAmount: tokenAmountRaw.toString(),
      solAmount: solAmount.toString(),
      pricePerToken: pricePerToken.toString(),
      holdingPct: Math.round(holdingPct * 100) / 100,
      timestamp: whaleTimestamp,
      txSignature: signature,
    }).catch(() => {});

    // Also publish to unified Live Feed
    publishFeedItem({
      id: makeFeedId(),
      type: "WHALE_TRADE",
      timestamp: whaleTimestamp,
      creatorHandle: creator.handle,
      creatorAvatarUrl: creatorData?.avatarUrl ?? null,
      creatorMint: mint,
      payload: {
        traderWallet: bestOwner,
        isBuy,
        tokenAmount: tokenAmountRaw.toString(),
        solAmount: solAmount.toString(),
        pricePerToken: pricePerToken.toString(),
        holdingPct: Math.round(holdingPct * 100) / 100,
        txSignature: signature,
      },
    }).catch(() => {});
  }

  // Milestone check: did holder count cross a threshold?
  try {
    // Count current holders (net positive token balance from trade events)
    const holderRows = await prisma.$queryRaw<{ cnt: bigint }[]>`
      SELECT COUNT(*) as cnt FROM (
        SELECT "traderWallet",
               SUM(CASE WHEN "isBuy" THEN "tokenAmount" ELSE -"tokenAmount" END) as net
        FROM "TradeEvent"
        WHERE "creatorMint" = ${mint}
        GROUP BY "traderWallet"
        HAVING SUM(CASE WHEN "isBuy" THEN "tokenAmount" ELSE -"tokenAmount" END) > 0
      ) AS holders
    `;
    const newCount = Number(holderRows[0]?.cnt ?? 0);
    // Quick estimate of previous count (before this trade)
    const prevCount = isBuy ? newCount - 1 : newCount + 1;
    const milestone = checkMilestone(Math.max(0, prevCount), newCount);
    if (milestone) {
      const creatorData = await prisma.creator.findFirst({
        where: { tokenMint: mint },
        select: { avatarUrl: true },
      });
      publishFeedItem({
        id: makeFeedId(),
        type: "MILESTONE_HIT",
        timestamp: Date.now(),
        creatorHandle: creator.handle,
        creatorAvatarUrl: creatorData?.avatarUrl ?? null,
        creatorMint: mint,
        payload: {
          milestoneType: "holders",
          label: `Reached ${milestone} holders`,
          detail: `${newCount} unique buyers`,
        },
      }).catch(() => {});
    }
  } catch { /* milestone check is best-effort */ }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Creator-market program subscription (presale / bonding-curve trades)
// ─────────────────────────────────────────────────────────────────────────────

async function subscribeCreatorMarketLogs(): Promise<void> {
  if (creatorMarketSubId != null) {
    try { await connection.removeOnLogsListener(creatorMarketSubId); } catch { /* ignore */ }
    creatorMarketSubId = null;
  }

  creatorMarketSubId = connection.onLogs(
    programIds.creatorMarket,
    async (logs) => {
      if (logs.err) return;
      const sig = logs.signature;
      try {
        // Fetch the parsed tx to identify which mints were touched
        const tx = await connection.getParsedTransaction(sig, {
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed",
        });
        if (!tx || !tx.meta || tx.meta.err) return;

        // Collect all unique mints from token balance changes
        const mints = new Set<string>();
        for (const b of [...(tx.meta.preTokenBalances || []), ...(tx.meta.postTokenBalances || [])]) {
          if (b.mint) mints.add(b.mint);
        }
        if (mints.size === 0) return;

        // Only query creators whose token mint was actually touched in this tx
        const creators = await prisma.creator.findMany({
          where: {
            tokenMint: { in: [...mints] },
            status: { in: ["IPO_ACTIVE", "LISTED"] },
          },
          select: {
            id: true, handle: true, tokenMint: true,
            walletAddress: true, poolStatePda: true, raydiumPoolId: true,
            status: true, marketProgramVersion: true,
          },
        });

        for (const creator of creators) {
          await processSignatureForCreator(sig, creator as CreatorInfo).catch((err) =>
            logger.error({ err, sig }, "[TradeSubscriptions] creator-market parse error")
          );
        }
      } catch (err) {
        logger.error({ err, sig }, "[TradeSubscriptions] creator-market handler error");
      }
    },
    "confirmed"
  );
}


// ─────────────────────────────────────────────────────────────────────────────
// 2. Creator-market-v2 program subscription (V2 presale + own-AMM trades)
// ─────────────────────────────────────────────────────────────────────────────

async function subscribeCreatorMarketV2Logs(): Promise<void> {
  if (!programIds.creatorMarketV2) return; // not configured, skip

  if (creatorMarketV2SubId != null) {
    try { await connection.removeOnLogsListener(creatorMarketV2SubId); } catch { /* ignore */ }
    creatorMarketV2SubId = null;
  }

  creatorMarketV2SubId = connection.onLogs(
    programIds.creatorMarketV2,
    async (logs) => {
      if (logs.err) return;
      const sig = logs.signature;
      try {
        const tx = await connection.getParsedTransaction(sig, {
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed",
        });
        if (!tx || !tx.meta || tx.meta.err) return;

        const mints = new Set<string>();
        for (const b of [...(tx.meta.preTokenBalances || []), ...(tx.meta.postTokenBalances || [])]) {
          if (b.mint) mints.add(b.mint);
        }
        if (mints.size === 0) return;

        const creators = await prisma.creator.findMany({
          where: {
            tokenMint: { in: [...mints] },
            status: { in: ["IPO_ACTIVE", "LISTED"] },
          },
          select: {
            id: true, handle: true, tokenMint: true,
            walletAddress: true, poolStatePda: true, raydiumPoolId: true,
            status: true, marketProgramVersion: true,
          },
        });

        for (const creator of creators) {
          await processSignatureForCreator(sig, creator as CreatorInfo).catch((err) =>
            logger.error({ err, sig }, "[TradeSubscriptions] creator-market-v2 parse error")
          );
        }
      } catch (err) {
        logger.error({ err, sig }, "[TradeSubscriptions] creator-market-v2 handler error");
      }
    },
    "confirmed"
  );
  logger.info("[TradeSubscriptions] Subscribed to creator-market-v2 program logs");
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Per-Raydium-pool subscriptions (LISTED creators, real-time Raydium swaps)
// ─────────────────────────────────────────────────────────────────────────────

async function subscribeRaydiumPool(creator: CreatorInfo): Promise<void> {
  if (!creator.raydiumPoolId) return;
  const poolId = creator.raydiumPoolId;
  if (raydiumPoolSubs.has(poolId)) return; // already subscribed

  let poolPubkey: PublicKey;
  try {
    poolPubkey = new PublicKey(poolId);
  } catch {
    logger.warn(`[TradeSubscriptions] Invalid Raydium pool ID for ${creator.handle}: ${poolId}`);
    return;
  }

  const subId = connection.onLogs(
    poolPubkey,
    async (logs) => {
      if (logs.err) return;
      const sig = logs.signature;
      try {
        await processSignatureForCreator(sig, creator);
      } catch (err) {
        logger.error({ err, sig, pool: poolId }, "[TradeSubscriptions] Raydium pool parse error");
      }
    },
    "confirmed"
  );

  raydiumPoolSubs.set(poolId, subId);
  logger.info(`[TradeSubscriptions] Subscribed to Raydium pool ${poolId} (@${creator.handle})`);
}

async function unsubscribeRaydiumPool(raydiumPoolId: string): Promise<void> {
  const subId = raydiumPoolSubs.get(raydiumPoolId);
  if (subId == null) return;
  try { await connection.removeOnLogsListener(subId); } catch { /* ignore */ }
  raydiumPoolSubs.delete(raydiumPoolId);
}

/** Sync subscriptions with the DB — add new pools, remove stale ones. */
async function syncRaydiumPoolSubscriptions(): Promise<void> {
  const listed = await prisma.creator.findMany({
    where: { status: "LISTED", raydiumPoolId: { not: null }, tokenMint: { not: null } },
    select: {
      id: true, handle: true, tokenMint: true,
      walletAddress: true, poolStatePda: true, raydiumPoolId: true, status: true,
    },
  });

  const activePoolIds = new Set(listed.map((c) => c.raydiumPoolId!));

  // Subscribe to any new pools
  for (const creator of listed) {
    await subscribeRaydiumPool(creator as CreatorInfo).catch((err) =>
      logger.error({ err }, `[TradeSubscriptions] Failed to subscribe pool for @${creator.handle}`)
    );
  }

  // Unsubscribe from pools that are no longer active
  for (const poolId of raydiumPoolSubs.keys()) {
    if (!activePoolIds.has(poolId)) {
      await unsubscribeRaydiumPool(poolId);
      logger.info(`[TradeSubscriptions] Unsubscribed stale Raydium pool ${poolId}`);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Public entry point
// ─────────────────────────────────────────────────────────────────────────────

export function startTradeSubscriptions(): void {
  // 1. Creator-market V1 program (presale / bonding-curve)
  subscribeCreatorMarketLogs().catch((err) =>
    logger.error({ err }, "[TradeSubscriptions] Failed to start creator-market subscription")
  );

  // 2. Creator-market V2 program (V2 presale + own-AMM)
  subscribeCreatorMarketV2Logs().catch((err) =>
    logger.error({ err }, "[TradeSubscriptions] Failed to start creator-market-v2 subscription")
  );

  // Re-subscribe every 10 min to survive silent RPC WS drops
  if (creatorMarketResubTimer) clearInterval(creatorMarketResubTimer);
  creatorMarketResubTimer = setInterval(() => {
    subscribeCreatorMarketLogs().catch((err) =>
      logger.error({ err }, "[TradeSubscriptions] Failed to resubscribe creator-market")
    );
    subscribeCreatorMarketV2Logs().catch((err) =>
      logger.error({ err }, "[TradeSubscriptions] Failed to resubscribe creator-market-v2")
    );
    // Also re-subscribe all Raydium pools on the same cadence
    for (const [poolId, subId] of raydiumPoolSubs) {
      connection.removeOnLogsListener(subId).catch(() => { });
      raydiumPoolSubs.delete(poolId);
    }
    syncRaydiumPoolSubscriptions().catch((err) =>
      logger.error({ err }, "[TradeSubscriptions] Failed to resubscribe Raydium pools")
    );
  }, RESUBSCRIBE_INTERVAL_MS);

  // 2. Raydium pools — initial sync + periodic discovery for new creators
  syncRaydiumPoolSubscriptions().catch((err) =>
    logger.error({ err }, "[TradeSubscriptions] Failed initial Raydium pool sync")
  );

  if (poolDiscoveryTimer) clearInterval(poolDiscoveryTimer);
  poolDiscoveryTimer = setInterval(() => {
    syncRaydiumPoolSubscriptions().catch((err) =>
      logger.error({ err }, "[TradeSubscriptions] Raydium pool discovery error")
    );
  }, POOL_DISCOVERY_INTERVAL_MS);

  logger.info("[TradeSubscriptions] Started (creator-market + Raydium pool WS subscriptions)");
}
