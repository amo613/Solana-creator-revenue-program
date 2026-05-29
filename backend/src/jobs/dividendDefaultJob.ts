import { Queue, Worker } from "bullmq";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import logger from "../config/logger";
import { redisConnectionOpts } from "../config/redis";
import prisma from "../config/database";
import { getProvider } from "../config/solana";
import { takeHolderSnapshot } from "../services/snapshotService";
import { buildMerkleTree, calculateAllocations } from "../services/merkleService";
import {
  getCreatorMarketV2Program,
  createDividendDistributor,
  sweepDefaultToDistributor,
  markDistributorFunded,
  burnVestingTranche,
  WSOL_MINT,
} from "../services/solanaService";
import { notify } from "../services/notificationService";

const QUEUE_NAME = "dividend-default";
const GRACE_DAYS = Number(process.env.DIVIDEND_DEFAULT_GRACE_DAYS ?? "10");
const FULL_BURN_AFTER_DEFAULTS = 3;
const CLAIM_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;

const queue = new Queue(QUEUE_NAME, {
  connection: redisConnectionOpts,
  defaultJobOptions: { removeOnComplete: 10, removeOnFail: 20 },
});

/** Reads the live creator_fee_escrow_lamports balance from pool_state. */
async function readFeeEscrowLamports(mint: string): Promise<bigint> {
  const provider = getProvider();
  const program = getCreatorMarketV2Program(provider);
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state_v2"), new PublicKey(mint).toBuffer()],
    program.programId
  );
  const ps = (await (program.account as any).poolState.fetch(poolStatePda)) as any;
  const raw = ps.creatorFeeEscrowLamports ?? ps.creator_fee_escrow_lamports ?? 0;
  return BigInt(raw.toString());
}

