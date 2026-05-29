import { FastifyInstance } from "fastify";
import logger from "../config/logger";
import prisma from "../config/database";
import redis from "../config/redis";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";
import { connection, programIds } from "../config/solana";
import { buildClaimInstruction, buildFundDistributorInstruction, releaseVestingTranche, releaseCreatorFunds, WSOL_MINT } from "../services/solanaService";
import { triggerSnapshot } from "../jobs/snapshotJob";
import { publishActivity, publishFeedItem, makeFeedId } from "../services/activityFeed";
import { notifyMany } from "../services/notificationService";

function isValidDateString(s: string): boolean {
  const d = new Date(s);
  return Number.isFinite(d.getTime());
}

function parseNonNegativeBigInt(s: string): bigint | null {
  const trimmed = String(s).trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  try {
    const n = BigInt(trimmed);
    return n >= 0n ? n : null;
  } catch {
    return null;
  }
}

export async function dividendRoutes(app: FastifyInstance) {
  // Helper: wait a bit until the transaction is actually visible on RPC
  async function waitForConfirmedTransaction(
    signature: string,
    maxTries = 12,
    delayMs = 500
  ) {
    for (let i = 0; i < maxTries; i++) {
      const tx = await connection.getTransaction(signature, {
        commitment: "confirmed",
        maxSupportedTransactionVersion: 0,
      });
      if (tx) return tx;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return null;
  }

  // Creator starts a new dividend round (no admin)
  app.post<{
    Body: {
      creatorId: string;
      quarter: number;
      year: number;
      periodStart: string; // ISO date
      periodEnd: string;
      payoutPct: number;
      declaredRevenueUsdc: string; // bigint string, 6 decimals
    };
  }>(
    "/start",
    {
      preHandler: [requireWalletAuth],
      schema: {
        body: {
          type: "object",
          required: ["creatorId", "quarter", "year", "periodStart", "periodEnd", "payoutPct", "declaredRevenueUsdc"],
          properties: {
            creatorId: { type: "string", minLength: 1 },
            quarter: { type: "number", minimum: 1, maximum: 4 },
            year: { type: "number", minimum: 2020, maximum: 2100 },
            periodStart: { type: "string", minLength: 1 },
            periodEnd: { type: "string", minLength: 1 },
            payoutPct: { type: "number", minimum: 0, maximum: 100 },
            declaredRevenueUsdc: { type: "string", minLength: 1 },
          },
        },
      },
    },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const wallet = req.wallet!;
      const { creatorId, quarter, year, periodStart, periodEnd, payoutPct, declaredRevenueUsdc } = request.body;

      if (!creatorId || quarter == null || year == null || !periodStart || !periodEnd || payoutPct == null || declaredRevenueUsdc == null) {
        return reply.code(400).send({ error: "Missing required fields: creatorId, quarter, year, periodStart, periodEnd, payoutPct, declaredRevenueUsdc" });
      }
      if (!isValidDateString(periodStart) || !isValidDateString(periodEnd)) {
        return reply.code(400).send({ error: "Invalid periodStart or periodEnd date" });
      }
      const revenue = parseNonNegativeBigInt(declaredRevenueUsdc);
      if (revenue === null || revenue === 0n) {
        return reply.code(400).send({ error: "declaredRevenueUsdc must be a positive integer (atomic units, 6 decimals)" });
      }
      const q = Math.floor(Number(quarter));
      if (!Number.isFinite(q) || q < 1 || q > 4) {
        return reply.code(400).send({ error: "quarter must be 1, 2, 3, or 4" });
      }
      const y = Math.floor(Number(year));
      if (!Number.isFinite(y) || y < 2020 || y > 2100) {
        return reply.code(400).send({ error: "year must be between 2020 and 2100" });
      }
      const pct = Math.max(0, Math.min(100, Math.floor(Number(payoutPct))));
      if (!Number.isFinite(pct)) {
        return reply.code(400).send({ error: "payoutPct must be a number between 0 and 100" });
      }

      const creator = await prisma.creator.findUnique({
        where: { id: creatorId },
      });
      if (!creator) {
        return reply.code(404).send({ error: "Creator not found" });
      }
      if (creator.walletAddress !== wallet) {
        return reply.code(403).send({ error: "Only the creator can start a dividend round for their profile" });
      }
      if (!creator.tokenMint) {
        return reply.code(400).send({ error: "Creator has no token yet" });
      }

      const totalPayoutUsdc = (revenue * BigInt(pct)) / BigInt(100);

      const round = await prisma.dividendRound.create({
        data: {
          creatorId,
          quarter: q,
          year: y,
          periodStart: new Date(periodStart),
          periodEnd: new Date(periodEnd),
          verifiedRevenueUsdc: revenue,
          payoutPct: pct,
          totalPayoutUsdc,
          status: "PENDING",
        },
      });

      return { success: true, round };
    }
  );

  // Creator triggers snapshot for their round (prepare round → holder snapshot + merkle + new_distributor on-chain)
  app.post<{ Params: { roundId: string } }>(
    "/:roundId/prepare",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { roundId } = request.params;
      const wallet = req.wallet!;

      const round = await prisma.dividendRound.findUnique({
        where: { id: roundId },
        include: { creator: true },
      });
      if (!round) {
        return reply.code(404).send({ error: "Round not found" });
      }
      if (round.creator.walletAddress !== wallet) {
        return reply.code(403).send({ error: "Only the creator can prepare this round" });
      }
      if (round.status !== "PENDING") {
        return reply.code(400).send({ error: "Round is already prepared or funded" });
      }

      // Check if another SNAPSHOT_DONE round already exists for the same creator/quarter/year
      // (the on-chain PDA is derived from mint+quarter+year, so only one can exist)
      const existingDoneRound = await prisma.dividendRound.findFirst({
        where: {
          creatorId: round.creatorId,
          quarter: round.quarter,
          year: round.year,
          status: { in: ["SNAPSHOT_DONE", "FUNDED"] },
          id: { not: roundId },
        },
      });
      if (existingDoneRound) {
        return reply.code(409).send({
          error: `A completed round for Q${round.quarter} ${round.year} already exists. Use that round instead.`,
        });
      }

      const lockKey = `snapshot_lock:${roundId}`;
      const acquired = await redis.set(lockKey, "1", "EX", 300, "NX");
      if (!acquired) {
        return reply.code(409).send({ error: "Snapshot is already in progress for this round. Please wait a few minutes and try again." });
      }

      try {
        await triggerSnapshot(roundId);
      } catch (err) {
        await redis.del(lockKey);
        throw err;
      }
      return { success: true, message: "Snapshot job queued. Round will move to SNAPSHOT_DONE when ready." };
    }
  );

  // Creator gets fund_distributor instruction to sign (then POST /fund with tx signature)
  app.get<{ Params: { roundId: string } }>(
    "/:roundId/fund-ix",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { roundId } = request.params;
      const wallet = req.wallet!;

      const round = await prisma.dividendRound.findUnique({
        where: { id: roundId },
        include: { creator: true },
      });
      if (!round) {
        return reply.code(404).send({ error: "Round not found" });
      }
      if (round.creator.walletAddress !== wallet) {
        return reply.code(403).send({ error: "Only the creator can fund this round" });
      }
      if (round.status !== "SNAPSHOT_DONE") {
        return reply.code(400).send({ error: "Round must be prepared first (SNAPSHOT_DONE)" });
      }
      if (!round.distributorPda) {
        return reply.code(400).send({ error: "Distributor PDA not set" });
      }

      try {
        const instruction = await buildFundDistributorInstruction({
          distributorPda: round.distributorPda,
          creatorWallet: round.creator.walletAddress,
        });
        return { instruction };
      } catch (err: any) {
        logger.error({ err }, "[Dividends] buildFundDistributorInstruction failed");
        return reply.code(500).send({ error: "Failed to build fund instruction" });
      }
    }
  );

  app.get<{ Params: { creatorId: string } }>(
    "/:creatorId",
    async (request, reply) => {
      const { creatorId } = request.params;

      const rounds = await prisma.dividendRound.findMany({
        where: { creatorId },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          quarter: true,
          year: true,
          periodStart: true,
          periodEnd: true,
          verifiedRevenueUsdc: true,
          payoutPct: true,
          totalPayoutUsdc: true,
          status: true,
          currency: true,
          isDefault: true,
          snapshotAt: true,
          fundedAt: true,
          claimStartAt: true,
          claimEndAt: true,
          distributorPda: true,
          createdAt: true,
        },
      });

      return { creatorId, rounds };
    }
  );

  app.get<{ Params: { roundId: string; wallet: string } }>(
    "/:roundId/proof/:wallet",
    { preHandler: [requireWalletAuth] },
    async (request: AuthenticatedRequest & { params: { roundId: string; wallet: string } }, reply) => {
      const { roundId, wallet } = request.params;
      if (request.wallet !== wallet) {
        return reply.code(403).send({ error: "You can only fetch your own proof" });
      }

      const claim = await prisma.dividendClaim.findUnique({
        where: { roundId_holderWallet: { roundId, holderWallet: wallet } },
        include: { round: true },
      });

      if (!claim) {
        return reply
          .code(404)
          .send({ error: "No allocation found for this wallet in this round" });
      }

      return {
        roundId,
        wallet,
        amount: claim.claimAmountUsdc.toString(),
        sharesHeld: claim.sharesHeld.toString(),
        proof: claim.merkleProof,
        claimed: claim.claimed,
        claimedAt: claim.claimedAt,
        distributorPda: claim.round.distributorPda,
      };
    }
  );

  app.post<{
    Params: { roundId: string };
    Body: {
      txSignature: string;
    };
  }>(
    "/:roundId/claim",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { roundId } = request.params;
      const { txSignature } = request.body;
      const wallet = req.wallet!;

      if (!txSignature) {
        return reply.code(400).send({ error: "Missing txSignature" });
      }

      const claim = await prisma.dividendClaim.findUnique({
        where: { roundId_holderWallet: { roundId, holderWallet: wallet } },
      });

      if (!claim) {
        return reply
          .code(404)
          .send({ error: "No allocation found for your wallet" });
      }
      if (claim.claimed) {
        return reply.code(409).send({ error: "Already claimed" });
      }

      try {
        const tx = await waitForConfirmedTransaction(txSignature);

        if (!tx) {
          return reply
            .code(400)
            .send({ error: "Transaction not found or not confirmed" });
        }
        if (tx.meta?.err) {
          return reply
            .code(400)
            .send({ error: "Transaction failed on-chain" });
        }

        const distributorProgramId = programIds.dividendDistributor.toBase58();
        const message: any = tx.transaction.message;
        const accountKeys: any[] =
          message.staticAccountKeys ?? message.accountKeys ?? [];
        const invokesDistributor = accountKeys.some((k: any) => {
          const pk = typeof k === "string" ? k : k?.toBase58?.();
          return pk === distributorProgramId;
        });
        if (!invokesDistributor) {
          return reply.code(400).send({
            error: "Transaction does not invoke the dividend distributor program",
          });
        }
      } catch {
        return reply
          .code(400)
          .send({ error: "Could not verify transaction" });
      }

      const updated = await prisma.dividendClaim.updateMany({
        where: { id: claim.id, claimed: false },
        data: {
          claimed: true,
          claimedAt: new Date(),
          txSignature,
        },
      });

      if (updated.count === 0) {
        return reply.code(409).send({ error: "Already claimed (concurrent request)" });
      }

      const result = await prisma.dividendClaim.findUnique({ where: { id: claim.id } });
      return { success: true, claim: result };
    }
  );

  app.post<{
    Params: { roundId: string };
  }>(
    "/:roundId/claim-ix",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { roundId } = request.params;
      const wallet = req.wallet!;

      const round = await prisma.dividendRound.findUnique({
        where: { id: roundId },
        include: { creator: true },
      });
      if (!round) {
        return reply.code(404).send({ error: "Round not found" });
      }
      // DEFAULTED rounds are funded in wSOL (creator didn't pay) and are claimable
      // exactly like FUNDED ones — the frontend treats both as claimable.
      if (round.status !== "FUNDED" && round.status !== "DEFAULTED") {
        return reply
          .code(400)
          .send({ error: "Dividend round is not funded or not claimable" });
      }
      if (!round.distributorPda) {
        return reply
          .code(400)
          .send({ error: "Distributor PDA not set for this round" });
      }
      const now = new Date();
      if (round.claimStartAt && now < round.claimStartAt) {
        return reply.code(400).send({ error: "Claim period has not started yet" });
      }
      if (round.claimEndAt && now > round.claimEndAt) {
        return reply.code(400).send({ error: "Claim period has ended" });
      }

      const claim = await prisma.dividendClaim.findUnique({
        where: { roundId_holderWallet: { roundId, holderWallet: wallet } },
      });
      if (!claim) {
        return reply
          .code(404)
          .send({ error: "No allocation found for your wallet" });
      }
      if (claim.claimed) {
        return reply.code(409).send({ error: "Already claimed" });
      }

      const amount = claim.claimAmountUsdc;
      const proofHex = (claim.merkleProof as string[]) || [];

      try {
        const ix = await buildClaimInstruction({
          distributorPda: round.distributorPda,
          claimant: wallet,
          amount,
          proofHex,
          // Default (creator-didn't-pay) rounds pay out in wSOL, not USDC.
          mint: round.currency === "SOL" ? WSOL_MINT.toBase58() : undefined,
        });
        return { instruction: ix };
      } catch (err: any) {
        logger.error({ err }, "[Dividends] Failed to build claim instruction");
        return reply
          .code(500)
          .send({ error: "Failed to build claim instruction" });
      }
    }
  );

  app.post<{
    Params: { roundId: string };
    Body: {
      txSignature: string;
    };
  }>(
    "/:roundId/fund",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { roundId } = request.params;
      const { txSignature } = request.body;
      const wallet = req.wallet!;

      if (!txSignature) {
        return reply.code(400).send({ error: "Missing txSignature" });
      }

      const round = await prisma.dividendRound.findUnique({
        where: { id: roundId },
        include: { creator: true },
      });
      if (!round) {
        return reply.code(404).send({ error: "Round not found" });
      }
      if (!round.distributorPda) {
        return reply
          .code(400)
          .send({ error: "Distributor PDA not set for this round" });
      }
      if (round.status !== "SNAPSHOT_DONE") {
        return reply
          .code(400)
          .send({ error: "Round is not ready to be funded" });
      }
      if (round.creator.walletAddress !== wallet) {
        return reply.code(403).send({ error: "Not your creator round" });
      }

      try {
        const tx = await waitForConfirmedTransaction(txSignature);

        if (!tx) {
          return reply
            .code(400)
            .send({ error: "Transaction not found or not confirmed" });
        }
        if (tx.meta?.err) {
          return reply
            .code(400)
            .send({ error: "Transaction failed on-chain" });
        }

        const programId = programIds.dividendDistributor.toBase58();
        const message: any = tx.transaction.message;
        const accountKeys: any[] =
          message.staticAccountKeys ??
          message.accountKeys ??
          [];
        const hasDistributorProgram = accountKeys.some((k: any) => {
          const pk =
            typeof k === "string"
              ? k
              : k?.toBase58?.();
          return pk === programId;
        });

        if (!hasDistributorProgram) {
          return reply.code(400).send({
            error: "Transaction does not invoke the dividend distributor program",
          });
        }
      } catch {
        return reply
          .code(400)
          .send({ error: "Could not verify funding transaction" });
      }

      const now = new Date();
      const claimStartAt = now;
      const claimEndAt = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

      const fundResult = await prisma.dividendRound.updateMany({
        where: { id: roundId, status: "SNAPSHOT_DONE" },
        data: {
          status: "FUNDED",
          fundedAt: now,
          claimStartAt,
          claimEndAt,
        },
      });

      if (fundResult.count === 0) {
        return reply.code(409).send({ error: "Round was already funded (concurrent request)" });
      }

      const updated = await prisma.dividendRound.findUnique({ where: { id: roundId }, include: { creator: true } });

      // Trigger vesting tranche release for creators with active vesting
      if (updated?.creator.hasVesting && updated.creator.vestingAccountPda && updated.creator.tokenMint) {
        try {
          await releaseVestingTranche({
            creatorWallet: updated.creator.walletAddress,
            creatorMint: updated.creator.tokenMint,
            vestingAccountPda: updated.creator.vestingAccountPda,
            round: updated.quarter,
            year: updated.year,
          });
        } catch (vestingErr: any) {
          logger.error({ err: vestingErr }, "[Dividends] Vesting tranche release failed for creator %s round Q%d %d", updated.creator.id, updated.quarter, updated.year);
          await prisma.creator.update({
            where: { id: updated.creator.id },
            data: { vestingReleaseFailed: true },
          });
        }

        // A2: release the creator's accrued fee escrow + one IPO-retention tranche on a paid round.
        try {
          const trancheLamports = (updated.creator.retainedIpoTotalLamports ?? 0n) / 4n;
          await releaseCreatorFunds({
            creatorWallet: updated.creator.walletAddress,
            creatorMint: updated.creator.tokenMint,
            round: updated.quarter,
            year: updated.year,
            trancheLamports,
          });
        } catch (releaseErr: any) {
          logger.error({ err: releaseErr }, "[Dividends] releaseCreatorFunds failed for creator %s round Q%d %d", updated.creator.id, updated.quarter, updated.year);
          await prisma.creator.update({
            where: { id: updated.creator.id },
            data: { creatorFundsReleaseFailed: true },
          });
        }
      }

      // Trust signal: a paid round bumps the dividend streak and resets the default counter.
      if (updated) {
        await prisma.creator
          .update({
            where: { id: updated.creator.id },
            data: { dividendStreak: { increment: 1 }, consecutiveDefaults: 0 },
          })
          .catch(() => {});
      }

      // Broadcast to live activity feed
      if (updated) {
        const revenueUsdc = Number(updated.verifiedRevenueUsdc ?? 0n) / 1e6;
        const divTs = Date.now();
        publishActivity({
          type: "DIVIDEND_FUNDED",
          handle: updated.creator.handle,
          label: `@${updated.creator.handle}`,
          detail: `Q${updated.quarter} ${updated.year} dividend funded · $${revenueUsdc.toLocaleString(undefined, { maximumFractionDigits: 0 })} USDC`,
          timestamp: divTs,
        }).catch(() => { });

        publishFeedItem({
          id: makeFeedId(),
          type: "DIVIDEND_FUNDED",
          timestamp: divTs,
          creatorHandle: updated.creator.handle,
          creatorAvatarUrl: updated.creator.avatarUrl ?? null,
          creatorMint: updated.creator.tokenMint ?? null,
          payload: {
            quarter: updated.quarter,
            year: updated.year,
            totalPayoutUsdc: updated.totalPayoutUsdc?.toString() ?? null,
            revenueUsdc: revenueUsdc.toFixed(2),
          },
        }).catch(() => { });

        // Notify holders that their share of the dividend is claimable. Claims
        // exist from snapshot time (see snapshotJob upsert), so they're already
        // in the DB by the time we hit FUNDED. Fire-and-forget, batched in 50s.
        prisma.dividendClaim
          .findMany({
            where: { roundId: updated.id },
            select: { holderWallet: true },
          })
          .then((claims) => {
            const wallets = claims.map((c) => c.holderWallet);
            return notifyMany(wallets, "DIVIDEND_CLAIMABLE", () => ({
              dedupeKey: `divclaim:${updated.id}`,
              payload: {
                handle: updated.creator.handle,
                displayName: updated.creator.displayName,
                quarter: updated.quarter,
                year: updated.year,
              },
            }));
          })
          .catch((err) => logger.error({ err, roundId: updated.id }, "[Dividends] DIVIDEND_CLAIMABLE fan-out failed"));
      }

      return { success: true, round: updated };
    }
  );

  // Dividend calendar: returns all dividend rounds for creators the wallet has traded.
  // Accepts ?wallet=ADDRESS (primary, DB-only) or ?mints=m1,m2 (legacy fallback).
  app.get<{ Querystring: { wallet?: string; mints?: string } }>(
    "/calendar",
    async (request) => {
      const { wallet: walletAddr, mints } = request.query;

      let mintList: string[] = [];

      if (walletAddr) {
        // DB-only: find all creator mints this wallet has ever bought via TradeEvent
        const trades = await prisma.tradeEvent.findMany({
          where: { traderWallet: walletAddr, isBuy: true },
          select: { creatorMint: true },
          distinct: ["creatorMint"],
        });
        mintList = trades.map((t) => t.creatorMint).filter(Boolean);
      } else if (mints) {
        mintList = mints.split(",").map((m) => m.trim()).filter(Boolean);
      }

      if (mintList.length === 0) return { rounds: [] };

      const creators = await prisma.creator.findMany({
        where: { tokenMint: { in: mintList } },
        select: { id: true, handle: true, displayName: true, avatarUrl: true, tokenMint: true },
      });

      if (creators.length === 0) return { rounds: [] };

      const creatorIds = creators.map((c) => c.id);
      const creatorMap = new Map(creators.map((c) => [c.id, c]));

      const rounds = await prisma.dividendRound.findMany({
        where: { creatorId: { in: creatorIds } },
        orderBy: { periodStart: "desc" },
        select: {
          id: true,
          creatorId: true,
          quarter: true,
          year: true,
          periodStart: true,
          periodEnd: true,
          claimStartAt: true,
          claimEndAt: true,
          status: true,
          totalPayoutUsdc: true,
          verifiedRevenueUsdc: true,
          payoutPct: true,
          fundedAt: true,
        },
      });

      return {
        rounds: rounds.map((r) => {
          const c = creatorMap.get(r.creatorId);
          return {
            ...r,
            totalPayoutUsdc: r.totalPayoutUsdc?.toString() ?? null,
            verifiedRevenueUsdc: r.verifiedRevenueUsdc?.toString() ?? null,
            creatorHandle: c?.handle ?? null,
            creatorDisplayName: c?.displayName ?? null,
            creatorAvatarUrl: c?.avatarUrl ?? null,
          };
        }),
      };
    }
  );

  app.get<{ Params: { roundId: string } }>(
    "/:roundId/stats",
    async (request, reply) => {
      const { roundId } = request.params;

      const round = await prisma.dividendRound.findUnique({
        where: { id: roundId },
      });
      if (!round) {
        return reply.code(404).send({ error: "Round not found" });
      }

      const [totalClaims, claimedCount] = await Promise.all([
        prisma.dividendClaim.count({ where: { roundId } }),
        prisma.dividendClaim.count({ where: { roundId, claimed: true } }),
      ]);

      const claimedAmountResult = await prisma.dividendClaim.aggregate({
        where: { roundId, claimed: true },
        _sum: { claimAmountUsdc: true },
      });

      return {
        roundId,
        totalHolders: totalClaims,
        claimed: claimedCount,
        unclaimed: totalClaims - claimedCount,
        totalPayoutUsdc: round.totalPayoutUsdc?.toString() || "0",
        claimedAmountUsdc:
          claimedAmountResult._sum.claimAmountUsdc?.toString() || "0",
        status: round.status,
      };
    }
  );
}
