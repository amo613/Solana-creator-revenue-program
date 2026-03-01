import Fastify, { FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";

import { creatorRoutes } from "./routes/creators";
import { tradingRoutes } from "./routes/trading";
import { dividendRoutes } from "./routes/dividends";
import { adminRoutes } from "./routes/admin";
import { authRoutes } from "./routes/auth";
import { webhookRoutes } from "./routes/webhooks";
import { arcjetProtection } from "./middleware/arcjet";
import { csrfProtection } from "./middleware/csrf";

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: process.env.NODE_ENV === "production" ? "info" : "debug",
    },
  });

  // BigInt can't be serialized by default JSON.stringify — Prisma returns BigInt fields
  app.addHook("preSerialization", async (_request, _reply, payload) => {
    if (payload === undefined) return undefined;
    return JSON.parse(
      JSON.stringify(payload, (_key, value) =>
        typeof value === "bigint" ? value.toString() : value
      )
    );
  })

  await app.register(helmet, { contentSecurityPolicy: false });

  const corsOrigin = process.env.FRONTEND_URL;
  const origins = corsOrigin!.split(",").map((s) => s.trim()).filter(Boolean);
  await app.register(cors, {
    origin: origins.length > 1 ? origins : origins[0],
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
  });

  await app.register(cookie, {
    secret: process.env.COOKIE_SECRET || "dev-cookie-secret",
  });

  await app.register(jwt, {
    secret: process.env.JWT_SECRET || "dev-jwt-secret",
    cookie: {
      cookieName: "access_token",
      signed: false,
    },
  });

  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10MB
      files: 5,
    },
  });

  app.addHook("onRequest", arcjetProtection);
  app.addHook("onRequest", csrfProtection);

  app.get("/health", async () => ({
    status: "ok",
    timestamp: new Date().toISOString(),
  }));

  await app.register(authRoutes, { prefix: "/api/auth" });
  await app.register(creatorRoutes, { prefix: "/api/creators" });
  await app.register(tradingRoutes, { prefix: "/api/trading" });
  await app.register(dividendRoutes, { prefix: "/api/dividends" });
  await app.register(adminRoutes, { prefix: "/api/admin" });
  await app.register(webhookRoutes, { prefix: "/api/webhooks" });

  return app;
}

export default buildApp;
