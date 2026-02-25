import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";
import { connection } from "../config/solana";

export async function dividendRoutes(app: FastifyInstance) {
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
        const tx = await connection.getTransaction(txSignature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        });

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
