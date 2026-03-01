import type { FastifyRequest, FastifyReply } from "fastify";
import arcjet, { detectBot, shield, tokenBucket } from "@arcjet/node";

const ARCJET_KEY = process.env.ARCJET_KEY;
/** Set to "false" or "0" to disable Arcjet globally (e.g. local dev). Key still required when enabled. */
const ARCJET_ENABLED =
  process.env.ARCJET_ENABLED !== "false" && process.env.ARCJET_ENABLED !== "0";

if (!ARCJET_KEY) {
  console.warn("[Arcjet] ARCJET_KEY not set — protection disabled.");
} else if (!ARCJET_ENABLED) {
  console.warn("[Arcjet] ARCJET_ENABLED is false/0 — protection disabled.");
}

/** Paths that skip Arcjet (health checks, webhooks from Helius etc.) */
const SKIP_ARCJET_PATHS = ["/health", "/api/webhooks"];

function shouldSkipArcjet(url: string): boolean {
  const path = url.split("?")[0];
  return SKIP_ARCJET_PATHS.some((p) => path === p || path.startsWith(p + "/"));
}

const aj =
  ARCJET_KEY && ARCJET_ENABLED
    ? arcjet({
      key: ARCJET_KEY,
      rules: [
        shield({ mode: "LIVE" }),
        detectBot({
          mode: "LIVE",
          allow: ["CATEGORY:SEARCH_ENGINE"],
        }),
        tokenBucket({
          mode: "LIVE",
          refillRate: 25,
          interval: 10,
          capacity: 50,
        }),
      ],
    })
  : null;

export async function arcjetProtection(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  if (!aj) return;

  if (shouldSkipArcjet(request.url)) return;

  const decision = await aj.protect(request.raw, { requested: 5 });

  if (decision.isDenied()) {
    if (decision.reason.isRateLimit()) {
      return reply.status(429).send({
        error: "Too many requests",
        message: "Rate limit exceeded. Please try again later.",
      });
    }
    if (decision.reason.isBot()) {
      return reply.status(403).send({
        error: "Forbidden",
        message: "Access denied for Bots.",
      });
    }
    return reply.status(403).send({
      error: "Forbidden",
      message: "Access denied.",
    });
  }
}
