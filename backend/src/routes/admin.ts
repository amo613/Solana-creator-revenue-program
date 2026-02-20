import { FastifyInstance } from "fastify";

export async function adminRoutes(app: FastifyInstance) {
  // All admin routes require JWT authentication
  // app.addHook("preHandler", verifyAdmin);

  // POST /api/admin/creators/:id/verify — Verify revenue
  app.post("/creators/:id/verify", async (request, reply) => {
    // TODO: Update creator revenue verification in DB
    return { message: "Not implemented" };
  });

  // POST /api/admin/creators/:id/set-price — Set IPO price (calls on-chain)
  app.post("/creators/:id/set-price", async (request, reply) => {
    // TODO: Calculate valuation, call set_ipo_price on-chain
    return { message: "Not implemented" };
  });

  // POST /api/admin/creators/:id/launch-ipo — Start IPO (calls on-chain)
  app.post("/creators/:id/launch-ipo", async (request, reply) => {
    // TODO: Call initialize_creator on-chain, update DB status
    return { message: "Not implemented" };
  });

  // POST /api/admin/dividends/:creatorId/start-round — New dividend round
  app.post("/dividends/:creatorId/start-round", async (request, reply) => {
    // TODO: Create DividendRound in DB
    return { message: "Not implemented" };
  });

  // POST /api/admin/dividends/:roundId/snapshot — Trigger snapshot
  app.post("/dividends/:roundId/snapshot", async (request, reply) => {
    // TODO: Trigger snapshot job, build merkle tree
    return { message: "Not implemented" };
  });
}
