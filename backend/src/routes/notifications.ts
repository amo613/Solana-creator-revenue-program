// /api/notifications/* — manage a wallet's NotificationContact.
//
// NOTIFICATIONS-PRIVY-PLAN.md §4.3. All authenticated endpoints use
// requireWalletAuth (Bearer JWT, csrf-bypassed). Public endpoints (verify-email,
// unsubscribe) are token-in-path → CSRF-skipped in csrf.ts (the token itself
// is the auth). RFC 8058 one-click unsubscribe = POST without Bearer/cookie.

import { FastifyInstance } from "fastify";
import { randomUUID } from "crypto";
import prisma from "../config/database";
import logger from "../config/logger";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";
import { sendVerifyMail, NotificationEvent } from "../services/resendMailerService";
import { attachNotificationEmail, markEmailVerified } from "../services/notificationService";
import { extractContactFromIdentityToken } from "../services/privyService";

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
const BACKEND_PUBLIC_URL =
  (process.env.BACKEND_PUBLIC_URL || process.env.FRONTEND_URL || "http://localhost:3001").replace(/\/$/, "");

const EVENT_VALUES = [
  "CREATOR_REVENUE_VERIFIED",
  "CREATOR_READY_FOR_IPO",
  "CREATOR_IPO_LIVE",
  "CREATOR_LISTED",
  "CREATOR_IPO_FAILED",
  "CREATOR_DIVIDEND_DUE",
  "CREATOR_DEFAULT_WARNING",
  "CREATOR_DEFAULTED",
  "CREATOR_VESTING_FAILED",
  "PRICE_ALERT",
  "DIVIDEND_CLAIMABLE",
  "HELD_CREATOR_IPO",
  "HELD_CREATOR_LISTED",
  "HELD_CREATOR_DEFAULT",
  "HELD_CREATOR_IPO_FAILED",
  "PORTFOLIO_MOVE",
  // Marketplace (T-059)
  "MARKET_INVITE",
  "MARKET_APPLICATION",
  "MARKET_DEAL_OPENED",
  "MARKET_MILESTONE_HOLD",
  "MARKET_MILESTONE_RELEASED",
  "MARKET_QUEST_CLAIMABLE",
  "MARKET_DISPUTE",
  // Agency (roster manager) + Cooperation (AGENCY.md §E0)
  "AGENCY_INVITE",
  "AGENCY_INVITE_RECEIVED",
  "AGENCY_INVITE_REMINDER",
  "AGENCY_LINK_ACCEPTED",
  "AGENCY_LINK_REVOKED",
  "AGENCY_DEAL_OPENED",
  "AGENCY_COMMISSION_ACCRUED",
  "AGENCY_PAYOUT",
  "COOPERATION_REQUEST",
  "COOPERATION_ACCEPTED",
  "COOPERATION_DECLINED",
] as const satisfies readonly NotificationEvent[];

const CHANNEL_VALUES = ["email", "telegram", "inapp"] as const;

