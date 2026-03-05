import { FastifyInstance } from "fastify";
import prisma from "../config/database";

export async function badgeRoutes(app: FastifyInstance) {
    // GET /api/badges/:wallet — all badges for a wallet
    app.get<{ Params: { wallet: string } }>("/:wallet", async (req, reply) => {
        const { wallet } = req.params;
        if (!wallet || wallet.length < 32) {
            return reply.status(400).send({ error: "Invalid wallet address" });
        }

        const badges = await (prisma as any).badge.findMany({
            where: { walletAddress: wallet },
            orderBy: { awardedAt: "asc" },
        });

        return reply.send({ badges });
    });
}
