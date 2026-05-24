import prisma from "../config/database";
import redis from "../config/redis";
import logger from "../config/logger";

// Top N creators per bundle
const BUNDLE_TOP_N = 5;

// Category bundles — one per creator category
const CATEGORY_NAMES: Record<string, { name: string; description: string }> = {
  Gaming:        { name: "Gaming Creators",        description: "Top 5 gaming creators by market cap" },
  Finance:       { name: "Finance Creators",       description: "Top 5 finance creators by market cap" },
  Music:         { name: "Music Creators",         description: "Top 5 music creators by market cap" },
  Entertainment: { name: "Entertainment Creators", description: "Top 5 entertainment creators by market cap" },
  Tech:          { name: "Tech Creators",          description: "Top 5 tech creators by market cap" },
  Lifestyle:     { name: "Lifestyle Creators",     description: "Top 5 lifestyle creators by market cap" },
  Fitness:       { name: "Fitness Creators",       description: "Top 5 fitness creators by market cap" },
  Education:     { name: "Education Creators",     description: "Top 5 education creators by market cap" },
  Beauty:        { name: "Beauty Creators",        description: "Top 5 beauty creators by market cap" },
  Food:          { name: "Food Creators",          description: "Top 5 food creators by market cap" },
  Travel:        { name: "Travel Creators",        description: "Top 5 travel creators by market cap" },
  Comedy:        { name: "Comedy Creators",        description: "Top 5 comedy creators by market cap" },
  News:          { name: "News Creators",          description: "Top 5 news creators by market cap" },
  Science:       { name: "Science Creators",       description: "Top 5 science creators by market cap" },
  Art:           { name: "Art Creators",           description: "Top 5 art creators by market cap" },
  Other:         { name: "Other Creators",         description: "Top 5 other creators by market cap" },
};

// Performance bundles
const PERFORMANCE_BUNDLES = [
  {
    slug: "rising-stars",
    name: "Rising Stars",
    description: "Creators with the highest subscriber growth in the last 30 days",
    rule: "metric:subscriberGrowth",
  },
  {
    slug: "dividend-kings",
    name: "Dividend Kings",
    description: "Creators with the highest verified revenue and dividend history",
    rule: "metric:dividendYield",
  },
  {
    slug: "new-listings",
    name: "New Listings",
    description: "The 5 most recently listed creators on the platform",
    rule: "metric:newListings",
  },
  {
    slug: "top-volume",
    name: "Top Volume",
    description: "Highest trading volume over the last 7 days",
    rule: "metric:volume7d",
  },
];

