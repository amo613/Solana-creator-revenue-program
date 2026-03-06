import prisma from "../config/database";
import logger from "../config/logger";

// Badge eligibility thresholds
const DIAMOND_HANDS_DAYS = 90;
const WHALE_TOP_N = 10;
const DIVIDEND_HUNTER_MIN_CLAIMS = 3;
const DIVERSIFIED_MIN_CREATORS = 5;
const OG_PLATFORM_DAYS = 30;

export type BadgeTypeKey =
    | "EARLY_BACKER"
    | "DIAMOND_HANDS"
    | "WHALE"
    | "DIVIDEND_HUNTER"
    | "DIVERSIFIED"
    | "OG";

async function awardBadge(
    walletAddress: string,
    badgeType: BadgeTypeKey,
    creatorId: string | null = null,
    metadata: Record<string, unknown> = {}
) {
    try {
        // Safe find-first check to prevent unique constraint crashes with null/"" mismatch
        const existing = await (prisma as any).badge.findFirst({
            where: {
                walletAddress,
                badgeType,
                creatorId, // Prisma safely handles null filtering here
            },
        });

        if (!existing) {
            await (prisma as any).badge.create({
                data: {
                    walletAddress,
                    badgeType,
                    creatorId,
                    metadata,
                },
            });
        }
    } catch (err: any) {
        // Unique constraint race — ignore
        if (!err?.message?.includes("Unique constraint")) {
            logger.error({ err }, `[BadgeJob] Failed to award ${badgeType} to ${walletAddress}`);
        }
    }
}

export async function runBadgeJob() {
    logger.info("[BadgeJob] Starting badge eligibility run");

    const now = new Date();

    // ── 1. EARLY_BACKER — bought in presale phase ─────────────────────────────
    const presaleBuyers = await prisma.tradeEvent.findMany({
        where: { phase: "PRESALE", isBuy: true },
        distinct: ["traderWallet", "creatorMint"],
        select: { traderWallet: true, creatorMint: true },
    });

    const creatorByMint = new Map<string, string>();
    const allMints = [...new Set(presaleBuyers.map((b) => b.creatorMint))];
    if (allMints.length > 0) {
        const creators = await prisma.creator.findMany({
            where: { tokenMint: { in: allMints } },
            select: { id: true, tokenMint: true },
        });
        creators.forEach((c) => {
            if (c.tokenMint) creatorByMint.set(c.tokenMint, c.id);
        });
    }

    for (const { traderWallet, creatorMint } of presaleBuyers) {
        const creatorId = creatorByMint.get(creatorMint) ?? null;
        await awardBadge(traderWallet, "EARLY_BACKER", creatorId, { creatorMint });
    }

    // ── 2. DIAMOND_HANDS — first buy >= 90 days ago, never sold ───────────────
    const cutoff90 = new Date(now.getTime() - DIAMOND_HANDS_DAYS * 86400_000);
    const earlyBuyers = await prisma.tradeEvent.groupBy({
        by: ["traderWallet", "creatorMint"],
        where: { isBuy: true, timestamp: { lte: cutoff90 } },
        _min: { timestamp: true },
    });

    const sellerSet = new Set(
        (
            await prisma.tradeEvent.findMany({
                where: { isBuy: false },
                select: { traderWallet: true, creatorMint: true },
            })
        ).map((s) => `${s.traderWallet}:${s.creatorMint}`)
    );

    for (const row of earlyBuyers) {
        const key = `${row.traderWallet}:${row.creatorMint}`;
        if (!sellerSet.has(key)) {
            const creatorId = creatorByMint.get(row.creatorMint) ?? null;
            await awardBadge(row.traderWallet, "DIAMOND_HANDS", creatorId, {
                heldSince: row._min.timestamp,
            });
        }
    }

    // ── 3. WHALE — currently in top-10 holders (by buy volume) per creator ────
    const allCreators = await prisma.creator.findMany({
        where: { tokenMint: { not: null } },
        select: { id: true, tokenMint: true },
    });

    for (const creator of allCreators) {
        if (!creator.tokenMint) continue;

        const buyVols = await prisma.tradeEvent.groupBy({
            by: ["traderWallet"],
            where: { creatorMint: creator.tokenMint, isBuy: true },
            _sum: { tokenAmount: true },
            orderBy: { _sum: { tokenAmount: "desc" } },
            take: WHALE_TOP_N,
        });

        for (const { traderWallet } of buyVols) {
            await awardBadge(traderWallet, "WHALE", creator.id, {
                creatorMint: creator.tokenMint,
            });
        }
    }

    // ── 4. DIVIDEND_HUNTER — claimed >= 3 dividend rounds ─────────────────────
    const claimCounts = await prisma.dividendClaim.groupBy({
        by: ["holderWallet"],
        where: { claimed: true },
        _count: { id: true },
    });

    for (const { holderWallet, _count } of claimCounts) {
        if (_count.id >= DIVIDEND_HUNTER_MIN_CLAIMS) {
            await awardBadge(holderWallet, "DIVIDEND_HUNTER", null, {
                claimedRounds: _count.id,
            });
        }
    }

    // ── 5. DIVERSIFIED — bought from >= 5 different creators ──────────────────
    const diverseCounts = await prisma.tradeEvent.groupBy({
        by: ["traderWallet"],
        where: { isBuy: true },
        _count: { creatorMint: true }, // distinct is approximate; groupBy creatorMint separately
    });

    // More accurate: group by wallet+mint
    const walletMints = await prisma.tradeEvent.findMany({
        where: { isBuy: true },
        distinct: ["traderWallet", "creatorMint"],
        select: { traderWallet: true, creatorMint: true },
    });

    const walletCreatorCount = new Map<string, number>();
    for (const { traderWallet } of walletMints) {
        walletCreatorCount.set(traderWallet, (walletCreatorCount.get(traderWallet) ?? 0) + 1);
    }

    for (const [wallet, count] of walletCreatorCount) {
        if (count >= DIVERSIFIED_MIN_CREATORS) {
            await awardBadge(wallet, "DIVERSIFIED", null, { creatorCount: count });
        }
    }

    // ── 6. OG — first trade within first 30 days of platform ──────────────────
    // So basically we find the first trade ever happend, and add 30 days to it.
    const oldestTrade = await prisma.tradeEvent.findFirst({
        orderBy: { timestamp: "asc" },
        select: { timestamp: true },
    });

    if (oldestTrade) {
        const ogCutoff = new Date(
            oldestTrade.timestamp.getTime() + OG_PLATFORM_DAYS * 86400_000
        );
        const ogTraders = await prisma.tradeEvent.findMany({
            where: { isBuy: true, timestamp: { lte: ogCutoff } },
            distinct: ["traderWallet"],
            select: { traderWallet: true },
        });
        for (const { traderWallet } of ogTraders) {
            await awardBadge(traderWallet, "OG", null, {
                joinedWithin: `${OG_PLATFORM_DAYS}d`,
            });
        }
    }

    logger.info("[BadgeJob] Badge run complete");
}

// Run daily at 03:00
export function startBadgeJob() {
    const INTERVAL_MS = 24 * 60 * 60 * 1000;

    async function tick() {
        try {
            await runBadgeJob();
        } catch (err) {
            logger.error({ err }, "[BadgeJob] Unhandled error");
        }
    }

    // Run once on startup (after a short delay so server is fully up)
    setTimeout(tick, 10_000);
    setInterval(tick, INTERVAL_MS);
    logger.info("[BadgeJob] Started (daily interval)");
}
