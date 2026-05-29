import { FastifyInstance } from "fastify";
import logger from "../config/logger";
import prisma from "../config/database";
import { requireAdmin, AuthenticatedRequest } from "../middleware/auth";
import { getCreatorValuation } from "../services/valuationService";
import { PublicKey } from "@solana/web3.js";
import { getOrCreateReferrer, effectivePctBps } from "../services/referralService";
import { REFERRAL_MAX_BPS } from "../config/referral";
import { adminCompleteMilestone } from "./milestones";
import {
  createCreatorToken,
  setIpoPrice,
  launchIpoV2,
} from "../services/solanaService";
import { triggerSnapshot } from "../jobs/snapshotJob";
import { notify } from "../services/notificationService";
import { getSolPriceUsd } from "../utils/solPrice";
import { publishActivity, publishFeedItem, makeFeedId } from "../services/activityFeed";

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
  }>("/creators/:id/verify", async (request, reply) => {
    const { id } = request.params;
    const req = request as AuthenticatedRequest;

    const creator = await prisma.creator.findUnique({ where: { id } });
    if (!creator) {
      return reply.code(404).send({ error: "Creator not found" });
    }

    // Only sets status to REVENUE_VERIFIED and records who verified + when.
    // All revenue values (declaredMonthlyRevenueCents, estimatedRevenueUsd) are
    // set by the creator themselves and remain untouched.
    const updated = await prisma.creator.update({
      where: { id },
      data: {
        revenueVerifiedAt: new Date(),
        revenueVerifiedByAdmin: req.wallet,
        status: "REVENUE_VERIFIED",
      },
    });

    notify(updated.walletAddress, "CREATOR_REVENUE_VERIFIED", {
      dedupeKey: `verify:${updated.id}`,
      payload: { handle: updated.handle, displayName: updated.displayName },
    }).catch(() => {});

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
      logger.info(
        "[Admin] Creating token for creator: %s handle: %s symbol: %s",
        id,
        handle,
        symbol
      );
      const result = await createCreatorToken(
        creator.walletAddress,
        handle,
        symbol,
        creator.offeredPct!
      );
      logger.info("[Admin] Token created, mint: %s", result.mint);

      const updated = await prisma.creator.update({
        where: { id },
        data: {
          tokenMint: result.mint,
        },
      });

      const { addMintToWebhook } = await import("../services/heliusWebhookService");
      addMintToWebhook(result.mint).catch((e) =>
        logger.warn({ err: e }, "[Admin] Helius webhook add mint failed")
      );

      return { success: true, mint: result.mint, creator: updated };
    } catch (err: any) {
      const details = err.message || String(err);
      const logs = err.logs ?? (Array.isArray(err.logs) ? err.logs : undefined);
      if (logs?.length) logger.error({ logs }, "[Admin] Create token logs");
      logger.error({ err }, "[Admin] Token creation failed");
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

    const solPriceUsd = await getSolPriceUsd();
    if (!solPriceUsd) {
      return reply.code(503).send({ error: "SOL price unavailable — CoinGecko is down, try again in a moment" });
    }
    const valuation = await getCreatorValuation(id, solPriceUsd);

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

      notify(updated.walletAddress, "CREATOR_READY_FOR_IPO", {
        dedupeKey: `ready:${updated.id}`,
        payload: { handle: updated.handle, displayName: updated.displayName },
      }).catch(() => {});

      return {
        success: true,
        valuation,
        creator: updated,
      };
    } catch (err: unknown) {
      const e = err as { message?: string; logs?: unknown };
      const details = e.message || String(err);
      const logs = Array.isArray(e.logs) ? e.logs : undefined;
      if (logs?.length) logger.error({ logs }, "[Admin] Set price logs");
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
    const startTs = now;
    const endTs = startTs + (durationSeconds || 7 * 24 * 60 * 60); // 7 days presale window (same as manual default)

    try {
      const result = await launchIpoV2(creator.walletAddress, startTs, endTs);

      const updated = await prisma.creator.update({
        where: { id },
        data: {
          status: "IPO_ACTIVE",
          poolStatePda: result.poolStatePda,
          marketProgramVersion: "v2",
          ipoStartAt: new Date(startTs * 1000),
          ipoEndAt: new Date(endTs * 1000),
        },
      });

      notify(updated.walletAddress, "CREATOR_IPO_LIVE", {
        dedupeKey: `ipolive:${updated.id}`,
        payload: { handle: updated.handle, displayName: updated.displayName },
      }).catch(() => {});

      // Publish IPO launch to activity feed
      const adminIpoTs = Date.now();
      publishActivity({
        type: "IPO_LAUNCHED",
        handle: updated.handle,
        label: `@${updated.handle}`,
        detail: `${updated.displayName} just launched their IPO`,
        timestamp: adminIpoTs,
      }).catch(() => { });

      publishFeedItem({
        id: makeFeedId(),
        type: "IPO_LAUNCHED",
        timestamp: adminIpoTs,
        creatorHandle: updated.handle,
        creatorAvatarUrl: updated.avatarUrl ?? null,
        creatorMint: updated.tokenMint ?? null,
        payload: {
          displayName: updated.displayName,
          ipoStartAt: updated.ipoStartAt?.toISOString() ?? null,
          ipoEndAt: updated.ipoEndAt?.toISOString() ?? null,
          ipoPricePerShareLamports: updated.ipoPricePerShareLamports?.toString() ?? null,
        },
      }).catch(() => { });

      return { success: true, creator: updated, poolStatePda: result.poolStatePda };
    } catch (err: any) {
      const details = err.message || String(err);
      const logs = err.logs ?? (Array.isArray(err.logs) ? err.logs : undefined);
      if (logs?.length) logger.error({ logs }, "[Admin] Launch IPO logs");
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

    await triggerSnapshot(roundId);

    return {
      success: true,
      message: "Snapshot job enqueued",
      roundId,
    };
  });

  // POST /api/admin/milestones/:id/complete — mark accepted milestone as completed
  app.post<{ Params: { id: string } }>(
    "/milestones/:id/complete",
    { preHandler: requireAdmin },
    async (request, reply) => {
      const { id } = request.params;
      try {
        const result = await adminCompleteMilestone(id);
        return {
          success: true,
          vestingTx: result.vestingTx ?? null,
          vestingError: result.vestingError ?? null,
        };
      } catch (err: any) {
        return reply.code(400).send({ error: err.message });
      }
    }
  );

  // GET /api/admin/milestones/pending — all ACCEPTED milestones awaiting completion
  app.get(
    "/milestones/pending",
    { preHandler: requireAdmin },
    async (_request, _reply) => {
      // Show ALL accepted milestones — admin can complete at any time after acceptance
      const milestones = await prisma.creatorMilestone.findMany({
        where: {
          status: "ACCEPTED",
          completedAt: null,
        },
        include: {
          creator: { select: { handle: true, displayName: true } },
          votes: true,
        },
        orderBy: { deadline: "asc" },
      });

      const now = Date.now();
      return {
        milestones: milestones.map((m) => {
          const windowEnd = m.deadline.getTime() + 60 * 60 * 1000; // deadline + 1h
          const canComplete = now <= windowEnd; // available until 1h after deadline
          return {
            id: m.id,
            title: m.title,
            metricType: m.metricType,
            targetValue: m.targetValue.toString(),
            deadline: m.deadline.toISOString(),
            windowEndsAt: new Date(windowEnd).toISOString(),
            canComplete,
            creator: m.creator,
            totalVotes: m.votes.length,
          };
        }),
      };
    }
  );

  // ── Referral partners ────────────────────────────────────────────────────────
  // POST /api/admin/referrals/set-pct — set a custom referral rate (bps) for a wallet
  // (partnerships / agencies / KOLs). Applies to FUTURE IPOs of wallets this partner
  // refers; does NOT change already-created earnings (they snapshot pctBps at creation).
  app.post<{ Body: { wallet: string; pctBps: number; label?: string } }>(
    "/referrals/set-pct",
    {
      schema: {
        body: {
          type: "object",
          required: ["wallet", "pctBps"],
          properties: {
            wallet: { type: "string", minLength: 32, maxLength: 64 },
            pctBps: { type: "integer", minimum: 0, maximum: REFERRAL_MAX_BPS },
            label: { type: "string", maxLength: 100 },
          },
        },
      },
    },
    async (request, reply) => {
      const { wallet, pctBps, label } = request.body;
      try {
        new PublicKey(wallet);
      } catch {
        return reply.code(400).send({ error: "Invalid wallet address" });
      }
      if (!Number.isInteger(pctBps) || pctBps < 0 || pctBps > REFERRAL_MAX_BPS) {
        return reply.code(400).send({ error: `pctBps must be an integer in [0, ${REFERRAL_MAX_BPS}]` });
      }
      const referrer = await getOrCreateReferrer(wallet);
      const updated = await prisma.referrer.update({
        where: { id: referrer.id },
        data: { customPctBps: pctBps, label: label ?? referrer.label },
      });
      return {
        ok: true,
        wallet: updated.walletAddress,
        code: updated.code,
        pctBps: effectivePctBps(updated),
        label: updated.label,
      };
    }
  );

  // GET /api/admin/referrals — list only MANUALLY-added partners (customPctBps set).
  // Every wallet lazily gets a Referrer row + code on first portfolio visit; those
  // auto rows (customPctBps == null) are excluded so the admin list stays clean.
  app.get("/referrals", async () => {
    const referrers = await prisma.referrer.findMany({
      where: { customPctBps: { not: null } },
      orderBy: { createdAt: "desc" },
    });
    const ids = referrers.map((r) => r.id);
    const [attrCounts, earnings] = await Promise.all([
      prisma.referralAttribution.groupBy({
        by: ["referrerId"],
        _count: { _all: true },
        where: { referrerId: { in: ids } },
      }),
      prisma.referralEarning.findMany({
        where: { referrerId: { in: ids } },
        select: { referrerId: true, amountLamports: true, status: true },
      }),
    ]);
    const attrByRef = new Map(attrCounts.map((a) => [a.referrerId, a._count._all]));
    const paidByRef = new Map<string, bigint>();
    for (const e of earnings) {
      if (e.status === "CLAIMED") {
        paidByRef.set(e.referrerId, (paidByRef.get(e.referrerId) ?? 0n) + e.amountLamports);
      }
    }
    return {
      referrers: referrers.map((r) => ({
        wallet: r.walletAddress,
        code: r.code,
        pctBps: effectivePctBps(r),
        isPartner: r.customPctBps != null,
        label: r.label,
        referredCount: attrByRef.get(r.id) ?? 0,
        totalPaidLamports: (paidByRef.get(r.id) ?? 0n).toString(),
      })),
    };
  });
}
