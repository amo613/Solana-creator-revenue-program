import { FastifyInstance } from "fastify";
import logger from "../config/logger";
import prisma from "../config/database";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";
import { calculateValuation, ValuationResult, getCreatorValuation } from "../services/valuationService";
import { getYouTubeAuthUrl, handleYouTubeCallback, fetchYouTubeAnalytics } from "../services/youtubeAnalyticsService";
import { getXAuthUrl, handleXCallback, fetchXMetrics } from "../services/xApiService";
import { getTikTokAuthUrl, handleTikTokCallback, fetchTikTokPublicProfile } from "../services/tiktokApiService";
import { fetchInstagramPublicProfile } from "../services/instagramApiService";
import { setIpoPrice, launchIpo, launchIpoV2WithRetry, createCreatorToken, initializeVesting, getPoolStateEarnings } from "../services/solanaService";
import { getPresignedUploadUrl } from "../config/r2";
import redis from "../config/redis";
import { randomBytes } from "crypto";
import { getSolPriceUsd } from "../utils/solPrice";
import { TOKEN_DECIMALS } from "../constants";
import { publishActivity, publishFeedItem, makeFeedId } from "../services/activityFeed";
import { notify, attachNotificationEmail, fireAgencyInviteConversion } from "../services/notificationService";
import { recomputeCreatorKloutScore } from "./valuation";
import axios from "axios";

// TODO: Change the values before mainnet launch
const REV_VERIFIED_MIN_USDC = 5n * 1_000_000n;   // $5 USDC
const REV_ELITE_MIN_TOTAL = 7n * 1_000_000n;   // $7 USDC total
const REV_ELITE_MIN_ROUNDS = 2;

// OAuth return-path: the connect-* start stashes a `returnTo` path (per creatorId)
// so the callback can send the user back to wherever they started (onboarding step-2,
// Settings, …) instead of hardcoding step-2. Same-origin paths only (open-redirect guard).
function safeReturnPath(rt: unknown): string | null {
  return typeof rt === "string" && rt.startsWith("/") && !rt.startsWith("//") ? rt : null;
}
async function oauthReturnBase(creatorId: string | undefined): Promise<string> {
  const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
  let path = "/creator-onboarding/step-2";
  if (creatorId) {
    const rt = await redis.get(`oauth_return:${creatorId}`).catch(() => null);
    redis.del(`oauth_return:${creatorId}`).catch(() => {});
    path = safeReturnPath(rt) ?? path;
  }
  return `${frontendUrl}${path}`;
}

// Shared finish-step for a verified handle connect (IG + TikTok): write the metric,
// store the handle (+ avatar if none), clear the bio-verify keys, return the response.
async function importVerifiedHandle(
  id: string,
  mktPlatform: "INSTAGRAM" | "TIKTOK",
  p: { handle: string; followers: number; avgViews: number; avgLikes: number; avgComments: number; engagementRate: number; avatarUrl: string | null; displayName: string },
  hadAvatar: boolean,
) {
  await prisma.creatorMetrics.create({
    data: {
      creatorId: id, platform: mktPlatform,
      subscribers: BigInt(Math.round(p.followers)),
      avgViews: BigInt(Math.round(p.avgViews)),
      avgLikes: BigInt(Math.round(p.avgLikes)),
      avgComments: BigInt(Math.round(p.avgComments)),
      engagementRate: p.engagementRate, subscriberGrowthPctLastMonth: 0,
      ...(mktPlatform === "TIKTOK" ? { tiktokAvgPlays: BigInt(Math.round(p.avgViews)) } : {}),
    },
  });
  const avatarPatch = !hadAvatar && p.avatarUrl ? { avatarUrl: p.avatarUrl } : {};
  await prisma.creator.update({
    where: { id },
    data: mktPlatform === "INSTAGRAM" ? { instagramHandle: p.handle, ...avatarPatch } : { tiktokHandle: p.handle, ...avatarPatch },
  });
  const rp = mktPlatform === "INSTAGRAM" ? "instagram" : "tiktok";
  await redis.del(`bioverify:${id}:${rp}`, `bioverify_att:${id}:${rp}`).catch(() => {});
  // Recompute the COMBINED Klout score across all connected platforms + merge discovery
  // profiles into this creator (fire-and-forget — doesn't block the connect response).
  recomputeCreatorKloutScore(id).catch(() => {});
  return { connected: true, verified: true, platform: mktPlatform, subscribers: p.followers, engagementRate: p.engagementRate, displayName: p.displayName };
}

