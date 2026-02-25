import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import { requireAdmin, AuthenticatedRequest } from "../middleware/auth";
import { calculateValuation } from "../services/valuationService";
import {
  createCreatorToken,
  setIpoPrice,
  launchIpo,
} from "../services/solanaService";
import axios from "axios";

export async function adminRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAdmin);

  app.get<{
    Querystring: { page?: string; limit?: string };
  }>("/creators", async (request) => {
    const page = parseInt(request.query.page || "1", 10);
    const limit = Math.min(parseInt(request.query.limit || "100", 10), 100);
    const offset = (page - 1) * limit;

    const [creators, total] = await Promise.all([
      prisma.creator.findMany({
        where: {},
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
      prisma.creator.count(),
    ]);

    return { creators, total, page, pages: Math.ceil(total / limit) };
  });

  app.post<{
    Params: { id: string };
    Body: {
      verifiedRevenueCents: number;
      notes?: string;
    };
  }>("/creators/:id/verify", async (request, reply) => {
    const { id } = request.params;
    const { verifiedRevenueCents, notes } = request.body;
    const req = request as AuthenticatedRequest;

    const creator = await prisma.creator.findUnique({ where: { id } });
    if (!creator) {
      return reply.code(404).send({ error: "Creator not found" });
    }

    const updated = await prisma.creator.update({
      where: { id },
      data: {
        declaredMonthlyRevenueCents: BigInt(verifiedRevenueCents),
        revenueVerifiedAt: new Date(),
        revenueVerifiedByAdmin: req.wallet,
        status: "REVENUE_VERIFIED",
      },
    });

    return { success: true, creator: updated };
  });

  app.post<{
    Params: { id: string };
    Body: {
      handle: string;
      symbol: string;
    };
  }>("/creators/:id/create-token", async (request, reply) => {
    const { id } = request.params;
    const { handle, symbol } = request.body;

    const creator = await prisma.creator.findUnique({ where: { id } });
    if (!creator) {
      return reply.code(404).send({ error: "Creator not found" });
    }
    if (creator.tokenMint) {
      return reply.code(409).send({ error: "Token already created" });
    }
    if (!creator.offeredPct) {
      return reply.code(400).send({ error: "offeredPct not set" });
    }

    try {
      console.log(
        "[Admin] Creating token for creator:",
        id,
        "handle:",
        handle,
        "symbol:",
        symbol
      );
      const result = await createCreatorToken(
        creator.walletAddress,
        handle,
        symbol,
        creator.offeredPct!
      );
      console.log("[Admin] Token created, mint:", result.mint);

      const updated = await prisma.creator.update({
        where: { id },
        data: {
          tokenMint: result.mint,
        },
      });

      return { success: true, mint: result.mint, creator: updated };
    } catch (err: any) {
      const details = err.message || String(err);
      const logs = err.logs ?? (Array.isArray(err.logs) ? err.logs : undefined);
      if (logs?.length) console.error("[Admin] Create token logs:", logs);
      console.error("[Admin] Token creation failed:", err);
      return reply.code(500).send({
        error: "Token creation failed",
        details,
        ...(logs?.length && { logs }),
      });
    }
  });

  app.post<{
    Params: { id: string };
  }>("/creators/:id/set-price", async (request, reply) => {
    const { id } = request.params;

    const creator = await prisma.creator.findUnique({
      where: { id },
      include: {
        metrics: { orderBy: { snapshotAt: "desc" }, take: 1 },
      },
    });
    if (!creator) {
      return reply.code(404).send({ error: "Creator not found" });
    }
    if (!creator.tokenMint) {
      return reply.code(400).send({ error: "Token not created yet" });
    }
    if (!creator.offeredPct) {
      return reply.code(400).send({ error: "offeredPct not set" });
    }

    let solPriceUsd = 150;
    try {
      const resp = await axios.get(
        "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd"
      );
      solPriceUsd = resp.data.solana.usd;
    } catch {
      // fallback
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
        avgMonthlyViews: latestMetrics ? Number(latestMetrics.avgViews) : 0,
        engagementRate: latestMetrics?.engagementRate || 0,
        monthlySubscriberGrowthPct:
          latestMetrics?.subscriberGrowthPctLastMonth || 0,
        platformCount:
          [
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

    try {
      await setIpoPrice(
        creator.walletAddress,
        BigInt(valuation.ipoPricePerShareLamports)
      );

      const updated = await prisma.creator.update({
        where: { id },
        data: {
          valuationUsd: BigInt(Math.floor(valuation.totalValuationUsd * 100)),
          ipoPricePerShareLamports: BigInt(valuation.ipoPricePerShareLamports),
          status: "VERIFIED_READY_FOR_IPO",
        },
      });

      return {
        success: true,
        valuation,
        creator: updated,
      };
    } catch (err: any) {
      const details = err.message || String(err);
      const logs = err.logs ?? (Array.isArray(err.logs) ? err.logs : undefined);
      if (logs?.length) console.error("[Admin] Set price logs:", logs);
      return reply.code(500).send({
        error: "Set IPO price failed",
        details,
        ...(logs?.length && { logs }),
      });
    }
  });

  app.post<{
    Params: { id: string };
    Body: {
      durationSeconds: number;
    };
  }>("/creators/:id/launch-ipo", async (request, reply) => {
    const { id } = request.params;
    const { durationSeconds } = request.body;

    const creator = await prisma.creator.findUnique({ where: { id } });
    if (!creator) {
      return reply.code(404).send({ error: "Creator not found" });
    }
    if (creator.status !== "VERIFIED_READY_FOR_IPO") {
      return reply
        .code(400)
        .send({ error: "Creator not ready for IPO" });
    }

    const now = Math.floor(Date.now() / 1000);
    const startTs = now + 60; // starts in 1 minute
    const endTs = startTs + (durationSeconds || 7 * 24 * 60 * 60); // default 7 days

    try {
      const result = await launchIpo(creator.walletAddress, startTs, endTs);

      const updated = await prisma.creator.update({
        where: { id },
        data: {
          status: "IPO_ACTIVE",
          poolStatePda: result.poolStatePda,
          ipoStartAt: new Date(startTs * 1000),
          ipoEndAt: new Date(endTs * 1000),
        },
      });

      return { success: true, creator: updated, poolStatePda: result.poolStatePda };
    } catch (err: any) {
      const details = err.message || String(err);
      const logs = err.logs ?? (Array.isArray(err.logs) ? err.logs : undefined);
      if (logs?.length) console.error("[Admin] Launch IPO logs:", logs);
      return reply.code(500).send({
        error: "IPO launch failed",
        details,
        ...(logs?.length && { logs }),
      });
    }
  });

  app.post<{
    Params: { creatorId: string };
    Body: {
      quarter: number;
      year: number;
      periodStart: string;
      periodEnd: string;
    };
  }>("/dividends/:creatorId/start-round", async (request, reply) => {
    const { creatorId } = request.params;
    const { quarter, year, periodStart, periodEnd } = request.body;

    const creator = await prisma.creator.findUnique({
      where: { id: creatorId },
    });
    if (!creator) {
      return reply.code(404).send({ error: "Creator not found" });
    }

    const existing = await prisma.dividendRound.findFirst({
      where: { creatorId, quarter, year },
    });
    if (existing) {
      return reply
        .code(409)
        .send({ error: "Dividend round already exists for this quarter" });
    }

    const round = await prisma.dividendRound.create({
      data: {
        creatorId,
        quarter,
        year,
        periodStart: new Date(periodStart),
        periodEnd: new Date(periodEnd),
        status: "PENDING",
      },
    });

    return reply.code(201).send(round);
  });

  app.post<{
    Params: { roundId: string };
    Body: {
      verifiedRevenueUsdc: number;
      payoutPct: number;
    };
  }>("/dividends/:roundId/verify-revenue", async (request, reply) => {
    const { roundId } = request.params;
    const { verifiedRevenueUsdc, payoutPct } = request.body;

    const round = await prisma.dividendRound.findUnique({
      where: { id: roundId },
      include: { creator: true },
    });
    if (!round) {
      return reply.code(404).send({ error: "Round not found" });
    }

    const totalPayoutUsdc = BigInt(
      Math.floor((verifiedRevenueUsdc * payoutPct) / 100)
    );

    const updated = await prisma.dividendRound.update({
      where: { id: roundId },
      data: {
        verifiedRevenueUsdc: BigInt(verifiedRevenueUsdc),
        payoutPct,
        totalPayoutUsdc,
        status: "VERIFIED",
      },
    });

    return { success: true, round: updated };
  });

  app.post<{
    Params: { roundId: string };
  }>("/dividends/:roundId/snapshot", async (request, reply) => {
    const { roundId } = request.params;

    const round = await prisma.dividendRound.findUnique({
      where: { id: roundId },
      include: { creator: true },
    });
    if (!round) {
      return reply.code(404).send({ error: "Round not found" });
    }

    // Trigger the snapshot job (in real implementation, enqueue BullMQ job)
    // For now, return acknowledgement
    return {
      success: true,
      message: "Snapshot job queued",
      roundId,
    };
  });
}
