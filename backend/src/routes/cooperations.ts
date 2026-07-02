import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";
import { notify } from "../services/notificationService";

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

// Resolve which party a wallet is (for from/toType). Order: Agency > Brand > Creator.
async function partyTypeOf(wallet: string): Promise<"AGENCY" | "BRAND" | "CREATOR" | null> {
  const [agency, brand, creator] = await Promise.all([
    prisma.agency.findUnique({ where: { walletAddress: wallet }, select: { id: true } }),
    prisma.brand.findUnique({ where: { walletAddress: wallet }, select: { id: true } }),
    prisma.creator.findUnique({ where: { walletAddress: wallet }, select: { id: true } }),
  ]);
  if (agency) return "AGENCY";
  if (brand) return "BRAND";
  if (creator) return "CREATOR";
  return null;
}

export async function cooperationRoutes(app: FastifyInstance) {
  // ── POST / — send a cooperation request (campaign-bound is optional) ──
  app.post<{ Body: { toWallet: string; message: string; campaignId?: string } }>(
    "/",
    {
      preHandler: [requireWalletAuth],
      schema: {
        body: {
          type: "object",
          required: ["toWallet", "message"],
          properties: {
            toWallet: { type: "string", minLength: 1, maxLength: 100 },
            message: { type: "string", minLength: 1, maxLength: 2000 },
            campaignId: { type: "string", maxLength: 64 },
          },
        },
      },
    },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const fromWallet = req.wallet!;
      const { toWallet, message, campaignId } = request.body;
      if (toWallet === fromWallet) return reply.code(400).send({ error: "Cannot send to yourself" });

      const fromType = await partyTypeOf(fromWallet);
      if (!fromType) return reply.code(403).send({ error: "Set up a profile first" });
      const toType = await partyTypeOf(toWallet);
      if (!toType) return reply.code(404).send({ error: "Recipient not found" });

      const coop = await prisma.cooperationRequest.create({
        data: {
          fromWallet,
          fromType,
          toWallet,
          toType,
          message,
          campaignId: campaignId ?? null,
          status: "PENDING",
        },
      });

      notify(toWallet, "COOPERATION_REQUEST", {
        dedupeKey: `coop-req:${coop.id}`,
        payload: {
          subject: `New cooperation request`,
          badge: "COOPERATION",
          heading: `A ${fromType.toLowerCase()} wants to work with you`,
          body: `"${message}"`,
          ctaText: "View request →",
          ctaUrl: `${FRONTEND_URL}/marketplace/inbox`,
        },
      }).catch(() => null);

      return { ok: true, id: coop.id };
    }
  );

  // ── GET /me — inbox: ONE flat list, each row stamped with `direction` ──
  // Contract MUST match the frontend `CooperationRequest[]` + `direction` field (lib/agency.ts).
  app.get("/me", { preHandler: [requireWalletAuth] }, async (request) => {
    const req = request as AuthenticatedRequest;
    const wallet = req.wallet!;
    const [incoming, outgoing] = await Promise.all([
      prisma.cooperationRequest.findMany({ where: { toWallet: wallet }, orderBy: { createdAt: "desc" } }),
      prisma.cooperationRequest.findMany({ where: { fromWallet: wallet }, orderBy: { createdAt: "desc" } }),
    ]);
    return [
      ...incoming.map((r) => ({ ...r, direction: "incoming" as const })),
      ...outgoing.map((r) => ({ ...r, direction: "outgoing" as const })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  });

  // ── POST /:id/respond — recipient accepts/declines ──
  app.post<{ Params: { id: string }; Body: { accept: boolean } }>(
    "/:id/respond",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const coop = await prisma.cooperationRequest.findUnique({ where: { id: request.params.id } });
      if (!coop) return reply.code(404).send({ error: "Request not found" });
      if (coop.toWallet !== req.wallet!) return reply.code(403).send({ error: "Not yours to respond to" });
      if (coop.status !== "PENDING") {
        return reply.code(409).send({ error: `Already ${coop.status.toLowerCase()}` });
      }

      const accept = !!request.body?.accept;
      const updated = await prisma.cooperationRequest.update({
        where: { id: coop.id },
        data: { status: accept ? "ACCEPTED" : "DECLINED", respondedAt: new Date() },
      });

      notify(coop.fromWallet, accept ? "COOPERATION_ACCEPTED" : "COOPERATION_DECLINED", {
        dedupeKey: `coop-resp:${coop.id}`,
        payload: {
          subject: accept ? `Cooperation accepted` : `Cooperation declined`,
          badge: "COOPERATION",
          heading: accept ? "Your request was accepted" : "Your request was declined",
          body: accept
            ? `The recipient accepted your cooperation request. Take it from here.`
            : `The recipient declined your cooperation request.`,
          ctaText: "Open inbox →",
          ctaUrl: `${FRONTEND_URL}/marketplace/inbox`,
        },
      }).catch(() => null);

      return { ok: true, status: updated.status };
    }
  );
}