async function processOneDefault(roundId: string): Promise<void> {
  const round = await prisma.dividendRound.findUnique({
    where: { id: roundId },
    include: { creator: true },
  });
  if (!round) return;
  const creator = round.creator;
  if (!creator.tokenMint || !creator.vestingAccountPda || !creator.poolStatePda) return;
  if (round.status === "FUNDED" || round.status === "DEFAULTED") return;

  // Anti-double: never default a round whose quarter was actually paid in USDC.
  const funded = await prisma.dividendRound.findFirst({
    where: { creatorId: creator.id, quarter: round.quarter, year: round.year, status: "FUNDED" },
  });
  if (funded) return;

  const feeEscrow = await readFeeEscrowLamports(creator.tokenMint);
  const retainedTranche = (creator.retainedIpoTotalLamports ?? 0n) / 4n;
  const totalPayout = feeEscrow + retainedTranche;

  // Nothing to enforce: no accrued fees AND no retained IPO tranche. Legacy
  // creators from before the escrow feature land here — skip completely so we
  // never burn, never create a distributor, and never mark them DEFAULTED.
  if (totalPayout === 0n) {
    logger.info(
      "[DividendDefault] Skip %s Q%d %d — nothing to enforce (escrow=0, retained=0)",
      creator.handle,
      round.quarter,
      round.year
    );
    return;
  }

  const newConsecutive = (creator.consecutiveDefaults ?? 0) + 1;
  const fullBurn = newConsecutive >= FULL_BURN_AFTER_DEFAULTS;

  // 1. If there is anything to pay, build the wSOL dividend: snapshot → merkle → distributor → sweep → mark.
  let distributorPda: string | null = null;
  let claimStartAt: Date | null = null;
  if (totalPayout > 0n) {
    const creatorMint = new PublicKey(creator.tokenMint);
    const excludeWallets: PublicKey[] = [
      new PublicKey(creator.walletAddress),
      new PublicKey(creator.poolStatePda),
      new PublicKey(creator.vestingAccountPda),
    ];
    const holders = await takeHolderSnapshot(creatorMint, excludeWallets);
    if (holders.length > 0) {
      const allocations = calculateAllocations(
        holders,
        new BN(totalPayout.toString()),
        new Set(excludeWallets.map((w) => w.toBase58()))
      );
      if (allocations.length > 0) {
        const { root, proofs } = buildMerkleTree(allocations);

        for (const alloc of allocations) {
          const walletStr = alloc.wallet.toBase58();
          const holder = holders.find((h) => h.wallet.toBase58() === walletStr);
          const proofHex = (proofs.get(walletStr) || []).map((p) => p.toString("hex"));
          await prisma.dividendClaim.upsert({
            where: { roundId_holderWallet: { roundId: round.id, holderWallet: walletStr } },
            update: {
              sharesHeld: BigInt(holder?.balance.toString() || "0"),
              claimAmountUsdc: BigInt(alloc.amount.toString()), // lamports for SOL rounds
              merkleProof: proofHex,
            },
            create: {
              roundId: round.id,
              holderWallet: walletStr,
              sharesHeld: BigInt(holder?.balance.toString() || "0"),
              claimAmountUsdc: BigInt(alloc.amount.toString()),
              merkleProof: proofHex,
            },
          });
        }

        const dist = await createDividendDistributor({
          creatorMint: creator.tokenMint,
          creatorWallet: creator.walletAddress,
          round: round.quarter,
          year: round.year,
          periodStart: round.periodStart,
          periodEnd: round.periodEnd,
          verifiedRevenueUsdc: 0n,
          payoutPct: 0,
          totalPayoutUsdc: totalPayout, // lamports
          maxNumNodes: allocations.length,
          merkleRootHex: root.toString("hex"),
          mint: WSOL_MINT.toBase58(),
          fundingSource: 1,
        });
        distributorPda = dist.distributorPda;

        await sweepDefaultToDistributor({
          creatorMint: creator.tokenMint,
          round: round.quarter,
          year: round.year,
          trancheLamports: retainedTranche,
        });
        await markDistributorFunded({
          creatorMint: creator.tokenMint,
          round: round.quarter,
          year: round.year,
        });
        claimStartAt = new Date();
      }
    }
  }

  // 2. Burn the vesting tranche — only when a distributor exists. The on-chain
  // burn reads the distributor to confirm the round wasn't paid in USDC, so it
  // can't run without one. No distributor = nothing was swept = nothing to burn.
  // On failure we flag the round so retryFailedBurns() keeps trying — a default
  // must not "complete" without the burn penalty actually landing.
  let burnFailed = false;
  if (distributorPda) {
    try {
      await burnVestingTranche({
        creatorMint: creator.tokenMint,
        vestingAccountPda: creator.vestingAccountPda,
        round: round.quarter,
        year: round.year,
        full: fullBurn,
      });
    } catch (burnErr) {
      burnFailed = true;
      logger.error({ err: burnErr, creatorId: creator.id }, "[DividendDefault] burn failed — flagged for retry");
    }
  }

  // 3. DB: mark the round defaulted (SOL), bump the default counter, reset the streak.
  await prisma.dividendRound.update({
    where: { id: round.id },
    data: {
      status: "DEFAULTED",
      currency: "SOL",
      isDefault: true,
      burnFailed,
      totalPayoutUsdc: totalPayout,
      ...(distributorPda
        ? {
            distributorPda,
            snapshotAt: new Date(),
            fundedAt: new Date(),
            claimStartAt: claimStartAt ?? new Date(),
            claimEndAt: new Date(Date.now() + CLAIM_WINDOW_MS),
          }
        : {}),
    },
  });
  await prisma.creator.update({
    where: { id: creator.id },
    data: { consecutiveDefaults: newConsecutive, lastDefaultAt: new Date(), dividendStreak: 0 },
  });

  notify(creator.walletAddress, "CREATOR_DEFAULTED", {
    dedupeKey: `default:${round.id}`,
    payload: {
      handle: creator.handle,
      displayName: creator.displayName,
      quarter: round.quarter,
      year: round.year,
    },
  }).catch(() => {});

  logger.info(
    "[DividendDefault] Defaulted %s Q%d %d — payout=%s lamports, fullBurn=%s, consecutive=%d",
    creator.handle,
    round.quarter,
    round.year,
    totalPayout.toString(),
    fullBurn,
    newConsecutive
  );
}

/**
 * Send a "you're drifting into default" warning to creators whose round is past
 * periodEnd but still INSIDE the grace window (i.e. not yet eligible for the
 * actual default sweep). DB-only check — does NOT consult on-chain escrow, so it
 * can overshoot for creators with zero enforceable escrow (NOTIFICATIONS-PRIVY-
 * PLAN.md §4.4 note + KNOWN-ISSUES TECH DEBT "Default-burn never fires" entry).
 * Sent anyway — copy is a soft reminder, not a binding promise. Idempotent via
 * NotificationLog (dedupeKey = round.id → exactly one warning per round).
 */
