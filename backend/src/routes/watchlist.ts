import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";

export async function watchlistRoutes(app: FastifyInstance) {
  // GET /api/watchlist — all watched creators for the authenticated wallet
  app.get(
    "/",
    { preHandler: [requireWalletAuth] },
    async (request: AuthenticatedRequest) => {
      const wallet = request.wallet!;

      const entries = await prisma.watchlistEntry.findMany({
        where: { walletAddress: wallet },
        orderBy: { createdAt: "desc" },
      });

      if (entries.length === 0) return { watchlist: [] };

      const handles = entries.map((e) => e.creatorHandle);
      const creators = await prisma.creator.findMany({
        where: { handle: { in: handles } },
        select: {
          id: true,
          handle: true,
          displayName: true,
          avatarUrl: true,
          status: true,
          offeredPct: true,
          offeredShares: true,
          tokenMint: true,
          ipoPricePerShareLamports: true,
          valuationUsd: true,
          ipoEndAt: true,
          metrics: {
            orderBy: { snapshotAt: "desc" },
            take: 1,
            select: {
              platform: true,
              subscribers: true,
              avgViews: true,
              engagementRate: true,
            },
          },
        },
      });

      // Preserve watchlist order
      const creatorByHandle = new Map(creators.map((c) => [c.handle, c]));
      const orderedCreators = entries
        .map((e) => creatorByHandle.get(e.creatorHandle))
        .filter(Boolean);

      return { watchlist: orderedCreators };
    }
  );

  // POST /api/watchlist/:handle — add creator to watchlist
  app.post<{ Params: { handle: string } }>(
    "/:handle",
    { preHandler: [requireWalletAuth] },
    async (request: AuthenticatedRequest & { params: { handle: string } }, reply) => {
      const wallet = request.wallet!;
      const { handle } = request.params;

      const creator = await prisma.creator.findUnique({
        where: { handle },
        select: { id: true },
      });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });

      await prisma.watchlistEntry.upsert({
        where: { walletAddress_creatorHandle: { walletAddress: wallet, creatorHandle: handle } },
        create: { walletAddress: wallet, creatorHandle: handle },
        update: {},
      });

      return { success: true };
    }
  );

  // DELETE /api/watchlist/:handle — remove creator from watchlist
  app.delete<{ Params: { handle: string } }>(
    "/:handle",
    { preHandler: [requireWalletAuth] },
    async (request: AuthenticatedRequest & { params: { handle: string } }, reply) => {
      const wallet = request.wallet!;
      const { handle } = request.params;

      await prisma.watchlistEntry.deleteMany({
        where: { walletAddress: wallet, creatorHandle: handle },
      });

      return { success: true };
    }
  );
}
