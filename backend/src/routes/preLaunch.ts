import { FastifyInstance } from "fastify";
import { randomUUID } from "crypto";
import prisma from "../config/database";
import logger from "../config/logger";

export async function preLaunchRoutes(app: FastifyInstance) {
    // Public: get pre-launch page data
    app.get<{ Params: { handle: string } }>(
        "/:handle",
        async (request, reply) => {
            const { handle } = request.params;

            const creator = await prisma.creator.findUnique({
                where: { handle },
                select: {
                    id: true,
                    handle: true,
                    displayName: true,
                    avatarUrl: true,
                    preLaunchEnabled: true,
                    preLaunchAt: true,
                    preLaunchTagline: true,
                    status: true,
                    _count: { select: { preLaunchSubscribers: true } },
                },
            });

            if (!creator || !creator.preLaunchEnabled || !creator.preLaunchAt) {
                return reply.code(404).send({ error: "Pre-launch page not found" });
            }

            return {
                handle: creator.handle,
                displayName: creator.displayName,
                avatarUrl: creator.avatarUrl,
                tagline: creator.preLaunchTagline,
                preLaunchAt: creator.preLaunchAt,
                subscriberCount: creator._count.preLaunchSubscribers,
                status: creator.status,
            };
        }
    );

    // Public: subscribe with email
    app.post<{
        Params: { handle: string };
        Body: { email: string };
    }>(
        "/:handle/subscribe",
        {
            schema: {
                body: {
                    type: "object",
                    required: ["email"],
                    properties: {
                        email: { type: "string", format: "email", maxLength: 255 },
                    },
                },
            },
        },
        async (request, reply) => {
            const { handle } = request.params;
            const { email } = request.body;

            const creator = await prisma.creator.findUnique({
                where: { handle },
                select: { id: true, preLaunchEnabled: true, preLaunchAt: true },
            });

            if (!creator || !creator.preLaunchEnabled || !creator.preLaunchAt) {
                return reply.code(404).send({ error: "Pre-launch page not found" });
            }

            if (creator.preLaunchAt <= new Date()) {
                return reply.code(400).send({ error: "IPO has already launched" });
            }

            try {
                await prisma.preLaunchSubscriber.create({
                    data: {
                        creatorId: creator.id,
                        email: email.toLowerCase().trim(),
                        unsubscribeToken: randomUUID(),
                    },
                });
            } catch (err: any) {
                // Unique constraint = already subscribed → treat as success
                if (err.code === "P2002") {
                    return { success: true, alreadySubscribed: true };
                }
                throw err;
            }

            return { success: true, alreadySubscribed: false };
        }
    );

    // Public: unsubscribe via token in email link
    app.get<{ Params: { handle: string; token: string } }>(
        "/:handle/unsubscribe/:token",
        async (request, reply) => {
            const { token } = request.params;
            try {
                await prisma.preLaunchSubscriber.delete({
                    where: { unsubscribeToken: token },
                });
            } catch {
                // ignore if not found
            }
            const frontendUrl = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
            return reply.redirect(`${frontendUrl}/?unsubscribed=1`);
        }
    );
}
