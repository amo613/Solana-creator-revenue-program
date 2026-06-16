import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import redis from "../config/redis";
import logger from "../config/logger";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";

const LAMPORTS_PER_SOL = 1_000_000_000n;

export async function alertRoutes(app: FastifyInstance) {
  // GET /api/alerts — all active (non-triggered) alerts for the authenticated wallet
  app.get(
    "/",
    { preHandler: [requireWalletAuth] },
    async (request: AuthenticatedRequest) => {
      const wallet = request.wallet!;
      const alerts = await prisma.priceAlert.findMany({
        where: { walletAddress: wallet, triggered: false },
        orderBy: { createdAt: "desc" },
      });
      return { alerts };
    }
  );

  // POST /api/alerts — create a new price alert
  app.post<{
    Body: {
      creatorMint: string;
      creatorHandle: string;
      targetPriceSol: number; // UI sends SOL decimals
      direction: "ABOVE" | "BELOW";
    };
  }>(
    "/",
    { preHandler: [requireWalletAuth] },
    async (request: AuthenticatedRequest & { body: any }, reply) => {
      const wallet = request.wallet!;
      const { creatorMint, creatorHandle, targetPriceSol, direction } = request.body;

      if (!creatorMint || !creatorHandle || targetPriceSol == null || !direction) {
        return reply.code(400).send({ error: "Missing required fields" });
      }
      if (!["ABOVE", "BELOW"].includes(direction)) {
        return reply.code(400).send({ error: "direction must be ABOVE or BELOW" });
      }
      if (typeof targetPriceSol !== "number" || targetPriceSol <= 0) {
        return reply.code(400).send({ error: "targetPriceSol must be a positive number" });
      }

      // Convert SOL to lamports (bigint)
      const targetPrice = BigInt(Math.round(targetPriceSol * Number(LAMPORTS_PER_SOL)));

      const alert = await prisma.priceAlert.create({
        data: {
          walletAddress: wallet,
          creatorMint,
          creatorHandle,
          targetPrice,
          direction,
        },
      });

      return { success: true, alert };
    }
  );

  // DELETE /api/alerts/:id — delete own alert
  app.delete<{ Params: { id: string } }>(
    "/:id",
    { preHandler: [requireWalletAuth] },
    async (request: AuthenticatedRequest & { params: { id: string } }, reply) => {
      const wallet = request.wallet!;
      const { id } = request.params;

      const alert = await prisma.priceAlert.findUnique({ where: { id } });
      if (!alert) return reply.code(404).send({ error: "Alert not found" });
      if (alert.walletAddress !== wallet) return reply.code(403).send({ error: "Forbidden" });

      await prisma.priceAlert.delete({ where: { id } });
      return { success: true };
    }
  );

  // GET /api/alerts/ws — WebSocket for real-time alert push
  // Query: ?wallet=<publicKey>
  app.get("/ws", { websocket: true }, (socket, request) => {
    const url = new URL(request.url, "http://localhost");
    const wallet = url.searchParams.get("wallet");

    if (!wallet) {
      socket.send(JSON.stringify({ error: "wallet query parameter required" }));
      socket.close();
      return;
    }

    // alerts: = price-alert pushes (alertService); notifs: = the general notification
    // fan-out (notify() in-app channel — dividends, IPO, deals, …). One socket, both.
    const channels = [`alerts:${wallet}`, `notifs:${wallet}`];

    const sub = redis.duplicate();
    let closed = false;

    // Dedup: prevent sending the same alert twice (e.g. if Redis delivers it and
    // the client reconnects within the same session).
    const sentIds = new Set<string>();

    function sendAlert(message: string) {
      if (closed || socket.readyState !== socket.OPEN) return;
      try {
        const payload = JSON.parse(message);
        if (payload.alertId) {
          if (sentIds.has(payload.alertId)) return;
          sentIds.add(payload.alertId);
        }
      } catch { /* ignore */ }
      socket.send(message);
    }

    sub.subscribe(...channels, (err) => {
      if (err) logger.error({ err }, "[AlertsWS] subscribe error");
    });

    sub.on("message", (_ch: string, message: string) => {
      sendAlert(message);
    });

    socket.on("close", () => {
      closed = true;
      sub.unsubscribe(...channels).catch(() => {});
      sub.quit().catch(() => {});
    });

    socket.on("error", () => {
      closed = true;
      sub.unsubscribe(...channels).catch(() => {});
      sub.quit().catch(() => {});
    });
  });
}
