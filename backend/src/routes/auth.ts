import { FastifyInstance } from "fastify";
import { PublicKey } from "@solana/web3.js";
import crypto from "crypto";
import { verifySignature } from "../middleware/auth";
import { setAuthCookie, setCSRFCookie, clearAuthCookies } from "../utils/cookies";
import { generateCSRFToken } from "../middleware/csrf";
import redis from "../config/redis";

const CHALLENGE_TTL = 300; // 5 minutes

export async function authRoutes(app: FastifyInstance) {
  app.get<{ Params: { wallet: string } }>(
    "/challenge/:wallet",
    async (request, reply) => {
      const { wallet } = request.params;

      try {
        new PublicKey(wallet);
      } catch {
        return reply.code(400).send({ error: "Invalid wallet address" });
      }

      const nonce = crypto.randomBytes(32).toString("hex");
      const timestamp = Date.now();
      const message = `Sign this message to authenticate with Creator Economy.\n\nWallet: ${wallet}\nNonce: ${nonce}\nTimestamp: ${timestamp}`;

      await redis.set(`auth:challenge:${wallet}`, JSON.stringify({ nonce, timestamp, message }), "EX", CHALLENGE_TTL);

      return { message, nonce };
    }
  );

  app.post<{
    Body: {
      wallet: string;
      signature: number[];
    };
  }>("/verify", async (request, reply) => {
    const { wallet, signature } = request.body;

    if (!wallet || !signature) {
      return reply.code(400).send({ error: "Missing wallet or signature" });
    }

    let pubkey: PublicKey;
    try {
      pubkey = new PublicKey(wallet);
    } catch {
      return reply.code(400).send({ error: "Invalid wallet address" });
    }

    const key = `auth:challenge:${wallet}`;
    const stored = await redis.get(key);
    if (!stored) {
      return reply
        .code(400)
        .send({ error: "Challenge expired or not found. Request a new one." });
    }

    let message: string;
    let timestamp: number;
    try {
      const parsed = JSON.parse(stored);
      if (typeof parsed.message !== "string" || typeof parsed.timestamp !== "number") {
        await redis.del(key);
        return reply.code(400).send({ error: "Invalid challenge data" });
      }
      message = parsed.message;
      timestamp = parsed.timestamp;
    } catch {
      await redis.del(key);
      return reply.code(400).send({ error: "Invalid challenge data" });
    }

    if (!Number.isFinite(timestamp) || Date.now() - timestamp > CHALLENGE_TTL * 1000) {
      await redis.del(key);
      return reply.code(400).send({ error: "Challenge expired" });
    }

    if (
      !Array.isArray(signature) ||
      signature.length === 0 ||
      signature.some((n) => typeof n !== "number" || n < 0 || n > 255)
    ) {
      return reply.code(400).send({ error: "Invalid signature format" });
    }
    const sigBytes = Uint8Array.from(signature);
    const valid = verifySignature(message, sigBytes, pubkey);

    if (!valid) {
      return reply.code(401).send({ error: "Invalid signature" });
    }

    await redis.del(key);

    const token = app.jwt.sign(
      { wallet, type: "wallet" },
      { expiresIn: "7d" }
    );

    const csrfToken = generateCSRFToken();

    setAuthCookie(reply, token);
    setCSRFCookie(reply, csrfToken);

    return {
      success: true,
      wallet,
      token,
      csrfToken, // so cross-origin frontend can send X-CSRF-Token header (cannot read backend cookie)
    };
  });

  app.post("/logout", async (_request, reply) => {
    try {
      clearAuthCookies(reply);
    } catch (err) {
      app.log.warn(err, "Logout clearAuthCookies failed");
    }
    return { success: true };
  });

  app.get("/me", async (request, reply) => {
    try {
      const decoded = await request.jwtVerify<{
        wallet: string;
        type: "wallet";
      }>();
      return { wallet: decoded.wallet, authenticated: true };
    } catch {
      return reply.code(401).send({ error: "Not authenticated" });
    }
  });
}
