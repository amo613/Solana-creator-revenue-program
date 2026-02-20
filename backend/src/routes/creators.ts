import { FastifyInstance } from "fastify";

export async function creatorRoutes(app: FastifyInstance) {
  // GET /api/creators — All listed creators with pagination
  app.get("/", async (request, reply) => {
    // TODO: Query creators from DB with status LISTED
    return { creators: [], total: 0 };
  });

  // GET /api/creators/:handle — Creator profile + current metrics
  app.get("/:handle", async (request, reply) => {
    const { handle } = request.params as { handle: string };
    // TODO: Query creator by handle, include latest metrics
    return { handle, message: "Not implemented" };
  });

  // POST /api/creators/register — New creator registration (wallet auth)
  app.post("/register", async (request, reply) => {
    // TODO: Validate wallet signature, create creator in DB
    return { message: "Not implemented" };
  });

  // POST /api/creators/:id/connect-social — OAuth for YouTube/Twitch etc.
  app.post("/:id/connect-social", async (request, reply) => {
    // TODO: Handle OAuth callback, store social platform IDs
    return { message: "Not implemented" };
  });

  // GET /api/creators/:id/valuation — Calculated valuation (admin use)
  app.get("/:id/valuation", async (request, reply) => {
    // TODO: Calculate valuation using valuationService
    return { message: "Not implemented" };
  });
}
