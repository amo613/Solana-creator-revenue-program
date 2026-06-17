import { FastifyRequest, FastifyReply } from "fastify";
import crypto from "crypto";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const SKIP_CSRF_PATHS = [
  "/api/auth/challenge",
  "/api/auth/verify",
  "/api/auth/logout",   // logout is safe to skip: worst-case CSRF just logs the user out
  "/api/webhooks/",
  "/api/pre-launch/",   // public subscribe endpoint — no auth, CSRF not applicable
  "/api/valuation/",    // public valuation tool — no auth, read-only
  "/api/trading/prices", // public batch price lookup — read-only, no mutation (prices are on-chain/public); CSRF not applicable
  "/api/liquidity/",    // sync validated against blockchain — CSRF not exploitable
  "/api/notifications/unsubscribe", // RFC 8058 one-click POST from Gmail/Yahoo — no cookie/bearer
  "/api/notifications/verify-email", // browser link from confirmation email — token in path
  "/health",
];

export function generateCSRFToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export async function csrfProtection(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  if (SAFE_METHODS.has(request.method)) return;

  const authHeader = request.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) return;

  const path = request.url.split("?")[0];
  if (SKIP_CSRF_PATHS.some((p) => path.startsWith(p))) return;

  const cookieToken = request.cookies["csrf_token"];
  const headerToken = request.headers["x-csrf-token"] as string | undefined;

  if (!cookieToken || !headerToken) {
    return reply
      .code(403)
      .send({ error: "Missing CSRF token" });
  }

  const cookieBuf = Buffer.from(cookieToken);
  const headerBuf = Buffer.from(headerToken);
  if (cookieBuf.length !== headerBuf.length || !crypto.timingSafeEqual(cookieBuf, headerBuf)) {
    return reply
      .code(403)
      .send({ error: "Invalid CSRF token" });
  }
}
