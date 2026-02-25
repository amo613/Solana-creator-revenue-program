import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";
import { calculateValuation, ValuationResult } from "../services/valuationService";
import { getPresignedUploadUrl } from "../config/r2";
import axios from "axios";
import { TOKEN_DECIMALS } from "../constants";

export async function creatorRoutes(app: FastifyInstance) {
  app.get<{
    Querystring: { page?: string; limit?: string; status?: string };
  }>("/", async (request) => {
    const pageRaw = parseInt(request.query.page ?? "1", 10);
    const limitRaw = parseInt(request.query.limit ?? "20", 10);
    const page = Number.isNaN(pageRaw) || pageRaw < 1 ? 1 : pageRaw;
    const limit = Number.isNaN(limitRaw) || limitRaw <= 0
      ? 20
      : Math.min(limitRaw, 100);
    const offset = (page - 1) * limit;
    const status = request.query.status;

    const where = status
      ? { status: status as "PENDING_VERIFICATION" | "VERIFIED_READY_FOR_IPO" | "IPO_ACTIVE" | "LISTED" | "SUSPENDED" }
      : { status: { in: ["LISTED" as const, "IPO_ACTIVE" as const] } };

    const [creators, total] = await Promise.all([
      prisma.creator.findMany({
        where,
        skip: offset,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          metrics: {
            orderBy: { snapshotAt: "desc" },
            take: 1,
          },
        },
      }),
      prisma.creator.count({ where }),
    ]);

    const mints = creators
      .filter((c) => c.tokenMint && c.status === "IPO_ACTIVE")
      .map((c) => c.tokenMint!);
    let presaleByMint = new Map<string, number>();
    if (mints.length > 0) {
      const rows = await prisma.tradeEvent.groupBy({
        by: ["creatorMint"],
        where: {
          creatorMint: { in: mints },
          phase: "PRESALE",
          isBuy: true,
        },
        _sum: { tokenAmount: true },
      });
      for (const r of rows) {
        const sum = r._sum.tokenAmount ?? 0n;
        const num = Number(sum);
        const sold =
          num >= 1e9 ? num / 10 ** TOKEN_DECIMALS : num;
        presaleByMint.set(r.creatorMint, sold);
      }
    }

    const creatorsWithProgress = creators.map((c) => {
      if (c.tokenMint && c.status === "IPO_ACTIVE") {
        const sold = presaleByMint.get(c.tokenMint) ?? 0;
        const offered =
          c.offeredShares != null && c.offeredShares !== 0n
            ? Number(c.offeredShares)
            : null;
        const progressPct =
          offered != null && offered > 0
            ? Math.min(100, (sold / offered) * 100)
            : 0;
        return { ...c, presaleSharesSold: sold, presaleProgressPct: progressPct };
      }
      return { ...c, presaleSharesSold: null, presaleProgressPct: null };
    });

    return {
      creators: creatorsWithProgress,
      total,
      page,
      pages: Math.ceil(total / limit),
    };
  });

  app.get<{ Params: { mint: string } }>(
    "/by-mint/:mint",
    async (request, reply) => {
      const { mint } = request.params;

      const creator = await prisma.creator.findUnique({
        where: { tokenMint: mint },
        select: {
          id: true,
          handle: true,
          displayName: true,
          tokenMint: true,
          status: true,
          raydiumPoolId: true,
        },
      });

      if (!creator) {
        return reply.code(404).send({ error: "Creator not found for this token" });
      }

      return creator;
    }
  );

  app.get<{ Params: { handle: string } }>(
    "/:handle",
    async (request, reply) => {
      const { handle } = request.params;

      const creator = await prisma.creator.findUnique({
        where: { handle },
        include: {
          metrics: {
            orderBy: { snapshotAt: "desc" },
            take: 4,
          },
          dividendRounds: {
            orderBy: { createdAt: "desc" },
            take: 4,
          },
        },
      });

      if (!creator) {
        return reply.code(404).send({ error: "Creator not found" });
      }

      return creator;
    }
  );

  app.post<{
    Body: {
      handle: string;
      displayName: string;
      offeredPct: number;
    };
  }>("/register", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const wallet = req.wallet!;
    const { handle, displayName, offeredPct } = request.body;

    if (!handle || !displayName || !offeredPct) {
      return reply.code(400).send({ error: "Missing required fields" });
    }

    if (offeredPct < 5 || offeredPct > 50) {
      return reply
        .code(400)
        .send({ error: "offeredPct must be between 5 and 50" });
    }

    const existing = await prisma.creator.findFirst({
      where: { OR: [{ handle }, { walletAddress: wallet }] },
    });
    if (existing) {
      return reply
        .code(409)
        .send({ error: "Handle or wallet already registered" });
    }

    const totalShares = BigInt(1_000_000_000);
    const offeredShares = (totalShares * BigInt(offeredPct)) / BigInt(100);
    const retainedShares = totalShares - offeredShares;

    const creator = await prisma.creator.create({
      data: {
        handle,
        displayName,
        walletAddress: wallet,
        offeredPct,
        totalShares,
        offeredShares,
        retainedShares,
        status: "PENDING_VERIFICATION",
      },
    });

    return reply.code(201).send(creator);
  });

  app.post<{
    Params: { id: string };
    Body: {
      platform: "YOUTUBE" | "TWITCH" | "TIKTOK" | "INSTAGRAM";
      platformUserId: string;
    };
  }>(
    "/:id/connect-social",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const { platform, platformUserId } = request.body;

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) {
        return reply.code(404).send({ error: "Creator not found" });
      }
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const updateField: Record<string, string> = {
        YOUTUBE: "youtubeChannelId",
        TWITCH: "twitchUserId",
        TIKTOK: "tiktokUserId",
        INSTAGRAM: "instagramUserId",
      };

      const field = updateField[platform];
      if (!field) {
        return reply.code(400).send({ error: "Invalid platform" });
      }

      const updated = await prisma.creator.update({
        where: { id },
        data: { [field]: platformUserId },
      });

      return updated;
    }
  );

  app.get<{ Params: { id: string } }>(
    "/:id/valuation",
    async (request, reply) => {
      const { id } = request.params;

      const creator = await prisma.creator.findUnique({
        where: { id },
        include: {
          metrics: {
            orderBy: { snapshotAt: "desc" },
            take: 1,
          },
        },
      });

      if (!creator) {
        return reply.code(404).send({ error: "Creator not found" });
      }
      if (!creator.offeredPct) {
        return reply
          .code(400)
          .send({ error: "Creator has not set offeredPct" });
      }

      let solPriceUsd = 150;
      try {
        const resp = await axios.get(
          "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd"
        );
        solPriceUsd = resp.data.solana.usd;
      } catch {
        // fallback to default
      }

      const latestMetrics = creator.metrics[0];

      const valuation = calculateValuation(
        {
          monthlyRevenueUsd: creator.declaredMonthlyRevenueCents
            ? Number(creator.declaredMonthlyRevenueCents) / 100
            : 0,
          activeBrandDeals: 0,
          totalSubscribers: latestMetrics
            ? Number(latestMetrics.subscribers)
            : 0,
          avgMonthlyViews: latestMetrics
            ? Number(latestMetrics.avgViews)
            : 0,
          engagementRate: latestMetrics?.engagementRate || 0,
          monthlySubscriberGrowthPct:
            latestMetrics?.subscriberGrowthPctLastMonth || 0,
          platformCount: [
            creator.youtubeChannelId,
            creator.twitchUserId,
            creator.tiktokUserId,
            creator.instagramUserId,
          ].filter(Boolean).length || 1,
          viralMomentScore: 0,
        },
        creator.offeredPct,
        solPriceUsd
      );

      return { creatorId: id, solPriceUsd, valuation };
    }
  );

  app.post<{
    Params: { id: string };
    Body: {
      declaredMonthlyRevenueCents: number;
    };
  }>(
    "/:id/revenue",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const { declaredMonthlyRevenueCents } = request.body;

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) {
        return reply.code(404).send({ error: "Creator not found" });
      }
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const updated = await prisma.creator.update({
        where: { id },
        data: {
          declaredMonthlyRevenueCents: BigInt(declaredMonthlyRevenueCents),
        },
      });

      return updated;
    }
  );

  app.get<{ Params: { id: string } }>(
    "/:id/upload-url",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) {
        return reply.code(404).send({ error: "Creator not found" });
      }
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const key = `revenue-proofs/${id}/${Date.now()}.pdf`;
      const uploadUrl = await getPresignedUploadUrl(key, "application/pdf");

      return { uploadUrl, key };
    }
  );
}