export async function creatorRoutes(app: FastifyInstance) {
  app.get<{
    Querystring: { page?: string; limit?: string; status?: string; sort?: string; category?: string };
  }>("/", async (request) => {
    const pageRaw = parseInt(request.query.page ?? "1", 10);
    const limitRaw = parseInt(request.query.limit ?? "20", 10);
    const page = Number.isNaN(pageRaw) || pageRaw < 1 ? 1 : pageRaw;
    const limit = Number.isNaN(limitRaw) || limitRaw <= 0
      ? 20
      : Math.min(limitRaw, 100);
    const offset = (page - 1) * limit;
    const status = request.query.status;
    const sort = request.query.sort ?? "newest";
    const category = request.query.category;

    const where: any = status
      ? { status: status as "DRAFT" | "PENDING_VERIFICATION" | "VERIFIED_READY_FOR_IPO" | "IPO_ACTIVE" | "LISTED" | "SUSPENDED" }
      : { status: { in: ["LISTED" as const, "IPO_ACTIVE" as const] } };

    if (category) {
      where.category = category;
    }

    // For volume sort: pre-fetch 7-day trade volumes per mint
    let volumeByMint: Map<string, bigint> | null = null;
    if (sort === "volume") {
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const rows = await prisma.tradeEvent.groupBy({
        by: ["creatorMint"],
        where: { timestamp: { gte: since } },
        _sum: { solAmount: true },
      });
      volumeByMint = new Map(rows.map((r) => [r.creatorMint, r._sum.solAmount ?? 0n]));
    }

    const orderBy: any =
      sort === "market_cap"
        ? [{ valuationUsd: "desc" }, { createdAt: "desc" }]
        : { createdAt: "desc" };

    const [creators, total] = await Promise.all([
      prisma.creator.findMany({
        where,
        skip: sort === "volume" ? 0 : offset,
        take: sort === "volume" ? undefined : limit,
        orderBy,
        include: {
          metrics: {
            orderBy: { snapshotAt: "desc" },
            take: 10, // enough to cover all platforms (YouTube, Twitter, TikTok, etc.)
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

    // Compute revenueVerificationLevel for each creator in one aggregate query
    // (thresholds defined at module top — TODO: Change values before mainnet launch)
    const VERIFIED_MIN_USDC = REV_VERIFIED_MIN_USDC;
    const ELITE_MIN_TOTAL = REV_ELITE_MIN_TOTAL;
    const ELITE_MIN_ROUNDS = REV_ELITE_MIN_ROUNDS;

    const creatorIds = creators.map((c) => c.id);
    const fundedRoundsAgg = await prisma.dividendRound.findMany({
      where: { creatorId: { in: creatorIds }, status: "FUNDED" },
      select: { creatorId: true, verifiedRevenueUsdc: true },
    });

    const revByCreator = new Map<string, { count: number; total: bigint }>();
    for (const r of fundedRoundsAgg) {
      if (r.verifiedRevenueUsdc == null || r.verifiedRevenueUsdc < VERIFIED_MIN_USDC) continue;
      const acc = revByCreator.get(r.creatorId) ?? { count: 0, total: 0n };
      acc.count += 1;
      acc.total += r.verifiedRevenueUsdc;
      revByCreator.set(r.creatorId, acc);
    }

    function getLevel(creatorId: string): "NONE" | "VERIFIED" | "ELITE" {
      const acc = revByCreator.get(creatorId);
      if (!acc) return "NONE";
      if (acc.count >= ELITE_MIN_ROUNDS && acc.total >= ELITE_MIN_TOTAL) return "ELITE";
      if (acc.count >= 1) return "VERIFIED";
      return "NONE";
    }

    let creatorsWithLevel = creatorsWithProgress.map((c) => ({
      ...c,
      revenueVerificationLevel: getLevel(c.id),
      volume7dLamports: volumeByMint ? (c.tokenMint ? (volumeByMint.get(c.tokenMint) ?? 0n).toString() : "0") : null,
    }));

    // Apply volume sort + pagination if needed
    if (sort === "volume" && volumeByMint) {
      creatorsWithLevel = creatorsWithLevel
        .sort((a, b) => {
          const va = BigInt(a.volume7dLamports ?? "0");
          const vb = BigInt(b.volume7dLamports ?? "0");
          return va > vb ? -1 : va < vb ? 1 : 0;
        })
        .slice(offset, offset + limit);
    }

    // Attach rank number relative to current page
    const ranked = creatorsWithLevel.map((c, i) => ({ ...c, rank: offset + i + 1 }));

    return {
      creators: ranked,
      total,
      page,
      pages: Math.ceil(total / limit),
      sort,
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
          avatarUrl: true,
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

  app.post<{ Body: { mints: string[] } }>(
    "/by-mints",
    async (request, reply) => {
      const { mints } = request.body || {};
      if (!Array.isArray(mints) || mints.length === 0) {
        return reply.code(400).send({ error: "mints must be a non-empty array" });
      }
      if (mints.length > 50) {
        return reply.code(400).send({ error: "Max 50 mints per request" });
      }

      const creators = await prisma.creator.findMany({
        where: { tokenMint: { in: mints } },
        select: {
          id: true,
          handle: true,
          displayName: true,
          avatarUrl: true,
          tokenMint: true,
          status: true,
          raydiumPoolId: true,
          ipoPricePerShareLamports: true,
        },
      });

      const byMint: Record<string, typeof creators[number]> = {};
      for (const c of creators) {
        if (c.tokenMint) byMint[c.tokenMint] = c;
      }
      return { creators: byMint };
    }
  );

  app.get(
    "/me",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const creator = await prisma.creator.findFirst({
        where: { walletAddress: req.wallet! },
        include: {
          metrics: { orderBy: { snapshotAt: "desc" }, take: 4 },
          dividendRounds: { orderBy: { createdAt: "desc" }, take: 4 },
        },
      });
      if (!creator) {
        return reply.code(404).send({ error: "Creator not found" });
      }
      return creator;
    }
  );

  app.get<{ Params: { handle: string } }>(
    "/:handle/similar",
    async (request, reply) => {
      const { handle } = request.params;

      const creator = await prisma.creator.findUnique({
        where: { handle },
        include: {
          metrics: { orderBy: { snapshotAt: "desc" }, take: 1 },
        },
      });

      if (!creator) return reply.code(404).send({ error: "Creator not found" });

      // Match by same platform (if any) and similar subscriber count (±70%)
      const topMetric = creator.metrics[0];
      const subs = topMetric ? Number(topMetric.subscribers) : null;
      const platform = topMetric?.platform ?? null;

      const candidates = await prisma.creator.findMany({
        where: {
          id: { not: creator.id },
          status: { in: ["LISTED", "IPO_ACTIVE"] },
        },
        include: {
          metrics: { orderBy: { snapshotAt: "desc" }, take: 1 },
        },
        take: 50,
        orderBy: { createdAt: "desc" },
      });

      // Score by platform match + subscriber proximity
      const scored = candidates.map((c) => {
        const cm = c.metrics[0];
        let score = 0;
        if (cm && platform && cm.platform === platform) score += 3;
        if (cm && subs != null) {
          const diff = Math.abs(Number(cm.subscribers) - subs) / (subs + 1);
          if (diff < 0.3) score += 4;
          else if (diff < 0.7) score += 2;
          else if (diff < 1.5) score += 1;
        }
        return { ...c, similarityScore: score };
      });

      const similar = scored
        .sort((a, b) => b.similarityScore - a.similarityScore)
        .slice(0, 4)
        .map(({ similarityScore: _, metrics, ...c }) => ({
          ...c,
          metrics,
        }));

      return { similar };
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
            take: 8, // 4 per platform (YouTube + Twitter + future)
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

      // Compute revenue verification level
      const VERIFIED_MIN_USDC = REV_VERIFIED_MIN_USDC;
      const ELITE_MIN_TOTAL = REV_ELITE_MIN_TOTAL;
      const ELITE_MIN_ROUNDS = REV_ELITE_MIN_ROUNDS;

      // Fetch all funded rounds for aggregate (not just last 4)
      const allFundedRounds = await prisma.dividendRound.findMany({
        where: { creatorId: creator.id, status: "FUNDED" },
        select: { verifiedRevenueUsdc: true },
      });

      const fundedAboveThreshold = allFundedRounds.filter(
        (r) => r.verifiedRevenueUsdc != null && r.verifiedRevenueUsdc >= VERIFIED_MIN_USDC
      );
      const totalRevenue = allFundedRounds.reduce(
        (sum, r) => sum + (r.verifiedRevenueUsdc ?? 0n),
        0n
      );

      let revenueVerificationLevel: "NONE" | "VERIFIED" | "ELITE" = "NONE";
      if (
        fundedAboveThreshold.length >= ELITE_MIN_ROUNDS &&
        totalRevenue >= ELITE_MIN_TOTAL
      ) {
        revenueVerificationLevel = "ELITE";
      } else if (fundedAboveThreshold.length >= 1) {
        revenueVerificationLevel = "VERIFIED";
      }

      return { ...creator, revenueVerificationLevel, totalVerifiedRevenueUsdc: totalRevenue.toString() };
    }
  );

  app.post<{
    Body: {
      handle: string;
      displayName: string;
      category?: string;
    };
  }>("/init", {
    preHandler: [requireWalletAuth],
    schema: {
      body: {
        type: "object",
        required: ["handle", "displayName"],
        properties: {
          handle: { type: "string", minLength: 1, maxLength: 50, pattern: "^[a-zA-Z0-9_]+$" },
          displayName: { type: "string", minLength: 1, maxLength: 100 },
          category: { type: "string", maxLength: 50 },
          notificationEmail: { type: "string", format: "email", maxLength: 255 },
          // AGENCY.md §F1.5: OAuth-surviving invite-link token from /agency/invite/[token].
          agencyInviteToken: { type: "string", maxLength: 64 },
        },
      },
    },
  }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const wallet = req.wallet!;
    const { handle, displayName, category, notificationEmail, agencyInviteToken } = request.body as {
      handle: string; displayName: string; category?: string; notificationEmail?: string; agencyInviteToken?: string;
    };

    if (!handle || !displayName) {
      return reply.code(400).send({ error: "Missing required fields" });
    }

    const existing = await prisma.creator.findFirst({
      where: { OR: [{ handle }, { walletAddress: wallet }] },
    });

    if (existing) {
      if (notificationEmail) {
        await attachNotificationEmail(wallet, notificationEmail).catch((err) =>
          logger.warn({ err, wallet }, "[Creators] notification contact upsert failed on resume")
        );
      }
      // Carry the agency invite token if one arrived and none is pending yet (§F1.5).
      if (agencyInviteToken && !existing.pendingAgencyInviteToken) {
        await prisma.creator.update({ where: { id: existing.id }, data: { pendingAgencyInviteToken: agencyInviteToken } }).catch(() => null);
      }
      return existing;
    }

    const creator = await prisma.creator.create({
      data: {
        handle,
        displayName,
        walletAddress: wallet,
        status: "DRAFT",
        ...(category ? { category } : {}),
        ...(agencyInviteToken ? { pendingAgencyInviteToken: agencyInviteToken } : {}),
      },
    });

    if (notificationEmail) {
      await attachNotificationEmail(wallet, notificationEmail).catch((err) =>
        logger.warn({ err, wallet }, "[Creators] notification contact upsert failed at init")
      );
    }

    // If this wallet's email was already verified BEFORE the creator existed (Privy OTP fires
    // /privy-link before onboarding), the agency-invite conversion couldn't run yet — fire it now
    // that the Creator row exists. Fire-and-forget; idempotent (skips already-linked invites).
    (async () => {
      const c = await prisma.notificationContact.findUnique({ where: { walletAddress: wallet }, select: { email: true, emailVerified: true } });
      if (c?.emailVerified && c.email) await fireAgencyInviteConversion(wallet, c.email);
    })().catch(() => null);

    return creator;
  });

  app.post<{
    Body: {
      handle: string;
      displayName: string;
      offeredPct: number;
    };
  }>("/register", {
    preHandler: [requireWalletAuth],
    schema: {
      body: {
        type: "object",
        required: ["handle", "displayName", "offeredPct"],
        properties: {
          handle: { type: "string", minLength: 1, maxLength: 50, pattern: "^[a-zA-Z0-9_]+$" },
          displayName: { type: "string", minLength: 1, maxLength: 100 },
          offeredPct: { type: "number", minimum: 5, maximum: 50 },
        },
      },
    },
  }, async (request, reply) => {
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
        status: "DRAFT",
      },
    });

    return reply.code(201).send(creator);
  });

  // 1. YouTube OAuth Initialisierung
  app.get<{
    Params: { id: string };
  }>(
    "/:id/connect-youtube",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const rt = safeReturnPath((request.query as any)?.returnTo);
      if (rt) await redis.setex(`oauth_return:${id}`, 600, rt).catch(() => {});

      const url = getYouTubeAuthUrl(id);
      return reply.redirect(url);
    }
  );

  // 2. YouTube OAuth Callback
  app.get<{
    Querystring: { code?: string; state?: string; error?: string };
  }>(
    "/youtube/callback",
    async (request, reply) => {
      const { code, state: creatorId, error } = request.query;
      const base = await oauthReturnBase(creatorId);

      if (error || !code || !creatorId) {
        return reply.redirect(`${base}?status=error`);
      }

      try {
        await handleYouTubeCallback(code, creatorId);
        // Ziehe direkt nach OAuth initial die Daten und speichere Metriken ab:
        await fetchYouTubeAnalytics(creatorId);
        recomputeCreatorKloutScore(creatorId).catch(() => {}); // combined score + discovery merge
        return reply.redirect(`${base}?status=success`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("[YouTube Callback] Error: %s", msg);
        return reply.redirect(`${base}?status=error`);
      }
    }
  );

  // 3. X/Twitter OAuth — Start
  app.get<{ Params: { id: string } }>(
    "/:id/connect-x",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const rt = safeReturnPath((request.query as any)?.returnTo);
      if (rt) await redis.setex(`oauth_return:${id}`, 600, rt).catch(() => {});

      const url = await getXAuthUrl(id);
      return reply.redirect(url);
    }
  );

  // 4. X/Twitter OAuth — Callback
  app.get<{
    Querystring: { code?: string; state?: string; error?: string };
  }>(
    "/x/callback",
    async (request, reply) => {
      const { code, state: creatorId, error } = request.query;

      const base = await oauthReturnBase(creatorId);
      if (error || !code || !creatorId) {
        return reply.redirect(`${base}?status=x_error`);
      }

      try {
        await handleXCallback(code, creatorId);

        // Direkt nach OAuth initiale Metriken holen und speichern
        const metrics = await fetchXMetrics(creatorId);
        if (metrics) {
          await prisma.creatorMetrics.create({
            data: {
              creatorId,
              platform: "TWITTER",
              subscribers: BigInt(metrics.subscribers),
              avgViews: BigInt(metrics.avgViews),
              avgLikes: BigInt(metrics.avgLikes),
              avgComments: BigInt(metrics.avgComments),
              engagementRate: metrics.engagementRate,
              subscriberGrowthPctLastMonth: 0,
              impressions: metrics.avgViews > 0 ? BigInt(metrics.avgViews) : null,
              xVerified: metrics.xVerified,
              xListedCount: metrics.xListedCount,
              xAvgRetweets: metrics.xAvgRetweets,
            },
          });
        }

        recomputeCreatorKloutScore(creatorId).catch(() => {}); // combined score + discovery merge
        return reply.redirect(`${base}?status=x_success`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("[X Callback] Error: %s", msg);
        return reply.redirect(`${base}?status=x_error`);
      }
    }
  );

  // 5. TikTok OAuth — Start
  app.get<{ Params: { id: string } }>(
    "/:id/connect-tiktok",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const rt = safeReturnPath((request.query as any)?.returnTo);
      if (rt) await redis.setex(`oauth_return:${id}`, 600, rt).catch(() => {});

      const url = await getTikTokAuthUrl(id);
      return reply.redirect(url);
    }
  );

  // 6. TikTok OAuth — Callback
  app.get<{
    Querystring: { code?: string; state?: string; error?: string; error_description?: string };
  }>(
    "/tiktok/callback",
    async (request, reply) => {
      const { code, state: creatorId, error } = request.query;
      const base = await oauthReturnBase(creatorId);

      if (error || !code || !creatorId) {
        return reply.redirect(`${base}?status=tiktok_error`);
      }

      try {
        const tiktokData = await handleTikTokCallback(code, creatorId);

        // Save initial metrics directly from the data already fetched during OAuth
        // (avoids a second API call that may fail in sandbox or rate-limit)
        const avgLikesPerVideo = tiktokData.videoCount > 0
          ? Math.round(tiktokData.likesCount / tiktokData.videoCount)
          : 0;
        const engagementRate = tiktokData.followerCount > 0 && avgLikesPerVideo > 0
          ? avgLikesPerVideo / tiktokData.followerCount
          : 0;

        await prisma.creatorMetrics.create({
          data: {
            creatorId,
            platform: "TIKTOK",
            subscribers: BigInt(tiktokData.followerCount),
            avgViews: 0n,
            avgLikes: BigInt(avgLikesPerVideo),
            avgComments: 0n,
            engagementRate,
            subscriberGrowthPctLastMonth: 0,
            tiktokVideoCount: tiktokData.videoCount,
            tiktokTotalHearts: BigInt(tiktokData.likesCount),
            tiktokAvgPlays: 0n,
            tiktokAvgShares: 0,
          },
        });

        recomputeCreatorKloutScore(creatorId).catch(() => {}); // combined score + discovery merge
        return reply.redirect(`${base}?status=tiktok_success`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("[TikTok Callback] Error: %s", msg);
        return reply.redirect(`${base}?status=tiktok_error`);
      }
    }
  );

  // 6b-i. Handle-based connect, STEP 1 — issue a one-time bio-verification code.
  // No scrape here. The code is stashed in Redis (30 min). The creator puts it in
  // their bio, then STEP 2 (connect-handle) scrapes ONCE to verify ownership + import.
  app.post<{ Params: { id: string }; Body: { platform?: string; handle?: string } }>(
    "/:id/handle-code",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const platform = (request.body?.platform || "").toLowerCase();
      const handle = (request.body?.handle || "").trim().replace(/^@/, "");
      if (!["tiktok", "instagram"].includes(platform)) return reply.code(400).send({ error: "platform must be tiktok or instagram" });
      if (!handle) return reply.code(400).send({ error: "handle is required" });

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your creator profile" });

      const code = `klout-${randomBytes(3).toString("hex")}`;
      // 30-min TTL; the attempts counter is NOT reset here, so re-issuing a code can't
      // bypass the verify rate-limit (5 scrapes / 30 min — see connect-handle).
      await redis.setex(`bioverify:${id}:${platform}`, 1800, JSON.stringify({ code, handle }));
      return { code };
    }
  );

  // 6b-ii. Handle-based connect, STEP 2 — verify the code is in the creator's bio,
  // then import stats (ONE scrape does both). Rate-limited to 5 verify scrapes / 30 min.
  app.post<{ Params: { id: string }; Body: { platform?: string; handle?: string } }>(
    "/:id/connect-handle",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const platform = (request.body?.platform || "").toLowerCase();
      if (!["tiktok", "instagram"].includes(platform)) return reply.code(400).send({ error: "platform must be tiktok or instagram" });

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your creator profile" });

      const stored = await redis.get(`bioverify:${id}:${platform}`);
      if (!stored) return reply.code(400).send({ error: "Generate a verification code first — it may have expired. Start over." });
      let codeData: { code: string; handle: string };
      try { codeData = JSON.parse(stored); } catch { return reply.code(400).send({ error: "Verification code invalid — please start over." }); }

      const attempts = await redis.incr(`bioverify_att:${id}:${platform}`);
      if (attempts === 1) await redis.expire(`bioverify_att:${id}:${platform}`, 1800).catch(() => {});
      if (attempts > 5) return reply.code(429).send({ error: "Too many verification attempts. Please wait about 30 minutes before trying again — requesting a new code does not reset this limit." });

      const handle = codeData.handle;
      const hasCode = (bio: string | undefined) => (bio || "").toLowerCase().includes(codeData.code.toLowerCase());

      if (platform === "instagram") {
        const p = await fetchInstagramPublicProfile(handle);
        if (!p) return reply.code(404).send({ error: "Could not fetch that Instagram profile — check the handle." });
        if (!hasCode(p.bio)) return reply.code(400).send({ error: "We couldn't find the code in your Instagram bio yet. Make sure it's saved, give it a few seconds, and try again." });
        return importVerifiedHandle(id, "INSTAGRAM", p, !!creator.avatarUrl);
      }

      const p = await fetchTikTokPublicProfile(handle);
      if (!p) return reply.code(404).send({ error: "Could not fetch that TikTok profile — check the handle." });
      if (!hasCode(p.bio)) return reply.code(400).send({ error: "We couldn't find the code in your TikTok bio yet. Make sure it's saved, give it a few seconds, and try again." });
      return importVerifiedHandle(id, "TIKTOK", p, !!creator.avatarUrl);
    }
  );

  // 6c. Disconnect a connected platform (used by onboarding + Settings).
  // Clears the stored connection (tokens/handle) + deletes that platform's metrics.
  app.post<{ Params: { id: string }; Body: { platform?: string } }>(
    "/:id/disconnect",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const platform = (request.body?.platform || "").toLowerCase();
      const MAP: Record<string, { metric: "YOUTUBE" | "TWITTER" | "TIKTOK" | "INSTAGRAM"; fields: Record<string, null> }> = {
        youtube:   { metric: "YOUTUBE",  fields: { youtubeChannelId: null, youtubeAccessToken: null, youtubeRefreshToken: null, youtubeTokenExpiry: null } },
        x:         { metric: "TWITTER",  fields: { xHandle: null, xUserId: null, xAccessToken: null, xRefreshToken: null, xTokenExpiry: null } },
        tiktok:    { metric: "TIKTOK",   fields: { tiktokHandle: null, tiktokOpenId: null, tiktokUserId: null, tiktokAccessToken: null, tiktokRefreshToken: null, tiktokTokenExpiry: null } },
        instagram: { metric: "INSTAGRAM", fields: { instagramHandle: null, instagramUserId: null } },
      };
      const entry = MAP[platform];
      if (!entry) return reply.code(400).send({ error: "platform must be youtube, x, tiktok, or instagram" });

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your creator profile" });

      await prisma.creatorMetrics.deleteMany({ where: { creatorId: id, platform: entry.metric } });
      await prisma.creator.update({ where: { id }, data: entry.fields as any });
      // Recompute the COMBINED score from the REMAINING connected platforms (clears it
      // if none are left). Fire-and-forget.
      recomputeCreatorKloutScore(id).catch(() => {});
      return { disconnected: true, platform: entry.metric };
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

      const solPriceUsd = await getSolPriceUsd();
      if (!solPriceUsd) {
        return reply.code(503).send({ error: "SOL price unavailable. Please try again shortly." });
      }
      const valuation = await getCreatorValuation(id, solPriceUsd);

      return { creatorId: id, solPriceUsd, valuation };
    }
  );

  app.post<{
    Params: { id: string };
    Body: {
      declaredMonthlyRevenueCents: number;
      proofUrls?: string[];
    };
  }>(
    "/:id/revenue",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const { declaredMonthlyRevenueCents, proofUrls } = request.body;

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) {
        return reply.code(404).send({ error: "Creator not found" });
      }
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const updateData: any = {
        declaredMonthlyRevenueCents: BigInt(declaredMonthlyRevenueCents),
      };
      if (Array.isArray(proofUrls) && proofUrls.length > 0) {
        updateData.revenueProofUrls = {
          push: proofUrls,
        };
      }

      const updated = await prisma.creator.update({
        where: { id },
        data: updateData,
      });

      return updated;
    }
  );

  app.get<{ Params: { id: string }; Querystring: { contentType?: string } }>(
    "/:id/upload-url",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const contentType = request.query.contentType || "application/pdf";

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) {
        return reply.code(404).send({ error: "Creator not found" });
      }
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const ext = contentType.split("/").pop() || "pdf";
      const key = `revenue-proofs/${id}/${Date.now()}.${ext}`;
      try {
        const uploadUrl = await getPresignedUploadUrl(key, contentType);
        const publicBase = process.env.R2_PUBLIC_URL;
        const accountId = process.env.R2_ACCOUNT_ID;
        const bucket = process.env.R2_BUCKET_NAME || "creator-economy-uploads";
        const publicUrl = publicBase
          ? `${publicBase}/${key}`
          : `https://${bucket}.${accountId}.r2.cloudflarestorage.com/${key}`;
        return { uploadUrl, key, publicUrl };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return reply.code(400).send({ error: msg });
      }
    }
  );

  app.post<{
    Params: { id: string };
    Body: { offeredPct: number };
  }>(
    "/:id/set-offered-pct",
    {
      preHandler: [requireWalletAuth],
      schema: {
        body: {
          type: "object",
          required: ["offeredPct"],
          properties: {
            offeredPct: { type: "number", minimum: 5, maximum: 50 },
          },
        },
      },
    },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const { offeredPct } = request.body;

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your profile" });

      if (offeredPct < 5 || offeredPct > 50) {
        return reply.code(400).send({ error: "offeredPct must be between 5 and 50" });
      }

      const totalShares = BigInt(1_000_000_000);
      const offeredShares = (totalShares * BigInt(offeredPct)) / BigInt(100);
      const retainedShares = totalShares - offeredShares;

      const updated = await prisma.creator.update({
        where: { id },
        data: {
          offeredPct,
          offeredShares,
          retainedShares,
          status: "PENDING_VERIFICATION",
          // Marketplace (L5): onboarding complete ⇒ dealable, independent of the IPO gate
          canAcceptDeals: true,
        },
      });

      // Step-4 "Send to review": all connected platforms' scores converge into ONE
      // combined Klout score + the discovery profiles merge into this one creator.
      recomputeCreatorKloutScore(id).catch(() => {});
      return updated;
    }
  );

  // ── Avatar upload endpoint ──────────────────────────────────────────────────
  // PATCH /api/creators/avatar  { avatarUrl: string }
  app.patch<{
    Body: { avatarUrl: string };
  }>(
    "/avatar",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const wallet = req.wallet!;
      const { avatarUrl } = request.body;

      if (!avatarUrl || typeof avatarUrl !== "string") {
        return reply.code(400).send({ error: "avatarUrl is required" });
      }

      // Only allow URLs from known R2 origins to prevent XSS/SSRF
      const allowedOrigins = [
        process.env.R2_PUBLIC_URL,
        process.env.R2_ACCOUNT_ID
          ? `https://${process.env.R2_BUCKET_NAME || "creator-economy-uploads"}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
          : null,
      ].filter(Boolean) as string[];

      if (allowedOrigins.length > 0 && !allowedOrigins.some((origin) => avatarUrl.startsWith(origin))) {
        return reply.code(400).send({ error: "Invalid avatar URL origin" });
      }

      const creator = await prisma.creator.findFirst({ where: { walletAddress: wallet } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });

      const updated = await prisma.creator.update({
        where: { id: creator.id },
        data: { avatarUrl },
      });

      return { success: true, creator: updated };
    }
  );

  // ── Presigned avatar upload URL (direct R2 upload) ─────────────────────────
  // GET /api/creators/avatar-upload-url?contentType=image/png
  app.get<{ Querystring: { contentType?: string } }>(
    "/avatar-upload-url",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const wallet = req.wallet!;
      const contentType = request.query.contentType || "";

      const creator = await prisma.creator.findFirst({ where: { walletAddress: wallet } });
      if (!creator) return reply.code(404).send({ error: "Creator not found. Complete step 1 first." });

      const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
      if (!allowed.has(contentType)) {
        return reply.code(400).send({ error: "Only JPG, PNG and WebP images are allowed" });
      }

      const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
      const key = `avatars/${wallet.slice(0, 6)}_${Date.now()}.${ext}`;

      try {
        const uploadUrl = await getPresignedUploadUrl(key, contentType);
        const publicBase = process.env.R2_PUBLIC_URL;
        const accountId = process.env.R2_ACCOUNT_ID;
        const bucket = process.env.R2_BUCKET_NAME || "creator-economy-uploads";
        const avatarUrl = publicBase
          ? `${publicBase}/${key}`
          : `https://${bucket}.${accountId}.r2.cloudflarestorage.com/${key}`;
        return { uploadUrl, avatarUrl };
      } catch (err: any) {
        logger.error({ err }, "[Creator] Presigned avatar upload URL failed");
        return reply.code(500).send({ error: err.message || "Failed to create upload URL" });
      }
    }
  );

  // ── Direct multipart avatar upload ─────────────────────────────────────────
  // POST /api/creators/avatar-upload  (multipart/form-data, field: "avatar")
  app.post(
    "/avatar-upload",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const wallet = req.wallet!;

      const creator = await prisma.creator.findFirst({ where: { walletAddress: wallet } });
      if (!creator) return reply.code(404).send({ error: "Creator not found. Complete step 1 first." });

      let data: import("@fastify/multipart").MultipartFile;
      try {
        data = await (request as any).file();
      } catch {
        return reply.code(400).send({ error: "No file uploaded" });
      }

      if (!data) return reply.code(400).send({ error: "No file uploaded" });

      const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
      const contentType = data.mimetype;
      if (!allowed.has(contentType)) {
        return reply.code(400).send({ error: "Only JPG, PNG and WebP images are allowed" });
      }

      const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
      const key = `avatars/${wallet.slice(0, 6)}_${Date.now()}.${ext}`;

      // Read file into buffer with early size abort to prevent OOM
      const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
      let totalSize = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of data.file) {
        totalSize += (chunk as Buffer).length;
        if (totalSize > MAX_SIZE) {
          return reply.code(400).send({ error: "Image must be under 10 MB" });
        }
        chunks.push(chunk as Buffer);
      }
      const buffer = Buffer.concat(chunks);

      try {
        const { uploadToR2 } = await import("../config/r2");
        const publicUrl = await uploadToR2(key, buffer, contentType);

        await prisma.creator.update({
          where: { id: creator.id },
          data: { avatarUrl: publicUrl },
        });

        return { success: true, avatarUrl: publicUrl };
      } catch (err: any) {
        logger.error({ err }, "[Creator] R2 avatar upload failed");
        return reply.code(500).send({ error: err.message || "Upload failed" });
      }
    }
  );

  app.post<{
    Params: { id: string };
    Body: { handle?: string; symbol?: string };
  }>(
    "/:id/create-token",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const body = request.body || {};
      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your profile" });
      if (creator.tokenMint) return reply.code(409).send({ error: "Token already created" });
      if (!creator.offeredPct) return reply.code(400).send({ error: "offeredPct not set" });

      const handle = body.handle ?? creator.handle;
      const symbol = body.symbol ?? creator.handle.slice(0, 10).toUpperCase();

      // ── Build Metaplex-standard metadata URI via Pinata if configured ─────
      let metadataUri = "";
      const pinataKey = process.env.PINATA_API_KEY;
      const pinataSecret = process.env.PINATA_API_SECRET;

      if (pinataKey && pinataSecret && pinataKey !== "your-pinata-api-key") {
        try {
          const frontendUrl = process.env.FRONTEND_URL ?? "https://app.web3equity.io";
          const metadataJson = {
            name: creator.displayName,
            symbol,
            description: `Creator token for @${handle} on the Web3 Equity Platform`,
            ...(creator.avatarUrl ? { image: creator.avatarUrl } : {}),
            external_url: `${frontendUrl}/creators/${handle}`,
            attributes: [
              { trait_type: "Handle", value: `@${handle}` },
              { trait_type: "Platform", value: "Web3 Equity" },
            ],
          };

          const res = await axios.post(
            "https://api.pinata.cloud/pinning/pinJSONToIPFS",
            {
              pinataContent: metadataJson,
              pinataMetadata: { name: `creator-metadata-${handle}` },
            },
            {
              headers: {
                pinata_api_key: pinataKey,
                pinata_secret_api_key: pinataSecret,
              },
              timeout: 10_000,
            }
          );

          metadataUri = `ipfs://${res.data.IpfsHash}`;
          logger.info(`[Creator] Metadata uploaded to IPFS: ${metadataUri}`);
        } catch (err: any) {
          logger.warn({ err }, "[Creator] Pinata metadata upload failed — proceeding with empty URI");
        }
      }

      try {
        const result = await createCreatorToken(creator.walletAddress, handle, symbol, creator.offeredPct, metadataUri);

        // Lock retained shares in vesting vault immediately after token creation.
        // retained = 1_000_000_000 - offered(offeredPct%) - reserve(5%)
        const offeredShares = Math.floor(1_000_000_000 * creator.offeredPct / 100);
        const reserveShares = Math.floor(1_000_000_000 * 500 / 10_000); // 5%
        const retainedShares = BigInt(1_000_000_000 - offeredShares - reserveShares);

        const vestingAccountPda = await initializeVesting(
          creator.walletAddress,
          result.mint,
          retainedShares
        );

        const updated = await prisma.creator.update({
          where: { id },
          data: { tokenMint: result.mint, vestingAccountPda, hasVesting: true },
        });
        const { addMintToWebhook } = await import("../services/heliusWebhookService");
        addMintToWebhook(result.mint).catch((e) =>
          logger.warn({ err: e }, "[Creators] Helius webhook add mint failed")
        );

        // Publish NEW_CREATOR to Live Feed
        publishFeedItem({
          id: makeFeedId(),
          type: "NEW_CREATOR",
          timestamp: Date.now(),
          creatorHandle: updated.handle,
          creatorAvatarUrl: updated.avatarUrl ?? null,
          creatorMint: result.mint,
          payload: {
            displayName: updated.displayName,
            category: (updated as any).category ?? null,
            offeredPct: updated.offeredPct,
          },
        }).catch(() => { });

        return { success: true, mint: result.mint, creator: updated };
      } catch (err: unknown) {
        const e = err as { message?: string; logs?: unknown };
        const details = e.message || String(err);
        const logs = Array.isArray(e.logs) ? e.logs : undefined;
        if (logs?.length) logger.error({ logs }, "[Creator] Create token logs");
        return reply.code(500).send({
          error: "Token creation failed",
          details,
          ...(logs?.length && { logs }),
        });
      }
    }
  );

  // Creator self-serve valuation & IPO Launch
  app.post<{
    Params: { id: string };
  }>(
    "/:id/calculate-and-set-price",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;

      const creator = await prisma.creator.findUnique({
        where: { id },
        include: {
          metrics: { orderBy: { snapshotAt: "desc" }, take: 1 },
        },
      });

      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your profile" });

      if (!creator.tokenMint) {
        return reply.code(400).send({ error: "Token not created yet" });
      }
      if (!creator.offeredPct) {
        return reply.code(400).send({ error: "offeredPct not set" });
      }

      const solPriceUsd = await getSolPriceUsd();
      if (!solPriceUsd) {
        return reply.code(503).send({ error: "SOL price unavailable. Please try again shortly." });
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

        return { success: true, valuation, creator: updated };
      } catch (err: any) {
        return reply.code(500).send({ error: "Failed to set price", details: err.message });
      }
    }
  );

  app.post<{
    Params: { id: string };
    Body: { durationSeconds?: number; retentionTier?: string };
  }>(
    "/:id/launch-ipo",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const { durationSeconds, retentionTier } = request.body || {};

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your profile" });

      if (creator.status !== "VERIFIED_READY_FOR_IPO") {
        return reply.code(400).send({ error: "Price not calculated / not ready for IPO" });
      }

      // The creator chooses their own trust tier at launch: "high" keeps 50% of IPO proceeds
      // in escrow (released 25%/quarter as they pay dividends); "none" pays out 100% now.
      const tier = retentionTier === "high" ? "high" : "none";

      const duration = durationSeconds || 7 * 24 * 60 * 60;

      try {
        const result = await launchIpoV2WithRetry(creator.walletAddress, duration);

        const updated = await prisma.creator.update({
          where: { id },
          data: {
            status: "IPO_ACTIVE",
            ipoStartAt: new Date(result.startTs * 1000),
            ipoEndAt: new Date(result.endTs * 1000),
            poolStatePda: result.poolStatePda,
            marketProgramVersion: "v2",
            retentionTier: tier,
          },
        });

        // Publish IPO launch to activity feed
        const ipoTs = Date.now();
        publishActivity({
          type: "IPO_LAUNCHED",
          handle: updated.handle,
          label: `@${updated.handle}`,
          detail: `${updated.displayName} just launched their IPO`,
          timestamp: ipoTs,
        }).catch(() => { });

        publishFeedItem({
          id: makeFeedId(),
          type: "IPO_LAUNCHED",
          timestamp: ipoTs,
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
        logger.error({ err: err?.message ?? err }, "[Creator] launch-ipo failed after retries");
        return reply.code(500).send({
          error: "IPO launch failed — please try again",
          details: err?.message ?? String(err),
        });
      }
    }
  );

  // ── Pre-launch scheduling ──────────────────────────────────────────────────

  app.post<{
    Params: { id: string };
    Body: { preLaunchAt: string; tagline?: string; retentionTier?: string };
  }>(
    "/:id/schedule-pre-launch",
    {
      preHandler: [requireWalletAuth],
      schema: {
        body: {
          type: "object",
          required: ["preLaunchAt"],
          properties: {
            preLaunchAt: { type: "string" },
            tagline: { type: "string", maxLength: 200 },
            retentionTier: { type: "string" },
          },
        },
      },
    },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;
      const { preLaunchAt: preLaunchAtStr, tagline, retentionTier } = request.body;
      // The creator can pick High-Trust (50% retained) at schedule time. end_presale reads
      // creator.retentionTier when the pre-launch auto-launches, so persist the choice now.
      const tier = retentionTier === "high" ? "high" : "none";

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your profile" });
      if (creator.status !== "VERIFIED_READY_FOR_IPO") {
        return reply.code(400).send({ error: "Only available when status is VERIFIED_READY_FOR_IPO" });
      }

      const preLaunchAt = new Date(preLaunchAtStr);
      if (isNaN(preLaunchAt.getTime())) {
        return reply.code(400).send({ error: "Invalid preLaunchAt date" });
      }
      if (preLaunchAt <= new Date()) {
        return reply.code(400).send({ error: "preLaunchAt must be in the future" });
      }

      const updated = await prisma.creator.update({
        where: { id },
        data: {
          preLaunchEnabled: true,
          preLaunchAt,
          preLaunchTagline: tagline ?? null,
          retentionTier: tier,
        },
      });

      return { success: true, creator: updated };
    }
  );

  app.delete<{ Params: { id: string } }>(
    "/:id/schedule-pre-launch",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { id } = request.params;

      const creator = await prisma.creator.findUnique({ where: { id } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your profile" });

      const updated = await prisma.creator.update({
        where: { id },
        data: { preLaunchEnabled: false, preLaunchAt: null, preLaunchTagline: null },
      });

      return { success: true, creator: updated };
    }
  );

  // ── Creator Announcements ──────────────────────────────────────────────────

  // GET /:handle/announcements — public, returns all announcements for a creator
  app.get<{ Params: { handle: string } }>(
    "/:handle/announcements",
    async (request, reply) => {
      const { handle } = request.params;
      const creator = await prisma.creator.findUnique({
        where: { handle },
        select: { id: true },
      });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });

      const announcements = await prisma.creatorAnnouncement.findMany({
        where: { creatorId: creator.id },
        orderBy: { createdAt: "desc" },
        take: 50,
      });

      return { announcements };
    }
  );

  // POST /:handle/announcements — creator only
  app.post<{
    Params: { handle: string };
    Body: { title: string; body: string; minSharesRequired?: number };
  }>(
    "/:handle/announcements",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { handle } = request.params;
      const { title, body: bodyText, minSharesRequired } = request.body || {};

      if (!title?.trim() || !bodyText?.trim()) {
        return reply.code(400).send({ error: "title and body are required" });
      }
      if (title.length > 100) return reply.code(400).send({ error: "title max 100 chars" });
      if (bodyText.length > 2000) return reply.code(400).send({ error: "body max 2000 chars" });

      const creator = await prisma.creator.findUnique({ where: { handle } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const announcement = await prisma.creatorAnnouncement.create({
        data: {
          creatorId: creator.id,
          title: title.trim(),
          body: bodyText.trim(),
          minSharesRequired: minSharesRequired ? BigInt(minSharesRequired) : null,
        },
      });

      // Broadcast to activity feed — only public announcements (minSharesRequired = 0)
      if (!minSharesRequired || minSharesRequired === 0) {
        publishActivity({
          type: "ANNOUNCEMENT",
          handle: creator.handle,
          label: `@${creator.handle}`,
          detail: title.trim(),
          timestamp: Date.now(),
          minSharesRequired: 0,
        }).catch(() => {});
      }

      // Publish ALL announcements (public + gated) to Live Feed
      publishFeedItem({
        id: makeFeedId(),
        type: "ANNOUNCEMENT",
        timestamp: Date.now(),
        creatorHandle: creator.handle,
        creatorAvatarUrl: creator.avatarUrl ?? null,
        creatorMint: creator.tokenMint ?? null,
        payload: {
          announcementId: announcement.id,
          title: title.trim(),
          body: bodyText.trim(),
          minSharesRequired: minSharesRequired ?? 0,
        },
      }).catch(() => {});

      return { success: true, announcement };
    }
  );

  // DELETE /:handle/announcements/:id — creator only
  app.delete<{ Params: { handle: string; announcementId: string } }>(
    "/:handle/announcements/:announcementId",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { handle, announcementId } = request.params;

      const creator = await prisma.creator.findUnique({ where: { handle } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });
      if (creator.walletAddress !== req.wallet) {
        return reply.code(403).send({ error: "Not your creator profile" });
      }

      const ann = await prisma.creatorAnnouncement.findUnique({ where: { id: announcementId } });
      if (!ann || ann.creatorId !== creator.id) {
        return reply.code(404).send({ error: "Announcement not found" });
      }

      await prisma.creatorAnnouncement.delete({ where: { id: announcementId } });
      return { success: true };
    }
  );

  // GET /api/creators/earnings — creator fee earnings (IPO proceeds + trading fees)
  app.get(
    "/earnings",
    { preHandler: requireWalletAuth },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const creator = await prisma.creator.findUnique({
        where: { walletAddress: req.wallet },
        select: {
          tokenMint: true,
        },
      });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });

      if (!creator.tokenMint) {
        return {
          presaleSolRaised: 0,
          ipoReceivedSol: 0,
          feeEscrowSol: 0,
          retainedRemainingSol: 0,
          tradingFeesLifetime: 0,
          totalValueSol: 0,
        };
      }

      const { presaleSolRaised, tradingFeesEarned, feeEscrowSol, retainedRemainingSol } =
        await getPoolStateEarnings(creator.tokenMint);

      // Creator's gross IPO share is 95% of raised. For high-trust creators part of it is still
      // retained on-chain (releases 25%/quarter as dividends are paid), so what actually reached
      // the wallet = share − whatever is still retained. Low-trust: retained is 0 → full 95%.
      const creatorShareSol = presaleSolRaised * 0.95;
      const ipoReceivedSol = Math.max(0, creatorShareSol - retainedRemainingSol);
      const totalValueSol = ipoReceivedSol + feeEscrowSol + retainedRemainingSol;

      return {
        presaleSolRaised,
        ipoReceivedSol,
        feeEscrowSol,
        retainedRemainingSol,
        tradingFeesLifetime: tradingFeesEarned,
        totalValueSol,
      };
    }
  );

  // PATCH /api/creator/community-links — update Discord/Telegram links + min shares gate
  app.patch(
    "/community-links",
    { preHandler: requireWalletAuth },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { discordLink, telegramLink, communityMinShares, discussionMinShares } = request.body as {
        discordLink?: string;
        telegramLink?: string;
        communityMinShares?: number | null;
        discussionMinShares?: number | null;
      };

      const creator = await prisma.creator.findUnique({ where: { walletAddress: req.wallet } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });

      const updated = await prisma.creator.update({
        where: { id: creator.id },
        data: {
          discordLink: discordLink !== undefined ? (discordLink || null) : undefined,
          telegramLink: telegramLink !== undefined ? (telegramLink || null) : undefined,
          communityMinShares: communityMinShares !== undefined
            ? (communityMinShares != null ? BigInt(Math.round(Number(communityMinShares))) : null)
            : undefined,
          discussionMinShares: discussionMinShares !== undefined
            ? BigInt(Math.round(Number(discussionMinShares ?? 1)))
            : undefined,
        },
      });

      return { success: true, creator: updated };
    }
  );

  // Global search
  app.get<{ Querystring: { q: string } }>("/search", async (request) => {
    const { q } = request.query;
    if (!q || q.length < 2) return { creators: [] };
    const creators = await prisma.creator.findMany({
      where: {
        status: { in: ["LISTED", "IPO_ACTIVE"] },
        OR: [
          { handle: { contains: q, mode: "insensitive" } },
          { displayName: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 5,
      select: { handle: true, displayName: true, avatarUrl: true, status: true, tokenMint: true },
    });
    return { creators };
  });
}