/** Get current price in lamports for a creator from Redis cache or latest trade */
async function getCreatorPrice(tokenMint: string, ipoPriceLamports: bigint | null): Promise<bigint> {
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

/** Calculate market cap: price × offeredShares (proxy for float market cap) */
async function getCreatorMarketCap(creator: {
  tokenMint: string | null;
  ipoPricePerShareLamports: bigint | null;
  offeredShares: bigint | null;
}): Promise<bigint> {
  if (!creator.tokenMint || !creator.offeredShares) return 0n;
  const price = await getCreatorPrice(creator.tokenMint, creator.ipoPricePerShareLamports);
  return price * creator.offeredShares;
}

async function upsertBundle(
  slug: string,
  name: string,
  description: string,
  type: "CATEGORY" | "PERFORMANCE",
  rule: string,
  creatorIds: string[],
) {
  if (creatorIds.length === 0) return;

  const weightPct = Math.floor(100 / creatorIds.length);

  await prisma.$transaction(async (tx) => {
    // Upsert the bundle itself
    const bundle = await tx.bundle.upsert({
      where: { slug },
      create: { slug, name, description, type, rule, isActive: true, refreshedAt: new Date() },
      update: { name, description, isActive: true, refreshedAt: new Date() },
    });

    // Replace all items
    await tx.bundleItem.deleteMany({ where: { bundleId: bundle.id } });
    await tx.bundleItem.createMany({
      data: creatorIds.map((creatorId, i) => ({
        bundleId: bundle.id,
        creatorId,
        rank: i + 1,
        weightPct,
      })),
    });
  });
}

export async function runBundleRefreshJob() {
  logger.info("[BundleRefreshJob] Starting bundle refresh");

  const listedCreators = await prisma.creator.findMany({
    where: { status: "LISTED", tokenMint: { not: null } },
    select: {
      id: true,
      category: true,
      tokenMint: true,
      offeredShares: true,
      ipoPricePerShareLamports: true,
      ammLiveAt: true,
      createdAt: true,
    },
  });

  if (listedCreators.length === 0) {
    logger.info("[BundleRefreshJob] No listed creators found, skipping");
    return;
  }

  // ── 1. Category Bundles ───────────────────────────────────────────────────
  // Group creators by category
  const byCategory = new Map<string, typeof listedCreators>();
  for (const c of listedCreators) {
    const cat = c.category || "Other";
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat)!.push(c);
  }

  for (const [category, creators] of byCategory) {
    if (creators.length === 0) continue;

    // Sort by market cap descending
    const withMarketCap = await Promise.all(
      creators.map(async (c) => ({ c, marketCap: await getCreatorMarketCap(c) }))
    );
    withMarketCap.sort((a, b) => (b.marketCap > a.marketCap ? 1 : -1));

    const topN = withMarketCap.slice(0, BUNDLE_TOP_N).map((x) => x.c.id);
    const slug = `category-${category.toLowerCase().replace(/\s+/g, "-")}`;
    const meta = CATEGORY_NAMES[category] ?? {
      name: `${category} Creators`,
      description: `Top ${BUNDLE_TOP_N} ${category.toLowerCase()} creators by market cap`,
    };

    await upsertBundle(slug, meta.name, meta.description, "CATEGORY", `category:${category}`, topN);
  }

  // ── 2. Performance: Rising Stars (subscriber growth 30d) ─────────────────
  const metricsGrowth = await prisma.creatorMetrics.findMany({
    where: {
      creator: { status: "LISTED" },
      snapshotAt: { gte: new Date(Date.now() - 30 * 86400_000) },
      subscriberGrowthPctLastMonth: { not: null },
    },
    orderBy: { subscriberGrowthPctLastMonth: "desc" },
    distinct: ["creatorId"],
    select: { creatorId: true, subscriberGrowthPctLastMonth: true },
    take: BUNDLE_TOP_N,
  });

  if (metricsGrowth.length > 0) {
    await upsertBundle(
      "rising-stars",
      "Rising Stars",
      "Creators with the highest subscriber growth in the last 30 days",
      "PERFORMANCE",
      "metric:subscriberGrowth",
      metricsGrowth.map((m) => m.creatorId),
    );
  }

  // ── 3. Performance: Dividend Kings (highest total actually paid out) ────────
  // Sort by SUM(totalPayoutUsdc) across all FUNDED rounds — reflects real dividend history,
  // not self-declared revenue.
  const creatorsWithDividends = await prisma.creator.findMany({
    where: {
      status: "LISTED",
      dividendRounds: { some: { status: "FUNDED" } },
    },
    select: {
      id: true,
      dividendRounds: {
        where: { status: "FUNDED" },
        select: { totalPayoutUsdc: true },
      },
    },
  });

  // Aggregate total payout per creator and sort descending
  const rankedDividendKings = creatorsWithDividends
    .map((c) => ({
      id: c.id,
      totalPaid: c.dividendRounds.reduce(
        (sum, r) => sum + (r.totalPayoutUsdc ?? 0n),
        0n
      ),
    }))
    .filter((c) => c.totalPaid > 0n)
    .sort((a, b) => (b.totalPaid > a.totalPaid ? 1 : -1))
    .slice(0, BUNDLE_TOP_N);

  if (rankedDividendKings.length > 0) {
    await upsertBundle(
      "dividend-kings",
      "Dividend Kings",
      "Creators with the highest total dividend payouts to holders",
      "PERFORMANCE",
      "metric:dividendYield",
      rankedDividendKings.map((c) => c.id),
    );
  }

  // ── 4. Performance: New Listings (most recently listed) ───────────────────
  // Require ammLiveAt to be set — older creators without a recorded AMM launch date
  // would sort unpredictably with nulls and don't belong in "New Listings".
  const newListings = await prisma.creator.findMany({
    where: {
      status: "LISTED",
      ammLiveAt: { not: null },
    },
    orderBy: { ammLiveAt: "desc" },
    take: BUNDLE_TOP_N,
    select: { id: true },
  });

  if (newListings.length > 0) {
    await upsertBundle(
      "new-listings",
      "New Listings",
      "The most recently listed creators on the platform",
      "PERFORMANCE",
      "metric:newListings",
      newListings.map((c) => c.id),
    );
  }

  // ── 5. Performance: Top Volume 7d ────────────────────────────────────────
  const since7d = new Date(Date.now() - 7 * 86400_000);
  const volumeRows = await prisma.tradeEvent.groupBy({
    by: ["creatorMint"],
    where: { timestamp: { gte: since7d } },
    _sum: { solAmount: true },
    orderBy: { _sum: { solAmount: "desc" } },
    take: BUNDLE_TOP_N,
  });

  const volumeCreators: string[] = [];
  for (const row of volumeRows) {
    const c = listedCreators.find((x) => x.tokenMint === row.creatorMint);
    if (c) volumeCreators.push(c.id);
  }

  if (volumeCreators.length > 0) {
    await upsertBundle(
      "top-volume",
      "Top Volume",
      "Highest trading volume over the last 7 days",
      "PERFORMANCE",
      "metric:volume7d",
      volumeCreators,
    );
  }

  // Mark inactive bundles where no creators qualify anymore.
  // Only include performance bundle slugs when they actually had qualifying creators.
  const activeSlugs = [
    ...Array.from(byCategory.keys()).map(
      (c) => `category-${c.toLowerCase().replace(/\s+/g, "-")}`
    ),
    ...(metricsGrowth.length > 0 ? ["rising-stars"] : []),
    ...(rankedDividendKings.length > 0 ? ["dividend-kings"] : []),
    ...(newListings.length > 0 ? ["new-listings"] : []),
    ...(volumeCreators.length > 0 ? ["top-volume"] : []),
  ];

  // Deactivate bundles that are no longer valid (e.g. category has 0 LISTED creators)
  await prisma.bundle.updateMany({
    where: { slug: { notIn: activeSlugs } },
    data: { isActive: false },
  });

  logger.info("[BundleRefreshJob] Bundle refresh complete");
}

export function startBundleRefreshJob() {
  const INTERVAL_MS = 24 * 60 * 60 * 1000; // daily

  async function tick() {
    const MAX_ATTEMPTS = 3;
    const RETRY_DELAY_MS = 10_000;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        await runBundleRefreshJob();
        return;
      } catch (err) {
        if (attempt < MAX_ATTEMPTS) {
          logger.warn({ err, attempt }, `[BundleRefreshJob] Attempt ${attempt} failed, retrying in ${RETRY_DELAY_MS / 1000}s`);
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        } else {
          logger.error({ err }, "[BundleRefreshJob] All attempts failed");
        }
      }
    }
  }

  setTimeout(tick, 15_000); // run shortly after startup
  setInterval(tick, INTERVAL_MS);
  logger.info("[BundleRefreshJob] Started (daily interval)");
}
