import { FastifyInstance } from "fastify";
import { randomBytes } from "crypto";
import logger from "../config/logger";
import prisma from "../config/database";
import redis from "../config/redis";
import { requireWalletAuth, requireAdmin, AuthenticatedRequest } from "../middleware/auth";
import { notify, attachNotificationEmail } from "../services/notificationService";
import { sendAgencyOutreachEmail } from "../services/resendMailerService";
import { buildClaimQuestInstructions } from "../services/escrowService";
import { verifyTargetedLinkOwnership, reserveInviteLinkUse, releaseInviteLinkUse } from "../services/agencyInviteHelpers";

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

// Bulk-roster CSV platform tokens → MarketPlatform enum (AGENCY.md §5.5.3 validation).
const PLATFORM_MAP: Record<string, "YOUTUBE" | "X" | "TIKTOK" | "INSTAGRAM"> = {
  youtube: "YOUTUBE", yt: "YOUTUBE",
  x: "X", twitter: "X",
  tiktok: "TIKTOK", tt: "TIKTOK",
  instagram: "INSTAGRAM", ig: "INSTAGRAM",
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normH = (h: string) => (h || "").trim().replace(/^@/, "").replace(/\/.*/, "").toLowerCase();

// Trust-Gate (§5.5.1): only ACTIVE|VERIFIED may invite/bulk. Sends the 403/404 itself
// and returns null so the caller does `const ag = await gateActiveAgency(req, reply); if (!ag) return;`.
async function gateActiveAgency(req: AuthenticatedRequest, reply: any) {
  const agency = await prisma.agency.findUnique({ where: { walletAddress: req.wallet! } });
  if (!agency) { reply.code(404).send({ error: "No agency profile" }); return null; }
  if (agency.status === "INCOMPLETE" || agency.status === "SUSPENDED") {
    reply.code(403).send({ error: "Complete your agency profile (logo + bio) before inviting creators" });
    return null;
  }
  return agency;
}

// Outreach throttle (§5.5.5): max N mails/agency/30d (rolling), counted in Redis.
// ACTIVE = 150, VERIFIED = 500. Returns false (and refunds the slot) when over cap.
async function canSendOutreach(agencyId: string, verified: boolean): Promise<boolean> {
  const cap = verified ? 500 : 150;
  const key = `agency:outreach:${agencyId}`;
  try {
    const n = await redis.incr(key);
    if (n === 1) await redis.expire(key, 30 * 24 * 3600);
    if (n > cap) { await redis.decr(key).catch(() => null); return false; }
    return true;
  } catch {
    return true; // Redis down → don't block outreach (fail-open, mirrors notify())
  }
}

function agencyInviteNotifyPayload(agencyName: string, commissionBps: number) {
  return {
    subject: `${agencyName} wants to represent you`,
    badge: "AGENCY INVITE",
    heading: `${agencyName} invited you to their roster`,
    body: `${agencyName} offers to manage your deals for a ${(commissionBps / 100).toFixed(2)}% commission. Accept or decline in your dashboard.`,
    ctaText: "Review invite →",
    ctaUrl: `${FRONTEND_URL}/marketplace/my-deals`,
  };
}

// ── EMAIL-ONLY agency invite (replaces the old handle/platform/discovery resolution) ──
// The email IS the identity. Match it to a VERIFIED NotificationContact → its Creator:
// registered → PENDING AgencyCreator + notify; unregistered → email-only PendingAgencyInvite + outreach.
// Reused by /roster/bulk and by the email-verify conversion hook (notifications.ts).
export async function inviteCreatorByEmail(
  agency: { id: string; name: string; bio: string | null; status: string },
  rawEmail: string,
  commissionBps: number,
): Promise<"linked" | "emailed" | "pending" | "skipped" | "invalid"> {
  const email = (rawEmail || "").trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email)) return "invalid";

  // Registered? Match the email to a VERIFIED contact → its Creator (two-hop via walletAddress).
  const contact = await prisma.notificationContact.findUnique({ where: { email } });
  const creator = contact?.emailVerified
    ? await prisma.creator.findUnique({ where: { walletAddress: contact.walletAddress } })
    : null;

  if (creator) {
    const blocked = await prisma.agencyBlock.findUnique({ where: { agencyId_creatorWallet: { agencyId: agency.id, creatorWallet: creator.walletAddress } } });
    if (blocked) return "skipped";
    const active = await prisma.agencyCreator.findFirst({ where: { creatorId: creator.id, status: "ACTIVE" } });
    if (active) return "skipped";
    const existing = await prisma.agencyCreator.findFirst({ where: { agencyId: agency.id, creatorId: creator.id, status: "PENDING" } });
    const link = existing
      ? await prisma.agencyCreator.update({ where: { id: existing.id }, data: { commissionBps, initiatedBy: "AGENCY" } })
      : await prisma.agencyCreator.create({ data: { agencyId: agency.id, creatorId: creator.id, status: "PENDING", initiatedBy: "AGENCY", commissionBps } });
    notify(creator.walletAddress, "AGENCY_INVITE", { dedupeKey: `agency-invite:${link.id}`, payload: agencyInviteNotifyPayload(agency.name, commissionBps) }).catch(() => null);
    return "linked";
  }

  // Unregistered → email-only PendingAgencyInvite (idempotent per (agency,email)) + outreach.
  // No !existingPending guard: an explicit re-invite RE-SENDS (the 30d throttle is the only limit).
  const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000);
  const pending = await prisma.pendingAgencyInvite.upsert({
    where: { agencyId_email: { agencyId: agency.id, email } },
    create: { agencyId: agency.id, email, commissionBps, status: "PENDING", expiresAt },
    // Re-invite of an existing (possibly EXPIRED) row must revive it, not just tweak the %: reset the
    // 30-day window, status and reminder flag — else the hourly job re-expires it within the hour.
    update: { commissionBps, status: "PENDING", expiresAt, reminderSentAt: null },
  });
  if (await canSendOutreach(agency.id, agency.status === "VERIFIED")) {
    try {
      await sendAgencyOutreachEmail({
        email, agencyName: agency.name, commissionBps, message: agency.bio || undefined,
        signupUrl: `${FRONTEND_URL}/creator-onboarding/step-1`,
        reportUrl: `${FRONTEND_URL}/agency/${agency.id}/report`,
      });
      await prisma.pendingAgencyInvite.update({ where: { id: pending.id }, data: { status: "EMAILED", emailSentAt: new Date() } }).catch(() => null);
      return "emailed";
    } catch (err: any) {
      logger.warn({ err: err?.message, email }, "[Agencies] outreach email failed");
      await redis.decr(`agency:outreach:${agency.id}`).catch(() => null);
      return "pending";
    }
  }
  return "pending";
}

