import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import redis from "../config/redis";
import logger from "../config/logger";

const CACHE_KEY = "platform:stats";
const CACHE_TTL = 300; // 5 minutes

interface PlatformStats {
    creatorsListed: number;
    totalHolders: number;
    volumeTradedSol: number;
    activeIpos: number;
}

async function computeStats(): Promise<PlatformStats> {
    const [creatorsListed, activeIpos, holdersAgg, volumeAgg] = await Promise.all([
        prisma.creator.count({
            where: { status: { in: ["LISTED", "IPO_ACTIVE"] } },
        }),
        prisma.creator.count({
            where: { status: "IPO_ACTIVE" },
        }),
        prisma.tradeEvent.findMany({
            select: { traderWallet: true },
            distinct: ["traderWallet"],
        }),
        prisma.tradeEvent.aggregate({
            _sum: { solAmount: true },
        }),
    ]);

    const totalHolders = holdersAgg.length;
    const rawSol = volumeAgg._sum.solAmount ?? BigInt(0);
    const volumeTradedSol = Number(rawSol) / 1e9;

    return { creatorsListed, totalHolders, volumeTradedSol, activeIpos };
}

export async function platformRoutes(app: FastifyInstance) {
    app.get("/stats", async (_req, reply) => {
        try {
            const cached = await redis.get(CACHE_KEY);
            if (cached) {
                return reply.send(JSON.parse(cached));
            }

            const stats = await computeStats();
            await redis.setex(CACHE_KEY, CACHE_TTL, JSON.stringify(stats));
            return reply.send(stats);
        } catch (err) {
            logger.error({ err }, "[Platform] stats error");
            return reply.code(500).send({ error: "Failed to load stats" });
        }
    });
}
