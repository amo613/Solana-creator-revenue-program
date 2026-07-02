import Fastify, { FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import websocket from "@fastify/websocket";

import { creatorRoutes } from "./routes/creators";
import { tradingRoutes } from "./routes/trading";
import { dividendRoutes } from "./routes/dividends";
import { adminRoutes } from "./routes/admin";
import { referralRoutes } from "./routes/referrals";
import { authRoutes } from "./routes/auth";
import { webhookRoutes } from "./routes/webhooks";
import { activityRoutes } from "./routes/activity";
import { preLaunchRoutes } from "./routes/preLaunch";
import { badgeRoutes } from "./routes/badges";
import { watchlistRoutes } from "./routes/watchlist";
import { alertRoutes } from "./routes/alerts";
import { milestoneRoutes } from "./routes/milestones";
import { leaderboardRoutes } from "./routes/leaderboard";
import { commentRoutes } from "./routes/comments";
import { bundleRoutes } from "./routes/bundles";
import { valuationRoutes } from "./routes/valuation";
import { platformRoutes } from "./routes/platform";
import { liquidityRoutes } from "./routes/liquidity";
import { notificationRoutes } from "./routes/notifications";
import { marketplaceRoutes } from "./routes/marketplace";
import redirectRoutes from "./routes/redirect";
import { agencyRoutes } from "./routes/agencies";
import { cooperationRoutes } from "./routes/cooperations";
import { arcjetProtection } from "./middleware/arcjet";
import { csrfProtection } from "./middleware/csrf";

function convertBigInts(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === "bigint") return obj.toString();
  if (typeof obj !== "object") return obj;
  if (obj instanceof Date) return obj;
  if (Array.isArray(obj)) return obj.map(convertBigInts);
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    result[key] = convertBigInts((obj as Record<string, unknown>)[key]);
  }
  return result;
}

export async function buildApp(): Promise<FastifyInstance> {
  const isProduction = process.env.NODE_ENV === "production";

  if (isProduction) {
    if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET must be set in production");
    if (!process.env.COOKIE_SECRET) throw new Error("COOKIE_SECRET must be set in production");
    if (!process.env.FRONTEND_URL) throw new Error("FRONTEND_URL must be set in production");
  }

  const app = Fastify({
    logger: {
      level: isProduction ? "info" : "debug",
    },
  });

  app.addHook("preSerialization", async (_request, _reply, payload) => {
    if (payload === undefined || payload === null) return payload;
    return convertBigInts(payload);
  });

  await app.register(helmet, { contentSecurityPolicy: false });

  const corsOrigin = process.env.FRONTEND_URL || "http://localhost:3000";
  const origins = corsOrigin.split(",").map((s) => s.trim()).filter(Boolean);
  await app.register(cors, {
    origin: origins.length > 1 ? origins : origins[0],
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"],
    allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token"],
  });

  const cookieSecret = process.env.COOKIE_SECRET;
  if (!cookieSecret && isProduction) throw new Error("COOKIE_SECRET required");
  await app.register(cookie, {
    secret: cookieSecret || "dev-cookie-secret-not-for-production",
  });

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret && isProduction) throw new Error("JWT_SECRET required");
  await app.register(jwt, {
    secret: jwtSecret || "dev-jwt-secret-not-for-production",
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

  // Register websocket support once at root level (shared by trading + activity routes)
  await app.register(websocket);

  app.setErrorHandler((error, request, reply) => {
    request.log.error(error);
    const statusCode = error.statusCode ?? 500;
    if (statusCode >= 500) {
      return reply.status(statusCode).send({
        error: "Internal Server Error",
        message: isProduction
          ? "An unexpected error occurred"
          : error.message,
      });
    }
    return reply.status(statusCode).send({
      error: error.name || "Error",
      message: error.message,
    });
  });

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
  await app.register(activityRoutes, { prefix: "/api/activity" });
  await app.register(preLaunchRoutes, { prefix: "/api/pre-launch" });
  await app.register(badgeRoutes, { prefix: "/api/badges" });
  await app.register(watchlistRoutes, { prefix: "/api/watchlist" });
  await app.register(alertRoutes, { prefix: "/api/alerts" });
  await app.register(milestoneRoutes, { prefix: "/api/milestones" });
  await app.register(leaderboardRoutes, { prefix: "/api/leaderboard" });
  await app.register(commentRoutes, { prefix: "/api/comments" });
  await app.register(bundleRoutes, { prefix: "/api/bundles" });
  await app.register(valuationRoutes, { prefix: "/api/valuation" });
  await app.register(platformRoutes, { prefix: "/api/platform" });
  await app.register(liquidityRoutes, { prefix: "/api/liquidity" });
  await app.register(referralRoutes, { prefix: "/api/referrals" });
  await app.register(notificationRoutes, { prefix: "/api/notifications" });
  // Agency (roster manager) — identity/roster NOT gated by the escrow feature flag (AGENCY.md §B0.1).
  await app.register(agencyRoutes, { prefix: "/api/agencies" });

  // Brand-escrow marketplace — feature-flagged (T-000: ships dark when off)
  if (process.env.MARKETPLACE_ENABLED === "true") {
    await app.register(marketplaceRoutes, { prefix: "/api/marketplace" });
    await app.register(cooperationRoutes, { prefix: "/api/cooperations" });
    // branded click-tracking redirector (CLICKS metric) — root-level short links
    // `${FRONTEND_URL}/l/<shortId>` proxy here via a Next.js rewrite.
    await app.register(redirectRoutes, { prefix: "/l" });
  }

  return app;
}

export default buildApp;
