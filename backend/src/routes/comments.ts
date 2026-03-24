import { FastifyInstance } from "fastify";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import prisma from "../config/database";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";
import { connection } from "../config/solana";

/** Fetch a wallet's balance for a given SPL Token-2022 mint. Returns 0n if account doesn't exist, throws on RPC errors. */
async function getOnChainBalance(wallet: string, mint: string): Promise<bigint> {
    const walletPk = new PublicKey(wallet);
    const mintPk = new PublicKey(mint);
    const ata = getAssociatedTokenAddressSync(mintPk, walletPk, false, TOKEN_2022_PROGRAM_ID);
    try {
        const info = await connection.getTokenAccountBalance(ata);
        return BigInt(info.value.amount);
    } catch (err: any) {
        // Account not found → user has 0 tokens (normal case)
        if (err?.message?.includes("could not find account") || err?.message?.includes("Invalid param")) {
            return 0n;
        }
        // RPC error → rethrow so the caller returns 500 instead of silently denying
        throw err;
    }
}

export async function commentRoutes(app: FastifyInstance) {
    // GET /api/comments/:creatorHandle — list comments (paginated, newest first)
    app.get<{ Params: { creatorHandle: string }; Querystring: { page?: string; limit?: string } }>(
        "/:creatorHandle",
        async (request, reply) => {
            const { creatorHandle } = request.params;
            const page = Math.max(1, parseInt(request.query.page || "1", 10));
            const limit = Math.min(50, Math.max(1, parseInt(request.query.limit || "20", 10)));
            const skip = (page - 1) * limit;

            const creator = await prisma.creator.findUnique({
                where: { handle: creatorHandle },
                select: { id: true, discussionMinShares: true, walletAddress: true },
            });
            if (!creator) return reply.code(404).send({ error: "Creator not found" });

            const [comments, totalCount] = await Promise.all([
                prisma.creatorComment.findMany({
                    where: { creatorId: creator.id },
                    orderBy: { createdAt: "desc" },
                    skip,
                    take: limit,
                }),
                prisma.creatorComment.count({ where: { creatorId: creator.id } }),
            ]);

            // Look up avatars for commenters who are also creators
            const wallets = [...new Set(comments.map((c) => c.walletAddress))];
            const creatorsWithAvatars = wallets.length > 0
                ? await prisma.creator.findMany({
                    where: { walletAddress: { in: wallets } },
                    select: { walletAddress: true, avatarUrl: true, handle: true },
                })
                : [];
            const avatarMap = new Map(creatorsWithAvatars.map((c) => [c.walletAddress, { avatarUrl: c.avatarUrl, handle: c.handle }]));

            const enrichedComments = comments.map((c) => ({
                ...c,
                sharesAtPost: c.sharesAtPost.toString(),
                commenterAvatarUrl: avatarMap.get(c.walletAddress)?.avatarUrl ?? null,
                commenterHandle: avatarMap.get(c.walletAddress)?.handle ?? null,
            }));

            return {
                comments: enrichedComments,
                totalCount,
                discussionMinShares: (creator.discussionMinShares ?? 1n).toString(),
                creatorWallet: creator.walletAddress,
            };
        }
    );

    // POST /api/comments/:creatorHandle — post a comment (wallet auth, balance gated)
    app.post<{ Params: { creatorHandle: string }; Body: { body: string } }>(
        "/:creatorHandle",
        { preHandler: [requireWalletAuth] },
        async (request: AuthenticatedRequest & { params: { creatorHandle: string }; body: { body: string } }, reply) => {
            const wallet = request.wallet!;
            const { creatorHandle } = request.params;
            const { body } = request.body || {};

            if (!body || typeof body !== "string" || body.trim().length === 0) {
                return reply.code(400).send({ error: "Comment body is required" });
            }
            if (body.length > 1000) {
                return reply.code(400).send({ error: "Comment too long (max 1000 chars)" });
            }

            const creator = await prisma.creator.findUnique({
                where: { handle: creatorHandle },
                select: { id: true, tokenMint: true, discussionMinShares: true },
            });
            if (!creator) return reply.code(404).send({ error: "Creator not found" });
            if (!creator.tokenMint) return reply.code(400).send({ error: "Creator has no token yet" });

            // Check on-chain balance
            let balance: bigint;
            try {
                balance = await getOnChainBalance(wallet, creator.tokenMint);
            } catch {
                return reply.code(502).send({ error: "Unable to verify token balance. Please try again." });
            }
            const minShares = creator.discussionMinShares ?? 1n;
            if (balance < minShares) {
                return reply.code(403).send({
                    error: `You need at least ${minShares} shares to post in this discussion`,
                });
            }

            // Fetch holdingSince from earliest buy TradeEvent
            const firstBuy = await prisma.tradeEvent.findFirst({
                where: { traderWallet: wallet, creatorMint: creator.tokenMint, isBuy: true },
                orderBy: { timestamp: "asc" },
                select: { timestamp: true },
            });

            const comment = await prisma.creatorComment.create({
                data: {
                    creatorId: creator.id,
                    walletAddress: wallet,
                    body: body.trim(),
                    sharesAtPost: balance,
                    holdingSince: firstBuy?.timestamp ?? null,
                },
            });

            return { id: comment.id };
        }
    );

    // DELETE /api/comments/:commentId — delete a comment (own comment or creator of the page)
    app.delete<{ Params: { commentId: string } }>(
        "/:commentId",
        { preHandler: [requireWalletAuth] },
        async (request: AuthenticatedRequest & { params: { commentId: string } }, reply) => {
            const wallet = request.wallet!;
            const { commentId } = request.params;

            const comment = await prisma.creatorComment.findUnique({
                where: { id: commentId },
                include: { creator: { select: { walletAddress: true } } },
            });
            if (!comment) return reply.code(404).send({ error: "Comment not found" });

            // Allow deletion by: comment author OR creator of the page
            const isAuthor = comment.walletAddress === wallet;
            const isCreator = comment.creator.walletAddress === wallet;
            if (!isAuthor && !isCreator) {
                return reply.code(403).send({ error: "Not authorized to delete this comment" });
            }

            await prisma.creatorComment.delete({ where: { id: commentId } });

            return { success: true };
        }
    );
}
