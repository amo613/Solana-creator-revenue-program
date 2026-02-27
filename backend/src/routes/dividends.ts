import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";
import { connection, programIds } from "../config/solana";
import { buildClaimInstruction, buildFundDistributorInstruction } from "../services/solanaService";
import { triggerSnapshot } from "../jobs/snapshotJob";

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
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const wallet = req.wallet!;
      const { creatorId, quarter, year, periodStart, periodEnd, payoutPct, declaredRevenueUsdc } = request.body;

      if (!creatorId || quarter == null || year == null || !periodStart || !periodEnd || payoutPct == null || declaredRevenueUsdc == null) {
        return reply.code(400).send({ error: "Missing required fields: creatorId, quarter, year, periodStart, periodEnd, payoutPct, declaredRevenueUsdc" });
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

      const revenue = BigInt(declaredRevenueUsdc);
      const pct = Math.max(0, Math.min(100, payoutPct));
      const totalPayoutUsdc = (revenue * BigInt(pct)) / BigInt(100);

      const round = await prisma.dividendRound.create({
        data: {
          creatorId,
          quarter,
          year,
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

      await triggerSnapshot(roundId);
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
        console.error("[Dividends] buildFundDistributorInstruction failed:", err);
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
    async (request, reply) => {
      const { roundId, wallet } = request.params;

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
      } catch {
        return reply
          .code(400)
          .send({ error: "Could not verify transaction" });
      }

      const updated = await prisma.dividendClaim.update({
        where: { id: claim.id },
        data: {
          claimed: true,
          claimedAt: new Date(),
          txSignature,
        },
      });

      return { success: true, claim: updated };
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
      if (round.status !== "FUNDED") {
        return reply
          .code(400)
          .send({ error: "Dividend round is not funded or not claimable" });
      }
      if (!round.distributorPda) {
        return reply
          .code(400)
          .send({ error: "Distributor PDA not set for this round" });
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
        });
        return { instruction: ix };
      } catch (err: any) {
        console.error("[Dividends] Failed to build claim instruction:", err);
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

      const updated = await prisma.dividendRound.update({
        where: { id: roundId },
        data: {
          status: "FUNDED",
          fundedAt: now,
          claimStartAt,
          claimEndAt,
        },
      });

      return { success: true, round: updated };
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
