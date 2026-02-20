import { FastifyInstance } from "fastify";

export async function dividendRoutes(app: FastifyInstance) {
  // GET /api/dividends/:creatorId — All dividend rounds
  app.get("/:creatorId", async (request, reply) => {
    const { creatorId } = request.params as { creatorId: string };
    // TODO: Query DividendRound by creatorId
    return { creatorId, rounds: [] };
  });

  // GET /api/dividends/:roundId/proof/:wallet — Merkle proof for claim
  app.get("/:roundId/proof/:wallet", async (request, reply) => {
    const { roundId, wallet } = request.params as { roundId: string; wallet: string };
    // TODO: Look up DividendClaim for this round + wallet, return proof
    return { roundId, wallet, proof: [], amount: 0 };
  });

  // POST /api/dividends/:roundId/claim — Register claim (after on-chain TX)
  app.post("/:roundId/claim", async (request, reply) => {
    const { roundId } = request.params as { roundId: string };
    // TODO: Verify on-chain TX, update DividendClaim in DB
    return { message: "Not implemented" };
  });
}
