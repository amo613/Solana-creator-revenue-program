import { FastifyRequest, FastifyReply } from "fastify";
import { PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";

export interface WalletAuthPayload {
  wallet: string;
  timestamp: number;
}

export async function verifyWalletSignature(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const authHeader = request.headers.authorization;
  if (!authHeader) {
    return reply.code(401).send({ error: "Missing authorization header" });
  }

  // TODO: Implement wallet signature verification
  // 1. Extract wallet address + signature from header
  // 2. Verify signature with nacl.sign.detached.verify()
  // 3. Attach wallet address to request
}

export async function verifyAdmin(
  request: FastifyRequest,
  reply: FastifyReply
) {
  // TODO: Verify JWT token for admin routes
  try {
    await request.jwtVerify();
  } catch (err) {
    return reply.code(401).send({ error: "Unauthorized" });
  }
}