/** Strip sensitive fields before returning a NotificationContact to the client. */
function sanitize(c: NonNullable<Awaited<ReturnType<typeof prisma.notificationContact.findUnique>>>) {
  return {
    walletAddress: c.walletAddress,
    email: c.email,
    emailVerified: c.emailVerified,
    telegramLinked: !!c.telegramChatId,
    privyDid: c.privyDid,
    prefs: c.prefs,
    kycStatus: c.kycStatus,
    kycVerifiedName: c.kycVerifiedName,
    kycVerifiedAt: c.kycVerifiedAt,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export async function notificationRoutes(app: FastifyInstance) {
  // ── GET /api/notifications/me ───────────────────────────────────────────
  app.get(
    "/me",
    { preHandler: [requireWalletAuth] },
    async (request: AuthenticatedRequest) => {
      const wallet = request.wallet!;
      const contact = await prisma.notificationContact.findUnique({
        where: { walletAddress: wallet },
      });
      return { contact: contact ? sanitize(contact) : null };
    }
  );

  // ── POST /api/notifications/contact ─────────────────────────────────────
  // Body: { email?: string; privyDid?: string }
  // Upserts the contact keyed by wallet. New/changed email → emailVerified=false,
  // fresh emailVerifyToken, verify mail sent.
  app.post<{ Body: { email?: string; privyDid?: string } }>(
    "/contact",
    {
      preHandler: [requireWalletAuth],
      schema: {
        body: {
          type: "object",
          properties: {
            email: { type: "string", format: "email", maxLength: 255 },
            privyDid: { type: "string", maxLength: 255 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request: AuthenticatedRequest & { body: any }, reply) => {
      const wallet = request.wallet!;
      const rawEmail = (request.body.email as string | undefined)?.toLowerCase().trim() || undefined;
      const privyDid = (request.body.privyDid as string | undefined)?.trim() || undefined;

      if (!rawEmail && !privyDid) {
        return reply.code(400).send({ error: "email or privyDid required" });
      }

      const existing = await prisma.notificationContact.findUnique({
        where: { walletAddress: wallet },
      });

      const emailChanged = rawEmail !== undefined && rawEmail !== existing?.email;
      const verifyToken = emailChanged ? randomUUID() : undefined;

      let contact;
      try {
        contact = await prisma.notificationContact.upsert({
          where: { walletAddress: wallet },
          create: {
            walletAddress: wallet,
            email: rawEmail,
            emailVerified: false,
            emailVerifyToken: verifyToken,
            privyDid,
          },
          update: {
            ...(rawEmail !== undefined ? { email: rawEmail } : {}),
            ...(emailChanged ? { emailVerified: false, emailVerifyToken: verifyToken } : {}),
            ...(privyDid !== undefined ? { privyDid } : {}),
          },
        });
      } catch (err: any) {
        // email + privyDid are both @unique — a collision means another wallet already owns it.
        if (err?.code === "P2002") {
          const t = String(err?.meta?.target ?? "");
          return reply.code(409).send({
            error: t.includes("email")
              ? "This email is already linked to another wallet — sign in with that wallet or use a different email."
              : "This identity is already linked to another wallet.",
          });
        }
        throw err;
      }

      // Send verify mail (best-effort, never block the response).
      if (emailChanged && rawEmail && verifyToken) {
        const verifyUrl = `${BACKEND_PUBLIC_URL}/api/notifications/verify-email/${verifyToken}`;
        sendVerifyMail(rawEmail, verifyUrl, wallet).catch((err) =>
          logger.error({ err, wallet }, "[Notifications] verify mail failed")
        );
      }

      return { success: true, contact: sanitize(contact) };
    }
  );

  // ── POST /api/notifications/prefs ───────────────────────────────────────
  // Body: { event: NotificationEvent; channel: "email"|"telegram"|"inapp"; enabled: boolean }
  app.post<{
    Body: { event: NotificationEvent; channel: "email" | "telegram" | "inapp"; enabled: boolean };
  }>(
    "/prefs",
    {
      preHandler: [requireWalletAuth],
      schema: {
        body: {
          type: "object",
          required: ["event", "channel", "enabled"],
          properties: {
            event: { type: "string", enum: EVENT_VALUES as unknown as string[] },
            channel: { type: "string", enum: CHANNEL_VALUES as unknown as string[] },
            enabled: { type: "boolean" },
          },
          additionalProperties: false,
        },
      },
    },
    async (request: AuthenticatedRequest & { body: any }, reply) => {
      const wallet = request.wallet!;
      const { event, channel, enabled } = request.body;

      const existing = await prisma.notificationContact.findUnique({
        where: { walletAddress: wallet },
      });
      if (!existing) {
        return reply.code(404).send({ error: "No contact — POST /contact first" });
      }

      const prefs =
        existing.prefs && typeof existing.prefs === "object" && !Array.isArray(existing.prefs)
          ? { ...(existing.prefs as Record<string, Record<string, boolean>>) }
          : {};
      prefs[event] = { ...(prefs[event] ?? {}), [channel]: enabled };

      const contact = await prisma.notificationContact.update({
        where: { walletAddress: wallet },
        data: { prefs },
      });

      return { success: true, contact: sanitize(contact) };
    }
  );

  // ── GET /api/notifications/verify-email/:token ──────────────────────────
  // Browser link from sendVerifyMail. Single-use.
  app.get<{ Params: { token: string } }>(
    "/verify-email/:token",
    async (request, reply) => {
      const { token } = request.params;
      const contact = await prisma.notificationContact.findUnique({
        where: { emailVerifyToken: token },
      });
      if (!contact) {
        return reply.redirect(`${FRONTEND_URL}/?email_verified=0`);
      }
      // Single choke point: sets emailVerified + clears token + converts any email-only agency
      // invites for this now-proven email (conversion is fire-and-forget inside — never blocks).
      await markEmailVerified(contact.walletAddress, contact.email);
      return reply.redirect(`${FRONTEND_URL}/?email_verified=1`);
    }
  );

  // ── Unsubscribe (GET browser-link + POST RFC-8058 one-click) ────────────
  // The "?event=<event>" query toggles a single event's email pref OFF; no
  // query disables ALL email prefs. We never delete the row (different from
  // the legacy PreLaunchSubscriber.unsubscribe — see plan §1.3).
  async function applyUnsubscribe(token: string, event: string | undefined): Promise<boolean> {
    const contact = await prisma.notificationContact.findUnique({
      where: { unsubscribeToken: token },
    });
    if (!contact) return false;

    const prefs: Record<string, Record<string, boolean>> =
      contact.prefs && typeof contact.prefs === "object" && !Array.isArray(contact.prefs)
        ? { ...(contact.prefs as Record<string, Record<string, boolean>>) }
        : {};

    if (event && EVENT_VALUES.includes(event as NotificationEvent)) {
      prefs[event] = { ...(prefs[event] ?? {}), email: false };
    } else {
      // No event → disable email for ALL known events.
      for (const ev of EVENT_VALUES) {
        prefs[ev] = { ...(prefs[ev] ?? {}), email: false };
      }
    }

    await prisma.notificationContact.update({
      where: { id: contact.id },
      data: { prefs },
    });
    return true;
  }

  app.get<{ Params: { token: string }; Querystring: { event?: string } }>(
    "/unsubscribe/:token",
    async (request, reply) => {
      await applyUnsubscribe(request.params.token, request.query.event);
      return reply.redirect(`${FRONTEND_URL}/?unsubscribed=1`);
    }
  );

  // RFC 8058 one-click POST. No body needed; query carries the event.
  // CSRF-skipped via SKIP_CSRF_PATHS in csrf.ts ('/api/notifications/unsubscribe').
  app.post<{ Params: { token: string }; Querystring: { event?: string } }>(
    "/unsubscribe/:token",
    async (request, reply) => {
      const ok = await applyUnsubscribe(request.params.token, request.query.event);
      return reply.code(ok ? 200 : 404).send({ ok });
    }
  );

  // ── POST /api/notifications/privy-link ──────────────────────────────────
  // Body: { identityToken: string }
  // Called from the frontend after a Privy login completes. Verifies the
  // identity token server-side, then attaches privyDid + the verified email
  // (alreadyVerified=true → no second verify mail) to the wallet-keyed
  // NotificationContact. Idempotent: re-calling with the same data is a no-op.
  // See NOTIFICATIONS-PRIVY-PLAN.md §5.3.
  app.post<{ Body: { identityToken: string } }>(
    "/privy-link",
    {
      preHandler: [requireWalletAuth],
      schema: {
        body: {
          type: "object",
          required: ["identityToken"],
          properties: {
            identityToken: { type: "string", minLength: 1 },
          },
          additionalProperties: false,
        },
      },
    },
    async (request: AuthenticatedRequest & { body: any }, reply) => {
      const wallet = request.wallet!;
      const { identityToken } = request.body;

      let info;
      try {
        info = await extractContactFromIdentityToken(identityToken);
      } catch (err) {
        logger.warn({ err, wallet }, "[Notifications] privy-link: identity token verify failed");
        return reply.code(401).send({ error: "Invalid Privy identity token" });
      }

      // Attach email as already-verified (Privy did OTP for us). No-op if unchanged + already verified.
      if (info.email) {
        await attachNotificationEmail(wallet, info.email, { alreadyVerified: true });
      }

      // Upsert privyDid (and any incoming email even without privyDid — but we don't reset emailVerified here).
      // If another contact already has this privyDid attached to a different wallet → skip silently
      // (Privy DID should be unique per wallet in our model; cross-wallet linkage isn't supported yet).
      try {
        await prisma.notificationContact.upsert({
          where: { walletAddress: wallet },
          create: { walletAddress: wallet, privyDid: info.did },
          update: { privyDid: info.did },
        });
      } catch (err: any) {
        if (err?.code === "P2002") {
          logger.warn({ wallet, did: info.did }, "[Notifications] privy-link: DID already linked to another wallet");
        } else {
          throw err;
        }
      }

      const contact = await prisma.notificationContact.findUnique({ where: { walletAddress: wallet } });
      return { success: true, contact: contact ? sanitize(contact) : null };
    }
  );

  // ── GET /api/notifications/telegram-link ────────────────────────────────
  // Generate (or reuse) the linking token; client opens t.me/<bot>?start=<token>.
  // The bot side (Phase 2) consumes the token in /api/telegram/webhook on /start.
  app.get(
    "/telegram-link",
    { preHandler: [requireWalletAuth] },
    async (request: AuthenticatedRequest, reply) => {
      const wallet = request.wallet!;
      const botUsername = process.env.TELEGRAM_BOT_USERNAME;
      if (!botUsername) {
        return reply.code(503).send({ error: "Telegram bot not configured yet (Phase 2)" });
      }

      let contact = await prisma.notificationContact.findUnique({
        where: { walletAddress: wallet },
      });
      if (!contact) {
        contact = await prisma.notificationContact.create({
          data: { walletAddress: wallet, telegramLinkToken: randomUUID() },
        });
      } else if (!contact.telegramLinkToken && !contact.telegramChatId) {
        contact = await prisma.notificationContact.update({
          where: { id: contact.id },
          data: { telegramLinkToken: randomUUID() },
        });
      }

      return {
        url: contact.telegramChatId
          ? null
          : `https://t.me/${botUsername}?start=${contact.telegramLinkToken}`,
        alreadyLinked: !!contact.telegramChatId,
      };
    }
  );
}
