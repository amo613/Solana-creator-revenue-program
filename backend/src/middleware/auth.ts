import { FastifyRequest, FastifyReply } from "fastify";
import { PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";
import prisma from "../config/database";
import logger from "../config/logger";

export interface AuthenticatedRequest extends FastifyRequest {
  wallet?: string;
  isAdmin?: boolean;
}

export async function requireWalletAuth(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  try {
    // For browser-navigation OAuth redirects the JWT arrives as ?token= query param
    // because window.location.href cannot send Authorization headers.
    const query = request.query as Record<string, string>;
    if (query?.token) {
      const decoded = request.server.jwt.verify<{ wallet: string; type: "wallet" }>(query.token);
      if (decoded.type !== "wallet") {
        return reply.code(401).send({ error: "Invalid token type" });
      }
      (request as AuthenticatedRequest).wallet = decoded.wallet;
      return;
    }

    const decoded = await request.jwtVerify<{
      wallet: string;
      type: "wallet";
    }>();

    if (decoded.type !== "wallet") {
      return reply.code(401).send({ error: "Invalid token type" });
    }

    (request as AuthenticatedRequest).wallet = decoded.wallet;
  } catch {
    return reply.code(401).send({ error: "Authentication required" });
  }
}

/**
 * Stricter variant of requireWalletAuth for money-moving endpoints (e.g. referral
 * claim). It does NOT accept the `?token=` query-param path — a JWT in a URL leaks
 * into logs / browser history / Referer headers, which is unacceptable on an
 * endpoint that triggers an on-chain payout. Reads the JWT only from the
 * Authorization header (or cookie) via request.jwtVerify(). See ReferralProgram.md F1.
 */
export async function requireWalletAuthHeaderOnly(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  try {
    const decoded = await request.jwtVerify<{ wallet: string; type: "wallet" }>();
    if (decoded.type !== "wallet") {
      return reply.code(401).send({ error: "Invalid token type" });
    }
    (request as AuthenticatedRequest).wallet = decoded.wallet;
  } catch {
    return reply.code(401).send({ error: "Authentication required" });
  }
}

export async function requireAdmin(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  try {
    const decoded = await request.jwtVerify<{
      wallet: string;
      type: "wallet";
    }>();

    const adminWallet = process.env.PLATFORM_TREASURY_WALLET;
    const adminKeypairRaw = process.env.PLATFORM_ADMIN_KEYPAIR;

    let adminPubkey: string | undefined;
    if (adminKeypairRaw && adminKeypairRaw !== "[1,2,3]") {
      try {
        const { Keypair } = await import("@solana/web3.js");
        const kp = Keypair.fromSecretKey(
          Uint8Array.from(JSON.parse(adminKeypairRaw))
        );
        adminPubkey = kp.publicKey.toBase58();
      } catch {
        logger.error("PLATFORM_ADMIN_KEYPAIR is malformed — admin auth will not work");
      }
    }

    const isAdmin =
      decoded.wallet === adminWallet || decoded.wallet === adminPubkey;

    if (!isAdmin) {
      return reply.code(403).send({ error: "Admin access required" });
    }

    (request as AuthenticatedRequest).wallet = decoded.wallet;
    (request as AuthenticatedRequest).isAdmin = true;
  } catch {
    return reply.code(401).send({ error: "Authentication required" });
  }
}

export function verifySignature(
  message: string,
  signature: Uint8Array,
  publicKey: PublicKey
): boolean {
  const messageBytes = new TextEncoder().encode(message);
  return nacl.sign.detached.verify(messageBytes, signature, publicKey.toBytes());
}