// Called when a wallet's email becomes VERIFIED: convert any email-only agency invites for that
// email into PENDING AgencyCreator links — the "when they're there, check the email" moment.
export async function convertPendingAgencyInvitesForEmail(walletAddress: string, rawEmail: string): Promise<void> {
  const email = (rawEmail || "").trim().toLowerCase();
  if (!email) return;
  const creator = await prisma.creator.findUnique({ where: { walletAddress } });
  if (!creator) return;
  const pendings = await prisma.pendingAgencyInvite.findMany({
    where: { email, status: { in: ["PENDING", "EMAILED", "REMINDED"] } },
    include: { agency: { select: { name: true } } },
  });
  for (const pi of pendings) {
    const blocked = await prisma.agencyBlock.findUnique({ where: { agencyId_creatorWallet: { agencyId: pi.agencyId, creatorWallet: walletAddress } } });
    if (blocked) {
      // Creator blocked this agency → the invite can never convert; terminal it (no ghost reminders / dashboard row).
      await prisma.pendingAgencyInvite.update({ where: { id: pi.id }, data: { status: "DECLINED" } }).catch(() => null);
      continue;
    }
    const active = await prisma.agencyCreator.findFirst({ where: { creatorId: creator.id, status: "ACTIVE" } });
    if (active) {
      // Already ACTIVE: with THIS agency → already on the roster (CLAIMED); with ANOTHER → L1 loser
      // (EXPIRED). Either way terminal, so it stops reminding + showing as pending (review fix).
      await prisma.pendingAgencyInvite.update({ where: { id: pi.id }, data: { status: active.agencyId === pi.agencyId ? "CLAIMED" : "EXPIRED" } }).catch(() => null);
      continue;
    }
    const existing = await prisma.agencyCreator.findFirst({ where: { agencyId: pi.agencyId, creatorId: creator.id, status: "PENDING" } });
    const link = existing ?? await prisma.agencyCreator.create({
      data: { agencyId: pi.agencyId, creatorId: creator.id, status: "PENDING", initiatedBy: "AGENCY", commissionBps: pi.commissionBps, inviteLinkId: pi.inviteLinkId ?? undefined },
    });
    await prisma.pendingAgencyInvite.update({ where: { id: pi.id }, data: { status: "CLAIMED" } }).catch(() => null);
    notify(walletAddress, "AGENCY_INVITE", { dedupeKey: `agency-invite:${link.id}`, payload: agencyInviteNotifyPayload(pi.agency.name, pi.commissionBps) }).catch(() => null);
  }
}

