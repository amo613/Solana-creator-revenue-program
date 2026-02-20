import { FastifyInstance } from "fastify";

export async function tradingRoutes(app: FastifyInstance) {
  // GET /api/trading/:mint/price — Current price
  app.get("/:mint/price", async (request, reply) => {
    const { mint } = request.params as { mint: string };
    // TODO: Read from Redis cache or chain
    return { mint, price: 0 };
  });

  // GET /api/trading/:mint/history — Price history (OHLCV)
  app.get("/:mint/history", async (request, reply) => {
    const { mint } = request.params as { mint: string };
    // TODO: Query TradeEvent table, aggregate into OHLCV
    return { mint, candles: [] };
  });

  // GET /api/trading/:mint/holders — Top holders
  app.get("/:mint/holders", async (request, reply) => {
    const { mint } = request.params as { mint: string };
    // TODO: Query token holders via RPC
    return { mint, holders: [] };
  });

  // WebSocket /ws/price/:mint — Live price stream
  // TODO: Implement via @fastify/websocket
}
