import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import redis from "../config/redis";

export async function leaderboardRoutes(app: FastifyInstance) {
  // Top creators by market cap, with volume and holder stats
  app.get<{
    Querystring: { period?: string };
  }>("/creators", async (request) => {
    const period = request.query.period ?? "all";
    const now = new Date();

    // Period filter for volume
    let since: Date | null = null;
    if (period === "7d") since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    else if (period === "30d") since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    // Fetch all listed/ipo creators
    const creators = await prisma.creator.findMany({
      where: { status: { in: ["LISTED", "IPO_ACTIVE"] } },
      select: {
        id: true,
        handle: true,
        displayName: true,
        avatarUrl: true,
        category: true,
        tokenMint: true,
        valuationUsd: true,
        retentionTier: true,
        dividendStreak: true,
        consecutiveDefaults: true,
        lastDefaultAt: true,
        feeAutoRouteEnabled: true,
      },
    });

    if (creators.length === 0) return { creators: [] };

    const mints = creators.filter((c) => c.tokenMint).map((c) => c.tokenMint!);

    // Volume per mint (filtered by period)
    const volumeRows = await prisma.tradeEvent.groupBy({
      by: ["creatorMint"],
      where: {
        creatorMint: { in: mints },
        ...(since ? { timestamp: { gte: since } } : {}),
      },
      _sum: { solAmount: true },
      _count: true,
    });
    const volumeByMint = new Map(volumeRows.map((r) => [r.creatorMint, { volume: r._sum.solAmount ?? 0n, trades: r._count }]));

    // Holder count per mint (distinct trader wallets with net positive balance)
    const holderRows = await prisma.tradeEvent.groupBy({
      by: ["creatorMint", "traderWallet"],
      where: { creatorMint: { in: mints } },
      _sum: { tokenAmount: true },
    });
    const holderCountByMint = new Map<string, number>();
    for (const r of holderRows) {
      // Only count as holder if net positive
      if ((r._sum.tokenAmount ?? 0n) > 0n) {
        holderCountByMint.set(r.creatorMint, (holderCountByMint.get(r.creatorMint) ?? 0) + 1);
      }
    }

    // Total dividends funded per creator
    const dividendRows = await prisma.dividendRound.groupBy({
      by: ["creatorId"],
      where: { status: "FUNDED", creatorId: { in: creators.map((c) => c.id) } },
      _sum: { totalPayoutUsdc: true },
    });
    const dividendsByCreatorId = new Map(dividendRows.map((r) => [r.creatorId, r._sum.totalPayoutUsdc ?? 0n]));

    // Get current price from Redis cache
    const pricePromises = mints.map(async (mint) => {
      const cached = await redis.get(`price:${mint}`);
      return [mint, cached ? BigInt(cached) : null] as const;
    });
    const priceEntries = await Promise.all(pricePromises);
    const priceByMint = new Map(priceEntries);

    // Build result
    const results = creators.map((c) => {
      const mint = c.tokenMint;
      const vol = mint ? volumeByMint.get(mint) : undefined;
      const price = mint ? priceByMint.get(mint) : null;
      const marketCapLamports = price ? price * 1_000_000_000n : null;

      return {
        handle: c.handle,
        displayName: c.displayName,
        avatarUrl: c.avatarUrl,
        category: c.category,
        tokenMint: c.tokenMint,
        marketCapLamports: marketCapLamports?.toString() ?? null,
        valuationUsd: c.valuationUsd?.toString() ?? null,
        volumeLamports: vol?.volume.toString() ?? "0",
        tradeCount: vol?.trades ?? 0,
        holders: mint ? (holderCountByMint.get(mint) ?? 0) : 0,
        dividendsPaidUsdc: dividendsByCreatorId.get(c.id)?.toString() ?? "0",
        // Trust signals (New-Distribution)
        retentionTier: c.retentionTier,
        dividendStreak: c.dividendStreak,
        consecutiveDefaults: c.consecutiveDefaults,
        lastDefaultAt: c.lastDefaultAt ? c.lastDefaultAt.toISOString() : null,
        feeAutoRouteEnabled: c.feeAutoRouteEnabled,
      };
    });

    // Sort by market cap only (don't mix lamports with USD cents — different units)
    results.sort((a, b) => {
      const aVal = a.marketCapLamports ? BigInt(a.marketCapLamports) : 0n;
      const bVal = b.marketCapLamports ? BigInt(b.marketCapLamports) : 0n;
      if (bVal > aVal) return 1;
      if (bVal < aVal) return -1;
      // Fallback: sort by volume if market cap is equal/missing
      const aVol = BigInt(a.volumeLamports);
      const bVol = BigInt(b.volumeLamports);
      if (bVol > aVol) return 1;
      if (bVol < aVol) return -1;
      return 0;
    });

    return {
      creators: results.slice(0, 50).map((c, i) => ({ ...c, rank: i + 1 })),
    };
  });

  // Top investors by trade volume
  app.get<{
    Querystring: { period?: string };
  }>("/investors", async (request) => {
    const period = request.query.period ?? "all";
    const now = new Date();

    let since: Date | null = null;
    if (period === "7d") since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    else if (period === "30d") since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const whereClause = since ? { timestamp: { gte: since } } : {};

    // Aggregate by trader wallet
    const volumeRows = await prisma.tradeEvent.groupBy({
      by: ["traderWallet"],
      where: whereClause,
      _sum: { solAmount: true },
      _count: true,
      orderBy: { _sum: { solAmount: "desc" } },
      take: 50,
    });

    if (volumeRows.length === 0) return { investors: [] };

    const wallets = volumeRows.map((r) => r.traderWallet);

    // Unique creators traded per wallet
    const uniqueCreatorsRows = await prisma.tradeEvent.groupBy({
      by: ["traderWallet", "creatorMint"],
      where: { traderWallet: { in: wallets }, ...whereClause },
    });
    const uniqueCreatorsByWallet = new Map<string, number>();
    for (const r of uniqueCreatorsRows) {
      uniqueCreatorsByWallet.set(r.traderWallet, (uniqueCreatorsByWallet.get(r.traderWallet) ?? 0) + 1);
    }

    // Total dividends claimed per wallet
    const dividendRows = await prisma.dividendClaim.groupBy({
      by: ["holderWallet"],
      where: { holderWallet: { in: wallets }, claimed: true },
      _sum: { claimAmountUsdc: true },
    });
    const dividendsByWallet = new Map(dividendRows.map((r) => [r.holderWallet, r._sum.claimAmountUsdc ?? 0n]));

    // Check if any of these wallets are creators
    const creatorProfiles = await prisma.creator.findMany({
      where: { walletAddress: { in: wallets } },
      select: { walletAddress: true, handle: true, displayName: true, avatarUrl: true },
    });
    const creatorByWallet = new Map(creatorProfiles.map((c) => [c.walletAddress, c]));

    return {
      investors: volumeRows.map((r, i) => {
        const creator = creatorByWallet.get(r.traderWallet);
        return {
          rank: i + 1,
          wallet: r.traderWallet,
          volumeLamports: (r._sum.solAmount ?? 0n).toString(),
          tradeCount: r._count,
          creatorsTraded: uniqueCreatorsByWallet.get(r.traderWallet) ?? 0,
          dividendsClaimedUsdc: dividendsByWallet.get(r.traderWallet)?.toString() ?? "0",
          creator: creator ? { handle: creator.handle, displayName: creator.displayName, avatarUrl: creator.avatarUrl } : null,
        };
      }),
    };
  });
}
