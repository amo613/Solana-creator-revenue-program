import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import redis from "../config/redis";

const CACHE_TTL = 120; // 2 min cache per bundle

interface BundleItemWithCreator {
  id: string;
  rank: number;
  weightPct: number;
  creator: {
    id: string;
    handle: string;
    displayName: string;
    avatarUrl: string | null;
    tokenMint: string | null;
    offeredShares: string | null;
    ipoPricePerShareLamports: string | null;
    category: string;
    status: string;
  };
  currentPriceLamports: string;
  marketCapLamports: string;
  changePct24h: number;
}

async function getCreatorPrice(tokenMint: string | null, ipoPriceLamports: bigint | null): Promise<bigint> {
  if (!tokenMint) return ipoPriceLamports ?? 0n;
  try {
    const cached = await redis.get(`price:${tokenMint}`);
    if (cached) {
      const parsed = JSON.parse(cached);
      const p = BigInt(parsed.pricePerToken ?? "0");
      if (p > 0n) return p;
    }
  } catch { /* ignore */ }

  const latest = await prisma.tradeEvent.findFirst({
    where: { creatorMint: tokenMint },
    orderBy: { timestamp: "desc" },
    select: { pricePerToken: true },
  });
  if (latest?.pricePerToken && latest.pricePerToken > 0n) return latest.pricePerToken;
  return ipoPriceLamports ?? 0n;
}

async function getChange24h(tokenMint: string | null): Promise<number> {
  if (!tokenMint) return 0;
  const since24h = new Date(Date.now() - 24 * 3600_000);

  const [latest, oldest24h] = await Promise.all([
    prisma.tradeEvent.findFirst({
      where: { creatorMint: tokenMint },
      orderBy: { timestamp: "desc" },
      select: { pricePerToken: true },
    }),
    prisma.tradeEvent.findFirst({
      where: { creatorMint: tokenMint, timestamp: { lte: since24h } },
      orderBy: { timestamp: "desc" },
      select: { pricePerToken: true },
    }),
  ]);

  if (!latest || !oldest24h) return 0;
  const now = Number(latest.pricePerToken);
  const then = Number(oldest24h.pricePerToken);
  if (then === 0) return 0;
  return Math.round(((now - then) / then) * 10000) / 100;
}

async function enrichBundleItems(
  items: Array<{
    id: string;
    rank: number;
    weightPct: number;
    creator: {
      id: string;
      handle: string;
      displayName: string;
      avatarUrl: string | null;
      tokenMint: string | null;
      offeredShares: bigint | null;
      ipoPricePerShareLamports: bigint | null;
      category: string;
      status: string;
    };
  }>
): Promise<BundleItemWithCreator[]> {
  return Promise.all(
    items.map(async (item) => {
      const ipoPriceBigInt = item.creator.ipoPricePerShareLamports != null ? BigInt(item.creator.ipoPricePerShareLamports) : null;
      const offeredSharesBigInt = item.creator.offeredShares != null ? BigInt(item.creator.offeredShares) : null;
      const price = await getCreatorPrice(item.creator.tokenMint, ipoPriceBigInt);
      const marketCap = offeredSharesBigInt ? price * offeredSharesBigInt : 0n;
      const changePct24h = await getChange24h(item.creator.tokenMint);
      return {
        id: item.id,
        rank: item.rank,
        weightPct: item.weightPct,
        creator: {
          id: item.creator.id,
          handle: item.creator.handle,
          displayName: item.creator.displayName,
          avatarUrl: item.creator.avatarUrl,
          tokenMint: item.creator.tokenMint,
          offeredShares: item.creator.offeredShares?.toString() ?? null,
          ipoPricePerShareLamports: item.creator.ipoPricePerShareLamports?.toString() ?? null,
          category: item.creator.category,
          status: item.creator.status,
        },
        currentPriceLamports: price.toString(),
        marketCapLamports: marketCap.toString(),
        changePct24h,
      };
    })
  );
}

export async function bundleRoutes(app: FastifyInstance) {

  // GET /api/bundles — list all active bundles with summary
  app.get("/", async (_req, _reply) => {
    const cacheKey = "bundles:list";
    const cached = await redis.get(cacheKey);
    if (cached) {
      try { return JSON.parse(cached); } catch { /* ignore */ }
    }

    const bundles = await prisma.bundle.findMany({
      where: { isActive: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
      include: {
        items: {
          orderBy: { rank: "asc" },
          include: {
            creator: {
              select: {
                id: true,
                handle: true,
                displayName: true,
                avatarUrl: true,
                tokenMint: true,
                offeredShares: true,
                ipoPricePerShareLamports: true,
                category: true,
                status: true,
              },
            },
          },
        },
      },
    });

    const enriched = await Promise.all(
      bundles.map(async (bundle) => {
        const items = await enrichBundleItems(bundle.items);
        // Weighted average 24h change
        const performance24h =
          items.length > 0
            ? Math.round(
                (items.reduce((sum, item) => sum + item.changePct24h * item.weightPct, 0) / 100) * 100
              ) / 100
            : 0;
        return {
          id: bundle.id,
          slug: bundle.slug,
          name: bundle.name,
          description: bundle.description,
          type: bundle.type,
          rule: bundle.rule,
          refreshedAt: bundle.refreshedAt,
          itemCount: items.length,
          performance24h,
          // Avatar preview (first 5 items)
          avatarPreviews: items.slice(0, 5).map((i) => ({
            handle: i.creator.handle,
            avatarUrl: i.creator.avatarUrl,
          })),
        };
      })
    );

    const result = { bundles: enriched };
    try { await redis.set(cacheKey, JSON.stringify(result), "EX", CACHE_TTL); } catch { /* ignore */ }
    return result;
  });

  // GET /api/bundles/:slug — full bundle detail with enriched items
  app.get<{ Params: { slug: string } }>("/:slug", async (request, reply) => {
    const { slug } = request.params;
    const cacheKey = `bundles:detail:${slug}`;
    const cached = await redis.get(cacheKey);
    if (cached) {
      try { return JSON.parse(cached); } catch { /* ignore */ }
    }

    const bundle = await prisma.bundle.findUnique({
      where: { slug },
      include: {
        items: {
          orderBy: { rank: "asc" },
          include: {
            creator: {
              select: {
                id: true,
                handle: true,
                displayName: true,
                avatarUrl: true,
                tokenMint: true,
                offeredShares: true,
                ipoPricePerShareLamports: true,
                category: true,
                status: true,
              },
            },
          },
        },
      },
    });

    if (!bundle || !bundle.isActive) {
      return reply.code(404).send({ error: "Bundle not found" });
    }

    const items = await enrichBundleItems(bundle.items);

    const performance24h =
      items.length > 0
        ? Math.round(
            (items.reduce((sum, item) => sum + item.changePct24h * item.weightPct, 0) / 100) * 100
          ) / 100
        : 0;

    const result = {
      bundle: {
        id: bundle.id,
        slug: bundle.slug,
        name: bundle.name,
        description: bundle.description,
        type: bundle.type,
        rule: bundle.rule,
        refreshedAt: bundle.refreshedAt,
        performance24h,
        items,
      },
    };

    try { await redis.set(cacheKey, JSON.stringify(result), "EX", CACHE_TTL); } catch { /* ignore */ }
    return result;
  });
}