// logoUrl may only point at our own R2 origins (mirrors marketplace /brands).
function r2LogoOrigins(): string[] {
  return [
    process.env.R2_PUBLIC_URL,
    process.env.R2_ACCOUNT_ID
      ? `https://${process.env.R2_BUCKET_NAME || "creator-economy-uploads"}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : null,
  ].filter(Boolean) as string[];
}

// Validate by URL ORIGIN, not string prefix (review fix): startsWith() would let
// `https://<allowed-origin>.evil.com/...` slip through. Compare parsed origins exactly.
function logoUrlAllowed(url: string, allowed: string[]): boolean {
  if (allowed.length === 0) return true;
  let origin: string;
  try { origin = new URL(url).origin; } catch { return false; }
  return allowed.some((o) => { try { return new URL(o).origin === origin; } catch { return false; } });
}

export async function agencyRoutes(app: FastifyInstance) {
  // ── POST /init — create the Agency for req.wallet (mirrors creators.ts:415) ──
  app.post<{
    Body: { name: string; notificationEmail?: string; logoUrl?: string; bio?: string };
  }>("/init", {
    preHandler: [requireWalletAuth],
    schema: {
      body: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 100 },
          notificationEmail: { type: "string", format: "email", maxLength: 255 },
          logoUrl: { type: "string", maxLength: 500 },
          bio: { type: "string", maxLength: 2000 },
        },
      },
    },
  }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const wallet = req.wallet!;
    const { name, notificationEmail, logoUrl, bio } = request.body as {
      name: string; notificationEmail?: string; logoUrl?: string; bio?: string;
    };
    if (!name?.trim()) return reply.code(400).send({ error: "name required" });

    const allowed = r2LogoOrigins();
    if (logoUrl && !logoUrlAllowed(logoUrl, allowed)) {
      return reply.code(400).send({ error: "Invalid logo URL origin" });
    }

    const existing = await prisma.agency.findUnique({ where: { walletAddress: wallet } });
    if (existing) {
      // INCOMPLETE → ACTIVE automatically once logo + bio are present (Trust-Gate §5.5.1).
      const becomesActive = existing.status === "INCOMPLETE" && !!(logoUrl ?? existing.logoUrl) && !!(bio ?? existing.bio);
      const resumed = (logoUrl || bio || becomesActive)
        ? await prisma.agency.update({
            where: { id: existing.id },
            data: {
              ...(logoUrl ? { logoUrl } : {}),
              ...(bio ? { bio } : {}),
              ...(becomesActive ? { status: "ACTIVE" as const } : {}),
            },
          })
        : existing;
      if (notificationEmail) {
        // NO auto-verify — exactly like creators.ts:456 (the field is user-editable even if Privy-autofilled).
        await attachNotificationEmail(wallet, notificationEmail).catch((err) =>
          logger.warn({ err, wallet }, "[Agencies] notification contact upsert failed on resume")
        );
      }
      return resumed;
    }

    const agency = await prisma.agency.create({
      data: {
        walletAddress: wallet,
        name: name.trim(),
        ...(logoUrl ? { logoUrl } : {}),
        ...(bio ? { bio } : {}),
        // INCOMPLETE → ACTIVE only once logo + bio both exist (§5.5.1).
        ...(logoUrl && bio ? { status: "ACTIVE" as const } : {}),
      },
    });

    if (notificationEmail) {
      // NO auto-verify — same path as creators.ts:474 (normal verify-mail; field is user-editable).
      await attachNotificationEmail(wallet, notificationEmail).catch((err) =>
        logger.warn({ err, wallet }, "[Agencies] notification contact upsert failed at init")
      );
    }

    return agency;
  });

  // ── GET /me — 404 = authenticated but NOT an agency (mirrors creators.ts:283) ──
  app.get("/me", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const agency = await prisma.agency.findUnique({
      where: { walletAddress: req.wallet! },
    });
    if (!agency) return reply.code(404).send({ error: "No agency profile" });
    return agency;
  });

  // ── POST /roster/invite — agency invites a creator into its roster ──
  app.post<{ Body: { creatorHandleOrWallet: string; commissionBps: number; message?: string } }>(
    "/roster/invite",
    {
      preHandler: [requireWalletAuth],
      schema: {
        body: {
          type: "object",
          required: ["creatorHandleOrWallet", "commissionBps"],
          properties: {
            creatorHandleOrWallet: { type: "string", minLength: 1, maxLength: 100 },
            commissionBps: { type: "integer", minimum: 0, maximum: 10000 },
            message: { type: "string", maxLength: 1000 },
          },
        },
      },
    },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      // Trust-gate single invites too (review fix) — same gate the bulk route uses, so an
      // INCOMPLETE/SUSPENDED agency can't invite via either path.
      const agency = await gateActiveAgency(req, reply);
      if (!agency) return;

      const { creatorHandleOrWallet, commissionBps, message } = request.body;
      const creator = await prisma.creator.findFirst({
        where: { OR: [{ handle: creatorHandleOrWallet }, { walletAddress: creatorHandleOrWallet }] },
      });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });

      // Blocklist guard: the creator blocked this agency.
      const blocked = await prisma.agencyBlock.findUnique({
        where: { agencyId_creatorWallet: { agencyId: agency.id, creatorWallet: creator.walletAddress } },
      });
      if (blocked) return reply.code(403).send({ error: "This creator has blocked your agency" });

      // L1 guard: reject if the creator already has an ACTIVE link (any agency).
      const activeLink = await prisma.agencyCreator.findFirst({
        where: { creatorId: creator.id, status: "ACTIVE" },
      });
      if (activeLink) return reply.code(409).send({ error: "Creator already has an active agency" });

      // Reuse any existing PENDING link from THIS agency (idempotent re-invite).
      const existing = await prisma.agencyCreator.findFirst({
        where: { agencyId: agency.id, creatorId: creator.id, status: "PENDING" },
      });
      const link = existing
        ? await prisma.agencyCreator.update({
            where: { id: existing.id },
            data: { commissionBps, message: message ?? null, initiatedBy: "AGENCY" },
          })
        : await prisma.agencyCreator.create({
            data: {
              agencyId: agency.id,
              creatorId: creator.id,
              status: "PENDING",
              initiatedBy: "AGENCY",
              commissionBps,
              message: message ?? null,
            },
          });

      notify(creator.walletAddress, "AGENCY_INVITE", {
        dedupeKey: `agency-invite:${link.id}`,
        payload: {
          subject: `${agency.name} wants to represent you`,
          badge: "AGENCY INVITE",
          heading: `${agency.name} invited you to their roster`,
          body: `${agency.name} offers to manage your deals for a ${(commissionBps / 100).toFixed(2)}% commission.${message ? ` "${message}"` : ""} Accept or decline in your dashboard.`,
          ctaText: "Review invite →",
          ctaUrl: `${FRONTEND_URL}/marketplace/my-deals`,
        },
      }).catch(() => null);

      return { ok: true, linkId: link.id };
    }
  );

  // ── POST /roster/:id/respond — creator accepts/declines an agency invite ──
  //    (also handles the agency-confirms-CREATOR-initiated direction)
  app.post<{ Params: { id: string }; Body: { accept: boolean } }>(
    "/roster/:id/respond",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const link = await prisma.agencyCreator.findUnique({
        where: { id: request.params.id },
        include: { agency: true, creator: true },
      });
      if (!link) return reply.code(404).send({ error: "Invite not found" });
      if (link.status !== "PENDING") {
        return reply.code(409).send({ error: `This link is already ${link.status.toLowerCase()}` });
      }

      // The responder is the OPPOSITE party from initiatedBy.
      const wallet = req.wallet!;
      const isCreatorSide = wallet === link.creator.walletAddress;
      const isAgencySide = wallet === link.agency.walletAddress;
      const responderIsCorrect =
        (link.initiatedBy === "AGENCY" && isCreatorSide) ||
        (link.initiatedBy === "CREATOR" && isAgencySide);
      if (!responderIsCorrect) return reply.code(403).send({ error: "Not yours to respond to" });

      if (!request.body?.accept) {
        await prisma.agencyCreator.update({
          where: { id: link.id },
          data: { status: "REVOKED", respondedAt: new Date() },
        });
        return { ok: true, status: "REVOKED" };
      }

      // L1 re-check at accept time (best-effort; the DB partial index A0.8 is the real backstop).
      const activeLink = await prisma.agencyCreator.findFirst({
        where: { creatorId: link.creatorId, status: "ACTIVE" },
      });
      if (activeLink) return reply.code(409).send({ error: "Creator already has an active agency" });

      // Race-safe: between the findFirst above and this update a concurrent accept could win.
      // The A0.8 partial unique index then rejects this write with P2002 → return the SAME 409,
      // never a 500. (This is the explicit handling, not just the index existing.)
      let updated;
      try {
        updated = await prisma.agencyCreator.update({
          where: { id: link.id },
          data: { status: "ACTIVE", respondedAt: new Date() },
        });
      } catch (e: any) {
        if (e?.code === "P2002") return reply.code(409).send({ error: "Creator already has an active agency" });
        throw e;
      }

      // §12.8: EXPIRE any competing PENDING invites for this creator (loser of the race).
      await prisma.agencyCreator.updateMany({
        where: { creatorId: link.creatorId, status: "PENDING", id: { not: link.id } },
        data: { status: "EXPIRED", respondedAt: new Date() },
      }).catch(() => null);

      // Notify the INITIATOR (the side that didn't just click accept).
      const initiatorWallet =
        link.initiatedBy === "AGENCY" ? link.agency.walletAddress : link.creator.walletAddress;
      notify(initiatorWallet, "AGENCY_LINK_ACCEPTED", {
        dedupeKey: `agency-accepted:${link.id}`,
        payload: {
          subject: `Roster link active`,
          badge: "ROSTER ACTIVE",
          heading: `${link.creator.displayName} ↔ ${link.agency.name} is live`,
          body: `The agency link is now active at a ${(link.commissionBps / 100).toFixed(2)}% commission.`,
          ctaText: "Open dashboard →",
          ctaUrl: `${FRONTEND_URL}/marketplace/agency`,
        },
      }).catch(() => null);

      return { ok: true, status: "ACTIVE", linkId: updated.id };
    }
  );

  // ── POST /roster/:id/revoke — either side ends the link (L3: live deals keep snapshot) ──
  app.post<{ Params: { id: string } }>(
    "/roster/:id/revoke",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const link = await prisma.agencyCreator.findUnique({
        where: { id: request.params.id },
        include: { agency: true, creator: true },
      });
      if (!link) return reply.code(404).send({ error: "Link not found" });
      const wallet = req.wallet!;
      const isCreatorSide = wallet === link.creator.walletAddress;
      const isAgencySide = wallet === link.agency.walletAddress;
      if (!isCreatorSide && !isAgencySide) return reply.code(403).send({ error: "Not yours to revoke" });
      if (link.status === "REVOKED") return { ok: true, status: "REVOKED" };

      await prisma.agencyCreator.update({
        where: { id: link.id },
        data: { status: "REVOKED", respondedAt: new Date() },
      });

      // Notify the OTHER party.
      const otherWallet = isCreatorSide ? link.agency.walletAddress : link.creator.walletAddress;
      notify(otherWallet, "AGENCY_LINK_REVOKED", {
        dedupeKey: `agency-revoked:${link.id}:${Date.now()}`,
        payload: {
          subject: `Roster link ended`,
          badge: "ROSTER ENDED",
          heading: `${link.creator.displayName} ↔ ${link.agency.name} ended`,
          body: `The agency link has ended. Deals already in progress keep their original terms; new deals are solo.`,
          ctaText: "Open dashboard →",
          ctaUrl: `${FRONTEND_URL}/marketplace/agency`,
        },
      }).catch(() => null);

      return { ok: true, status: "REVOKED" };
    }
  );

  // ── POST /pending-invites/:id/revoke — the AGENCY retracts an email-only invite it hasn't
  //    converted yet (typo'd email, wrong %). Ownership-checked; the row is removed so a fresh
  //    re-invite starts clean (and it stops the 30-day auto-convert + reminder).
  app.post<{ Params: { id: string } }>("/pending-invites/:id/revoke", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const agency = await prisma.agency.findUnique({ where: { walletAddress: req.wallet! }, select: { id: true } });
    if (!agency) return reply.code(404).send({ error: "No agency profile" });
    const pi = await prisma.pendingAgencyInvite.findUnique({ where: { id: request.params.id }, select: { agencyId: true } });
    if (!pi || pi.agencyId !== agency.id) return reply.code(404).send({ error: "Invite not found" });
    await prisma.pendingAgencyInvite.delete({ where: { id: request.params.id } }).catch(() => null);
    return { ok: true };
  });

  // ── GET /roster/mine — the CREATOR's own agency relationship(s), for marketplace/my-deals.
  //    ACTIVE (managed) first, then any PENDING invite awaiting their Accept/Decline. [] if none.
  app.get("/roster/mine", { preHandler: [requireWalletAuth] }, async (request) => {
    const req = request as AuthenticatedRequest;
    const creator = await prisma.creator.findUnique({ where: { walletAddress: req.wallet! } });
    if (!creator) return { links: [] };
    const rows = await prisma.agencyCreator.findMany({
      where: { creatorId: creator.id, status: { in: ["ACTIVE", "PENDING"] } },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }], // "ACTIVE" < "PENDING" → managed link first
      include: { agency: { select: { id: true, name: true, logoUrl: true } } },
    });
    return {
      links: rows.map((l) => ({
        id: l.id,
        status: l.status,
        commissionBps: l.commissionBps,
        initiatedBy: l.initiatedBy,
        agency: { id: l.agency.id, name: l.agency.name, logoUrl: l.agency.logoUrl },
      })),
    };
  });

  // ── GET /dashboard — roster + their deals + the agency's deal-cut (on-chain paid, Phase B;
  //    derived from each deal's released amount × snapshot bps). Quest cut is the off-chain
  //    "Owed (preview)" interim until the Phase-C double-leaf (§6.2). ──
  app.get("/dashboard", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const agency = await prisma.agency.findUnique({ where: { walletAddress: req.wallet! } });
    if (!agency) return reply.code(404).send({ error: "No agency profile" });

    const roster = await prisma.agencyCreator.findMany({
      where: { agencyId: agency.id, status: { in: ["PENDING", "ACTIVE"] } },
      include: { creator: { select: { id: true, handle: true, displayName: true, avatarUrl: true } } },
      orderBy: { createdAt: "desc" },
    });

    // Unregistered email invites (not yet on Klout) — shown in the SAME roster list, email-only.
    // They auto-drop once CLAIMED: when the person signs up + verifies that email,
    // convertPendingAgencyInvitesForEmail() flips this to CLAIMED and creates a real AgencyCreator
    // link, so they move from here into `roster` above as a full row.
    const pendingInvites = await prisma.pendingAgencyInvite.findMany({
      where: { agencyId: agency.id, status: { in: ["PENDING", "EMAILED", "REMINDED"] } },
      orderBy: { createdAt: "desc" },
    });

    // All deals attributed to this agency (snapshot-bearing), with released milestones.
    const deals = await prisma.deal.findMany({
      where: { agencyId: agency.id },
      include: {
        creator: { select: { handle: true, displayName: true, avatarUrl: true } },
        campaign: { select: { id: true, title: true, brand: { select: { name: true } } } },
        milestones: { select: { index: true, amountUsdc: true, status: true, releaseTx: true, disputeCreatorShareUsdc: true, approvedAt: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    // On-chain-PAID deal cut, re-derived for display (Phase B, §6.1) — NOT an off-chain accrual.
    // The cut is auto-split on-chain at each milestone release; here we sum released milestones.
    // Released state = DealMilestoneStatus APPROVED (+ releaseTx); the enum has NO "RELEASED" member.
    // Dispute/partial-release shrinks this automatically — no ledger table needed.
    let dealCutPaidRaw = 0n;
    const dealRows = deals.map((d) => {
      // APPROVED is set ONLY after an on-chain release/dispute succeeds; releaseTx can be null on an
      // alreadyDone retry (RPC timeout → re-run finds the receipt), so status alone is the truth.
      const released = d.milestones.filter((m) => m.status === "APPROVED");
      const bps = BigInt(d.agencyCommissionBps ?? 0);
      // Cut base = what the CREATOR actually received on-chain: the reduced share for a partial
      // dispute (disputeCreatorShareUsdc), else the full milestone amount (review fix). Sum the
      // PER-MILESTONE floors — the on-chain release floors each cut independently.
      const dealCut = released.reduce((acc, m) => acc + ((m.disputeCreatorShareUsdc ?? m.amountUsdc) * bps) / 10000n, 0n);
      const releasedRaw = released.reduce((acc, m) => acc + (m.disputeCreatorShareUsdc ?? m.amountUsdc), 0n);
      dealCutPaidRaw += dealCut;
      return {
        id: d.id,                              // matches frontend AgencyManagedDeal.id
        campaignId: d.campaign?.id ?? null,
        title: d.campaign?.title ?? "",
        brand: d.campaign?.brand?.name ?? "",
        status: d.status,
        totalUsdc: d.totalUsdc.toString(),
        releasedUsdc: releasedRaw.toString(),
        agencyCommissionBps: d.agencyCommissionBps,
        dealCutPaidUsdc: dealCut.toString(),   // PAID on-chain (Phase B) — NOT a preview
        creator: d.creator,                    // { handle, displayName, avatarUrl }
      };
    });

    // Quest cuts — now ON-CHAIN claimable (Phase C double-leaf), no longer "preview".
    const questClaims = await prisma.questAgencyClaim.findMany({
      where: { agencyId: agency.id },
      include: { campaign: { select: { id: true, title: true, escrowCampaignPda: true, brand: { select: { name: true } } } } },
      orderBy: { createdAt: "desc" },
    });
    const questClaimRows = questClaims.map((q) => ({
      campaignId: q.campaignId,
      title: q.campaign?.title ?? "",
      brand: q.campaign?.brand?.name ?? "",
      amountUsdc: q.amountUsdc.toString(),
      claimed: q.claimed,
      claimTx: q.claimTx,
    }));
    const questCutClaimableRaw = questClaims.filter((q) => !q.claimed).reduce((a, q) => a + q.amountUsdc, 0n);
    const questCutClaimedRaw = questClaims.filter((q) => q.claimed).reduce((a, q) => a + q.amountUsdc, 0n);

    // Per-creator earnings rollup (on-chain-paid DEAL cut) — "which creator earned what".
    const activeBpsByHandle = new Map<string, number>();
    for (const l of roster) if (l.status === "ACTIVE") activeBpsByHandle.set(l.creator.handle, l.commissionBps);
    const byCreator = new Map<string, { creator: { handle: string; displayName: string; avatarUrl: string | null }; dealCount: number; earned: bigint }>();
    for (const d of dealRows) {
      const cur = byCreator.get(d.creator.handle) ?? { creator: d.creator, dealCount: 0, earned: 0n };
      cur.dealCount += 1;
      cur.earned += BigInt(d.dealCutPaidUsdc);
      byCreator.set(d.creator.handle, cur);
    }
    const earningsByCreator = [...byCreator.values()]
      .map((v) => ({ creator: v.creator, dealCount: v.dealCount, commissionBps: activeBpsByHandle.get(v.creator.handle) ?? 0, earnedUsdc: v.earned.toString() }))
      .sort((a, b) => (BigInt(b.earnedUsdc) - BigInt(a.earnedUsdc) > 0n ? 1 : -1));

    // Individual payout lines — one per released deal-milestone that carried a cut, with the REAL
    // on-chain release tx. This is the agency's payout ledger (deal cuts; quest cuts = claim panel).
    const payments = deals.flatMap((d) => {
      const bps = BigInt(d.agencyCommissionBps ?? 0);
      if (bps === 0n) return [] as any[];
      return d.milestones
        .filter((m) => m.status === "APPROVED") // released on-chain; releaseTx may be null on an alreadyDone retry
        .map((m) => ({ cut: ((m.disputeCreatorShareUsdc ?? m.amountUsdc) * bps) / 10000n, m, d }))
        .filter((x) => x.cut > 0n)
        .map((x) => ({
          creator: x.d.creator,                             // { handle, displayName, avatarUrl }
          dealTitle: x.d.campaign?.title ?? "",
          brand: x.d.campaign?.brand?.name ?? "",
          milestoneIndex: x.m.index,
          amountUsdc: x.cut.toString(),
          tx: x.m.releaseTx,
          at: x.m.approvedAt ? x.m.approvedAt.toISOString() : null,
          campaignId: x.d.campaign?.id ?? null,
        }));
    }).sort((a, b) => (a.at && b.at ? (a.at < b.at ? 1 : -1) : 0)); // newest first

    return {
      agency,                                  // incl. status + company fields (A0.1 = single source of truth)
      roster: roster.map((l) => ({
        id: l.id,                              // matches frontend AgencyRosterEntry.id
        status: l.status,
        initiatedBy: l.initiatedBy,
        commissionBps: l.commissionBps,
        creator: l.creator,
      })),
      pendingInvites: pendingInvites.map((p) => ({
        id: p.id,
        email: p.email,
        commissionBps: p.commissionBps,
        status: p.status,           // PENDING | EMAILED | REMINDED
        createdAt: p.createdAt.toISOString(),
      })),
      deals: dealRows,
      earningsByCreator,                                       // per-creator on-chain-paid deal cut
      payments,                                                // individual payout lines (deal cuts, with tx)
      totalDealCutPaidOnChainUsdc: dealCutPaidRaw.toString(),  // PAID on-chain (deals)
      questClaims: questClaimRows,                             // ON-CHAIN claimable quest cuts (Phase C)
      questCutClaimableUsdc: questCutClaimableRaw.toString(),
      questCutClaimedUsdc: questCutClaimedRaw.toString(),
    };
  });

  // ── POST /quest-claims/:campaignId/claim-init — build the agency's quest-cut claim ix ──
  //    (WINNER-signed = the agency signs; mirrors the creator /campaigns/:id/claim-init path)
  app.post<{ Params: { campaignId: string } }>("/quest-claims/:campaignId/claim-init", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const agency = await prisma.agency.findUnique({ where: { walletAddress: req.wallet! } });
    if (!agency) return reply.code(404).send({ error: "No agency profile" });
    const claim = await prisma.questAgencyClaim.findUnique({
      where: { campaignId_agencyId: { campaignId: request.params.campaignId, agencyId: agency.id } },
      include: { campaign: { select: { escrowCampaignPda: true, status: true } } },
    });
    if (!claim) return reply.code(404).send({ error: "No quest commission to claim for this campaign" });
    if (claim.claimed) return reply.code(400).send({ error: "Already claimed" });
    if (!claim.campaign?.escrowCampaignPda) return reply.code(404).send({ error: "Campaign not found on-chain" });
    // The aggregated agency leaf grows while the quest is still rolling winners; claiming an
    // interim leaf would strand later cuts (per-(quest,claimant) on-chain replay guard). Only
    // allow the claim once the winner set is FINAL (quest full/ended → COMPLETING/SETTLED).
    if (!["COMPLETING", "SETTLED"].includes(claim.campaign.status)) {
      return reply.code(400).send({ error: "Your quest commission becomes claimable once the quest closes (all winners decided)." });
    }
    return buildClaimQuestInstructions({
      campaignPda: claim.campaign.escrowCampaignPda,
      claimantWallet: req.wallet!,
      amount: claim.amountUsdc,
      proofHex: (claim.merkleProof as string[]) ?? [],
    });
  });

  // ── POST /roster/bulk — bulk-add a roster (CSV / single / each row), §5.5.3 ──
  app.post<{
    Body: {
      commissionBps: number;
      attestation: boolean;
      rows: { email: string; displayName?: string }[];
    };
  }>("/roster/bulk", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const agency = await gateActiveAgency(req, reply);
    if (!agency) return;

    const { commissionBps, attestation, rows } = request.body || ({} as any);
    if (!Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > 10000) {
      return reply.code(400).send({ error: "commissionBps must be an integer 0–10000" });
    }
    // Attestation is mandatory — logged with wallet + timestamp for liability/audit (§5.5.3.2).
    if (attestation !== true) {
      logger.warn({ wallet: req.wallet, agencyId: agency.id, at: new Date().toISOString() }, "[Agencies] bulk rejected: attestation missing");
      return reply.code(400).send({ error: "You must confirm every creator is on your roster and under contract." });
    }
    if (!Array.isArray(rows) || rows.length === 0) return reply.code(400).send({ error: "rows required" });
    if (rows.length > 500) return reply.code(400).send({ error: "Max 500 rows per batch" });
    logger.info({ wallet: req.wallet, agencyId: agency.id, count: rows.length, at: new Date().toISOString() }, "[Agencies] bulk attested");

    const summary = {
      invited: [] as string[],            // registered email → PENDING AgencyCreator (notify)
      emailed: [] as string[],            // unregistered email → outreach sent
      pending: [] as string[],            // unregistered email → stored, no mail (throttled/failed)
      skippedRepresented: [] as string[], // already has an active agency, or blocked
      invalidRows: [] as string[],        // failed validation
    };

    for (const raw of rows) {
      const email = (raw?.email || "").trim();
      const r = await inviteCreatorByEmail(agency, email, commissionBps);
      if (r === "invalid") summary.invalidRows.push(email || "?");
      else if (r === "linked") summary.invited.push(email);
      else if (r === "emailed") summary.emailed.push(email);
      else if (r === "skipped") summary.skippedRepresented.push(email);
      else summary.pending.push(email);
    }

    return { ok: true, summary };
  });

  // ── POST /invite-links — create a shareable invite link (§5.5.3a) ──
  app.post<{
    Body: { mode?: "OPEN" | "TARGETED"; commissionBps: number; message?: string; attestation: boolean; targetPlatform?: string; targetHandle?: string; expiresAt?: string; maxUses?: number };
  }>("/invite-links", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const agency = await gateActiveAgency(req, reply);
    if (!agency) return;
    const b = request.body || ({} as any);
    if (!Number.isInteger(b.commissionBps) || b.commissionBps < 0 || b.commissionBps > 10000) {
      return reply.code(400).send({ error: "commissionBps must be an integer 0–10000" });
    }
    if (b.attestation !== true) {
      logger.warn({ wallet: req.wallet, agencyId: agency.id, at: new Date().toISOString() }, "[Agencies] invite-link rejected: attestation missing");
      return reply.code(400).send({ error: "You must confirm every creator you invite is on your roster and under contract." });
    }
    const mode = b.mode === "TARGETED" ? "TARGETED" : "OPEN";
    const targetPlatform = mode === "TARGETED" && b.targetPlatform ? PLATFORM_MAP[b.targetPlatform.toLowerCase()] : undefined;
    // A TARGETED link is gated at consume time to its targetPlatform/targetHandle (review
    // fix) — reject creation without valid ones so we never mint a valid-looking dead link.
    if (mode === "TARGETED" && (!targetPlatform || !normH(b.targetHandle || ""))) {
      return reply.code(400).send({ error: "A targeted invite link needs a valid targetPlatform and targetHandle." });
    }
    const token = randomBytes(12).toString("base64url");
    const link = await prisma.agencyInviteLink.create({
      data: {
        token, agencyId: agency.id, commissionBps: b.commissionBps, message: b.message || null,
        mode: mode as any,
        ...(targetPlatform ? { targetPlatform: targetPlatform as any } : {}),
        ...(mode === "TARGETED" && b.targetHandle ? { targetHandle: normH(b.targetHandle) } : {}),
        ...(b.expiresAt ? { expiresAt: new Date(b.expiresAt) } : {}),
        maxUses: mode === "TARGETED" ? 1 : (Number.isInteger(b.maxUses) ? b.maxUses : null),
      },
    });
    return { ok: true, token, url: `${FRONTEND_URL}/agency/invite/${token}` };
  });

  // ── GET /invite-links — agency's links + per-link stats ──
  app.get("/invite-links", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const agency = await prisma.agency.findUnique({ where: { walletAddress: req.wallet! } });
    if (!agency) return reply.code(404).send({ error: "No agency profile" });
    const links = await prisma.agencyInviteLink.findMany({ where: { agencyId: agency.id }, orderBy: { createdAt: "desc" } });
    // accepted = ACTIVE AgencyCreator rows attributed to each link.
    const out = [];
    for (const l of links) {
      const accepted = await prisma.agencyCreator.count({ where: { inviteLinkId: l.id, status: "ACTIVE" } });
      const pendingViaLink = await prisma.agencyCreator.count({ where: { inviteLinkId: l.id, status: "PENDING" } });
      out.push({
        id: l.id, token: l.token, url: `${FRONTEND_URL}/agency/invite/${l.token}`,
        mode: l.mode, commissionBps: l.commissionBps, message: l.message,
        uses: l.uses, accepted, pending: pendingViaLink,
        revoked: l.revoked, expiresAt: l.expiresAt, maxUses: l.maxUses, createdAt: l.createdAt,
      });
    }
    return { links: out };
  });

  // ── POST /invite-links/:id/revoke ──
  app.post<{ Params: { id: string } }>("/invite-links/:id/revoke", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const agency = await prisma.agency.findUnique({ where: { walletAddress: req.wallet! } });
    if (!agency) return reply.code(404).send({ error: "No agency profile" });
    const link = await prisma.agencyInviteLink.findUnique({ where: { id: request.params.id } });
    if (!link || link.agencyId !== agency.id) return reply.code(404).send({ error: "Link not found" });
    await prisma.agencyInviteLink.update({ where: { id: link.id }, data: { revoked: true } });
    return { ok: true, revoked: true };
  });

  // ── GET /invite/:token — PUBLIC landing data (no auth; server resolves the % so it can't be forged) ──
  app.get<{ Params: { token: string } }>("/invite/:token", async (request, reply) => {
    const link = await prisma.agencyInviteLink.findUnique({
      where: { token: request.params.token },
      include: { agency: { select: { name: true, logoUrl: true, status: true } } },
    });
    const valid =
      !!link && !link.revoked &&
      (!link.expiresAt || link.expiresAt > new Date()) &&
      (link.maxUses == null || link.uses < link.maxUses) &&
      link.agency.status !== "SUSPENDED";
    if (!link) return reply.code(404).send({ valid: false, error: "Invalid link" });
    return {
      valid,
      agencyId: link.agencyId,
      agencyName: link.agency.name,
      logoUrl: link.agency.logoUrl,
      commissionBps: link.commissionBps,
      message: link.message,
      mode: link.mode,
    };
  });

  // ── POST /invite/:token/accept — clicking the invite link IS the confirmation.
  //    Registered creator → the link goes straight to ACTIVE (no separate accept step);
  //    they see/manage it under marketplace/my-deals. Not registered → { needsOnboarding: true }
  //    and the frontend onboards (token carried), then this runs again post-signup. ──
  app.post<{ Params: { token: string } }>("/invite/:token/accept", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const link = await prisma.agencyInviteLink.findUnique({
      where: { token: request.params.token },
      include: { agency: { select: { name: true, status: true, walletAddress: true } } },
    });
    const valid = !!link && !link.revoked &&
      (!link.expiresAt || link.expiresAt > new Date()) &&
      (link.maxUses == null || link.uses < link.maxUses) &&
      link.agency.status !== "SUSPENDED";
    if (!valid || !link) return reply.code(400).send({ error: "This invite link is no longer valid" });

    const creator = await prisma.creator.findUnique({ where: { walletAddress: req.wallet! } });
    if (!creator) return { needsOnboarding: true }; // not a creator yet → onboard (frontend carries the token)

    // TARGETED links bind ONLY the intended creator — a leaked one-shot token can't rope in someone
    // else (shared helper, identical to the onboarding-carrier path in valuation.ts).
    if (!(await verifyTargetedLinkOwnership(link, creator.id))) {
      return reply.code(403).send({ error: "This invite link is for a different creator" });
    }

    const blocked = await prisma.agencyBlock.findUnique({ where: { agencyId_creatorWallet: { agencyId: link.agencyId, creatorWallet: creator.walletAddress } } });
    if (blocked) return reply.code(403).send({ error: "You have blocked this agency" });
    const active = await prisma.agencyCreator.findFirst({ where: { creatorId: creator.id, status: "ACTIVE" } });
    if (active) return reply.code(409).send({ error: "You already have an active agency" });

    // Clicking the link is the consent → activate directly. Reuse a prior PENDING link for this
    // agency if one exists, else create; then flip ACTIVE.
    const existing = await prisma.agencyCreator.findFirst({ where: { agencyId: link.agencyId, creatorId: creator.id, status: "PENDING" } });

    // Reserve a use slot ATOMICALLY — except when the existing PENDING was created by THIS very
    // link (onboarding-carrier path: it already reserved a use, re-counting would wrongly exhaust a
    // one-shot TARGETED link). A PENDING from any OTHER source (email invite, direct roster invite)
    // never consumed a link use, so activating it via this link MUST count one.
    const reservedHere = existing?.inviteLinkId !== link.id;
    if (reservedHere && !(await reserveInviteLinkUse(link.id, link.maxUses))) {
      return reply.code(409).send({ error: "This invite link has reached its use limit" });
    }

    let ac;
    try {
      ac = existing
        ? await prisma.agencyCreator.update({ where: { id: existing.id }, data: { status: "ACTIVE", respondedAt: new Date(), commissionBps: link.commissionBps, inviteLinkId: link.id } })
        : await prisma.agencyCreator.create({ data: { agencyId: link.agencyId, creatorId: creator.id, status: "ACTIVE", initiatedBy: "AGENCY", commissionBps: link.commissionBps, inviteLinkId: link.id, respondedAt: new Date() } });
    } catch (e: any) {
      if (reservedHere) await releaseInviteLinkUse(link.id); // roll back only a slot we actually reserved
      // A0.8 partial unique index (one ACTIVE agency per creator) → return 409, never 500.
      if (e?.code === "P2002") return reply.code(409).send({ error: "You already have an active agency" });
      throw e;
    }

    // The creator chose this agency → expire any competing PENDING invites.
    await prisma.agencyCreator.updateMany({
      where: { creatorId: creator.id, status: "PENDING", id: { not: ac.id } },
      data: { status: "EXPIRED", respondedAt: new Date() },
    }).catch(() => null);

    // This creator's own email-only invite from THIS agency (if any) is now consummated → CLAIMED,
    // so it stops reminding + showing under the agency's pending list (review fix, terminal state).
    (async () => {
      const contact = await prisma.notificationContact.findUnique({ where: { walletAddress: creator.walletAddress }, select: { email: true, emailVerified: true } });
      if (contact?.emailVerified && contact.email) {
        await prisma.pendingAgencyInvite.updateMany({
          where: { agencyId: link.agencyId, email: contact.email, status: { in: ["PENDING", "EMAILED", "REMINDED"] } },
          data: { status: "CLAIMED" },
        });
      }
    })().catch(() => null);

    // Notify the agency that the creator joined via the link.
    notify(link.agency.walletAddress, "AGENCY_LINK_ACCEPTED", {
      dedupeKey: `agency-accepted:${ac.id}`,
      payload: {
        subject: `Roster link active`,
        badge: "ROSTER ACTIVE",
        heading: `${creator.displayName} joined ${link.agency.name}`,
        body: `${creator.displayName} accepted your invite link at a ${(link.commissionBps / 100).toFixed(2)}% commission.`,
        ctaText: "Open dashboard →",
        ctaUrl: `${FRONTEND_URL}/marketplace/agency`,
      },
    }).catch(() => null);

    return { ok: true, status: "ACTIVE", linkId: ac.id };
  });

  // ── POST /:id/set-status — admin verify/suspend (§5.5.7) ──
  app.post<{ Params: { id: string }; Body: { status: "ACTIVE" | "VERIFIED" | "SUSPENDED" } }>(
    "/:id/set-status", { preHandler: [requireAdmin] }, async (request, reply) => {
      const status = request.body?.status;
      if (!["ACTIVE", "VERIFIED", "SUSPENDED"].includes(status)) return reply.code(400).send({ error: "Invalid status" });
      const agency = await prisma.agency.findUnique({ where: { id: request.params.id } });
      if (!agency) return reply.code(404).send({ error: "Agency not found" });
      const updated = await prisma.agency.update({ where: { id: agency.id }, data: { status: status as any } });
      return { ok: true, status: updated.status };
    }
  );

  // ── POST /:id/report — a creator reports an agency (§5.5.7) ──
  app.post<{ Params: { id: string }; Body: { reason?: string } }>(
    "/:id/report", { preHandler: [requireWalletAuth] }, async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const agency = await prisma.agency.findUnique({ where: { id: request.params.id } });
      if (!agency) return reply.code(404).send({ error: "Agency not found" });
      // Upsert on (agencyId, reportedByWallet) — one open report per reporter, so a single wallet
      // can't flood the table with duplicate rows (mirrors AgencyBlock's dedupe).
      await prisma.agencyReport.upsert({
        where: { agencyId_reportedByWallet: { agencyId: agency.id, reportedByWallet: req.wallet! } },
        create: { agencyId: agency.id, reportedByWallet: req.wallet!, reason: request.body?.reason || null },
        update: { reason: request.body?.reason || null, status: "OPEN" },
      });
      return { ok: true };
    }
  );

  // ── POST /:id/block — a creator blocks an agency + revokes any PENDING link (§5.5.7) ──
  app.post<{ Params: { id: string } }>(
    "/:id/block", { preHandler: [requireWalletAuth] }, async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const agency = await prisma.agency.findUnique({ where: { id: request.params.id } });
      if (!agency) return reply.code(404).send({ error: "Agency not found" });
      await prisma.agencyBlock.upsert({
        where: { agencyId_creatorWallet: { agencyId: agency.id, creatorWallet: req.wallet! } },
        create: { agencyId: agency.id, creatorWallet: req.wallet! },
        update: {},
      });
      // Revoke any PENDING *or ACTIVE* link between this agency and the blocking creator
      // (review fix): blocking must also end an existing representation, not just decline a
      // pending invite. (Live deals keep their snapshot terms, L3 — only the link ends.)
      const me = await prisma.creator.findUnique({ where: { walletAddress: req.wallet! } });
      if (me) {
        await prisma.agencyCreator.updateMany({
          where: { agencyId: agency.id, creatorId: me.id, status: { in: ["PENDING", "ACTIVE"] } },
          data: { status: "REVOKED", respondedAt: new Date() },
        }).catch(() => null);
      }
      return { ok: true, blocked: true };
    }
  );
}
