import { FastifyInstance } from "fastify";
import { randomUUID } from "crypto";
import { PublicKey } from "@solana/web3.js";
import prisma from "../config/database";
import logger from "../config/logger";
import {
  requireWalletAuth,
  requireWalletAuthHeaderOnly,
  AuthenticatedRequest,
} from "../middleware/auth";
import { getReferralDashboard, getOrCreateReferrer } from "../services/referralService";
import { payReferral } from "../services/solanaService";

function referralLink(code: string): string {
  const base = process.env.FRONTEND_URL || "https://klout.online";
  return `${base}/creator-onboarding/step-1?ref=${code}`;
}

export async function referralRoutes(app: FastifyInstance) {
  // ── GET /api/referrals/me — referrer dashboard (lazily mints a code) ─────────
  app.get("/me", { preHandler: [requireWalletAuth] }, async (request) => {
    const wallet = (request as AuthenticatedRequest).wallet!;
    const dash = await getReferralDashboard(wallet);
    return { ...dash, link: referralLink(dash.code) };
  });

  // ── GET /api/referrals/my-attribution — who referred me (for onboarding) ─────
  app.get("/my-attribution", { preHandler: [requireWalletAuth] }, async (request) => {
    const wallet = (request as AuthenticatedRequest).wallet!;
    const attribution = await prisma.referralAttribution.findUnique({
      where: { referredWallet: wallet },
      include: { referrer: { select: { code: true } } },
    });
    if (!attribution) return { locked: false };
    return {
      locked: true,
      referredBy: attribution.referrerWallet,
      code: attribution.referrer?.code ?? null,
      viaLink: attribution.viaLink,
    };
  });

  // ── POST /api/referrals/attribute — create the immutable binding ─────────────
  app.post<{ Body: { code?: string; viaLink?: boolean } }>(
    "/attribute",
    {
      preHandler: [requireWalletAuth],
      schema: {
        body: {
          type: "object",
          required: ["code"],
          properties: {
            code: { type: "string", minLength: 1, maxLength: 32 },
            viaLink: { type: "boolean" },
          },
        },
      },
    },
    async (request, reply) => {
      const wallet = (request as AuthenticatedRequest).wallet!;
      const code = String(request.body.code).trim().toUpperCase();
      const viaLink = !!request.body.viaLink;

      const referrer = await prisma.referrer.findUnique({ where: { code } });
      if (!referrer) return reply.code(404).send({ error: "Invalid referral code" });
      if (referrer.walletAddress === wallet) {
        return reply.code(400).send({ error: "Cannot refer yourself" });
      }

      // F2: once a wallet has entered the creator pipeline (past DRAFT), the referral
      // can no longer be set — blocks self-attribution to a sock-puppet around IPO time.
      const creator = await prisma.creator.findUnique({ where: { walletAddress: wallet } });
      if (creator && creator.status !== "DRAFT") {
        return reply
          .code(409)
          .send({ error: "Already in the creator pipeline — referral can no longer be set" });
      }

      // Immutable: first write wins. Return the existing binding untouched.
      const existing = await prisma.referralAttribution.findUnique({
        where: { referredWallet: wallet },
      });
      if (existing) {
        return { ok: true, referredBy: existing.referrerWallet, viaLink: existing.viaLink };
      }

      try {
        const created = await prisma.referralAttribution.create({
          data: {
            referredWallet: wallet,
            referrerId: referrer.id,
            referrerWallet: referrer.walletAddress,
            viaLink,
          },
        });
        return { ok: true, referredBy: created.referrerWallet, viaLink: created.viaLink };
      } catch (err: any) {
        if (err?.code === "P2002") {
          const reread = await prisma.referralAttribution.findUnique({
            where: { referredWallet: wallet },
          });
          if (reread) {
            return { ok: true, referredBy: reread.referrerWallet, viaLink: reread.viaLink };
          }
        }
        throw err;
      }
    }
  );

  // ── POST /api/referrals/claim — backend-signed batch payout (money mover) ────
  // Header-only auth (F1): never accept a JWT via ?token= on a money endpoint.
  app.post<{ Body: { referredWallet?: string } }>(
    "/claim",
    { preHandler: [requireWalletAuthHeaderOnly] },
    async (request, reply) => {
    const wallet = (request as AuthenticatedRequest).wallet!;
    // Optional: claim only one referee's earning (per-row claim). Omit → claim all.
    const referredWallet = request.body?.referredWallet;
    const batchId = randomUUID();

    // Atomic reservation = the mutex. Single UPDATE; never SELECT-then-UPDATE (TOCTOU).
    const reserved = await prisma.referralEarning.updateMany({
      where: {
        referrerWallet: wallet,
        status: "CLAIMABLE",
        ...(referredWallet ? { referredWallet } : {}),
      },
      data: { status: "CLAIMING", claimBatchId: batchId },
    });
    if (reserved.count === 0) {
      return { ok: true, claimedLamports: "0", note: "nothing to claim" };
    }

    const rows = await prisma.referralEarning.findMany({ where: { claimBatchId: batchId } });
    const total = rows.reduce((s, r) => s + r.amountLamports, 0n);

    try {
      const txSignature = await payReferral(wallet, total);
      await prisma.referralEarning.updateMany({
        where: { claimBatchId: batchId },
        data: { status: "CLAIMED", claimedAt: new Date(), payoutTxSignature: txSignature },
      });
      logger.info("[Referral] claim paid: %s lamports → %s (%s)", total.toString(), wallet, txSignature);
      return { ok: true, claimedLamports: total.toString(), txSignature };
    } catch (err: any) {
      // SAFETY (F7): do NOT reset to CLAIMABLE — the payout may have landed despite a
      // confirmation timeout. Mark FAILED; only a chain-verified admin reconcile may
      // move FAILED back to CLAIMABLE. This prevents double-pay.
      await prisma.referralEarning.updateMany({
        where: { claimBatchId: batchId },
        data: { status: "FAILED" },
      });
      logger.error({ err }, "[Referral] claim payout FAILED for %s (batch %s)", wallet, batchId);
      return reply
        .code(502)
        .send({ error: "Payout could not be confirmed. It is being reviewed — do not retry yet." });
    }
  });
}