async function notifyDefaultWarnings(): Promise<void> {
  const now = new Date();
  const graceCutoff = new Date(now.getTime() - GRACE_DAYS * 24 * 60 * 60 * 1000);
  // periodEnd in [graceCutoff, now]  ⇔  round is past its quarter but still in the grace window.
  const rounds = await prisma.dividendRound.findMany({
    where: {
      status: { in: ["PENDING", "SNAPSHOT_DONE", "VERIFIED"] },
      periodEnd: { lt: now, gte: graceCutoff },
      creator: {
        status: "LISTED",
        marketProgramVersion: "v2",
        hasVesting: true,
        tokenMint: { not: null },
      },
    },
    select: {
      id: true,
      quarter: true,
      year: true,
      creator: { select: { walletAddress: true, handle: true, displayName: true } },
    },
  });
  if (rounds.length === 0) return;
  for (const r of rounds) {
    notify(r.creator.walletAddress, "CREATOR_DEFAULT_WARNING", {
      dedupeKey: `defaultwarn:${r.id}`,
      payload: {
        handle: r.creator.handle,
        displayName: r.creator.displayName,
        quarter: r.quarter,
        year: r.year,
        graceDays: GRACE_DAYS,
      },
    }).catch(() => {});
  }
}

/**
 * Retries the vesting burn for any defaulted round whose burn failed earlier. Enforcement must
 * land eventually — a transient RPC failure on the burn TX must not let a defaulter keep tokens.
 */
async function retryFailedBurns(): Promise<void> {
  const rounds = await prisma.dividendRound.findMany({
    where: { isDefault: true, burnFailed: true },
    include: { creator: true },
  });
  if (rounds.length === 0) return;
  logger.info("[DividendDefault] Retrying burn for %d round(s)", rounds.length);
  for (const round of rounds) {
    const creator = round.creator;
    if (!creator.tokenMint || !creator.vestingAccountPda) continue;
    try {
      const fullBurn = (creator.consecutiveDefaults ?? 0) >= FULL_BURN_AFTER_DEFAULTS;
      await burnVestingTranche({
        creatorMint: creator.tokenMint,
        vestingAccountPda: creator.vestingAccountPda,
        round: round.quarter,
        year: round.year,
        full: fullBurn,
      });
      await prisma.dividendRound.update({ where: { id: round.id }, data: { burnFailed: false } });
      logger.info("[DividendDefault] Burn retry succeeded for %s Q%d %d", creator.handle, round.quarter, round.year);
    } catch (err: any) {
      const msg = err?.message || String(err);
      // If the burn already landed (its on-chain replay guard rejects a second one), it's done.
      if (/already in use|AccountAlreadyInitialized|already burned/i.test(msg)) {
        await prisma.dividendRound.update({ where: { id: round.id }, data: { burnFailed: false } });
        logger.info("[DividendDefault] Burn already applied for %s Q%d %d — clearing flag", creator.handle, round.quarter, round.year);
      } else {
        logger.error({ err, roundId: round.id }, "[DividendDefault] burn retry still failing");
      }
    }
  }
}

export const dividendDefaultWorker = new Worker(
  QUEUE_NAME,
  async () => {
    const cutoff = new Date(Date.now() - GRACE_DAYS * 24 * 60 * 60 * 1000);
    const rounds = await prisma.dividendRound.findMany({
      where: {
        status: { in: ["PENDING", "SNAPSHOT_DONE", "VERIFIED"] },
        periodEnd: { lt: cutoff },
        creator: {
          status: "LISTED",
          marketProgramVersion: "v2",
          hasVesting: true,
          tokenMint: { not: null },
        },
      },
      select: { id: true },
    });
    if (rounds.length > 0) {
      logger.info("[DividendDefault] Processing %d overdue round(s)", rounds.length);
      for (const r of rounds) {
        try {
          await processOneDefault(r.id);
        } catch (err) {
          logger.error({ err, roundId: r.id }, "[DividendDefault] failed to process round");
        }
      }
    }
    // Retry burns that failed on a prior default (enforcement must land eventually).
    await retryFailedBurns();
    // Send grace-window warning mails to creators drifting toward default.
    await notifyDefaultWarnings();
  },
  { connection: redisConnectionOpts, concurrency: 1 }
);

export async function startDividendDefaultJob(): Promise<void> {
  await queue.add("scan", {}, { repeat: { pattern: "0 */6 * * *" } }); // every 6 hours
  logger.info("[DividendDefault] Job scheduled (every 6h, grace=%dd)", GRACE_DAYS);
}
