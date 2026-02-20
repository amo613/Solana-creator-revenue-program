import Fastify from "fastify";
import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import dotenv from "dotenv";

import { creatorRoutes } from "./routes/creators";
import { tradingRoutes } from "./routes/trading";
import { dividendRoutes } from "./routes/dividends";
import { adminRoutes } from "./routes/admin";

dotenv.config();

const app = Fastify({ logger: true });

async function start() {
  await app.register(cors, { origin: true });
  await app.register(jwt, { secret: process.env.JWT_SECRET || "dev-secret" });

  app.register(creatorRoutes, { prefix: "/api/creators" });
  app.register(tradingRoutes, { prefix: "/api/trading" });
  app.register(dividendRoutes, { prefix: "/api/dividends" });
  app.register(adminRoutes, { prefix: "/api/admin" });

  app.get("/health", async () => ({ status: "ok" }));

  const port = parseInt(process.env.PORT || "3001", 10);
  await app.listen({ port, host: "0.0.0.0" });
  console.log(`Server running on port ${port}`);
}

start().catch(console.error);

export default app;
