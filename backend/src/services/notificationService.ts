// notificationService — central fan-out for Creator/Investor notifications.
//
// NOTIFICATIONS-PRIVY-PLAN.md §4.1. Callers (jobs + routes) only ever invoke
// notify() / notifyMany(); the resolution of contact, prefs, dedupe, and
// per-channel send (email/telegram/inapp) happens here. ALWAYS fire-and-forget:
// every caller wraps the call in .catch(() => {}) so a failed mail never
// crashes the critical path (IPO end, dividend fund, trade confirmation).

import { randomUUID } from "crypto";
import prisma from "../config/database";
import redis from "../config/redis";
import logger from "../config/logger";
import { sendEventMail, sendVerifyMail, renderEventText, NotificationEvent } from "./resendMailerService";

// Backend-side public URL — used for email links that hit backend routes
// (verify-email, unsubscribe). FRONTEND_URL would be wrong: those paths only
// exist on the backend and only "work" via FRONTEND_URL if a Next.js rewrite
// proxies /api/* to the backend (true locally, NOT guaranteed in prod).
const BACKEND_PUBLIC_URL =
  (process.env.BACKEND_PUBLIC_URL || process.env.FRONTEND_URL || "http://localhost:3001").replace(/\/$/, "");

export type NotifChannel = "email" | "telegram" | "inapp";

export interface NotifyOpts {
  /**
   * Idempotency key for this specific notification — combined with (wallet, event, channel)
   * to form the @@unique constraint on NotificationLog. Same dedupeKey twice = second send
   * is silently skipped. Examples:
   *   "verify:<creatorId>"            (one-time per creator)
   *   "ipolive:<creatorId>"           (one-time per IPO)
   *   "divclaim:<roundId>"            (one-time per round)
   *   "alert:<alertId>"               (one-time per price-alert firing)
   *   "vestfail:<creatorId>:<date>"   (one per day per creator)  ← use Date bucket, NOT Date.now()
   */
  dedupeKey: string;
  /** Free-form data passed to the template renderer. See resendMailerService.renderEvent. */
  payload: Record<string, unknown>;
}

interface ResolvedPrefs {
  email: boolean;
  telegram: boolean;
  inapp: boolean;
}

/**
 * Default per-event preferences (NOTIFICATIONS-PRIVY-PLAN.md §4.6).
 * Creator-lifecycle + DIVIDEND_CLAIMABLE are default-ON; investor noise is opt-in.
 * User-set prefs in NotificationContact.prefs[event] override these.
 */
const DEFAULT_PREFS: Record<NotificationEvent, ResolvedPrefs> = {
  CREATOR_REVENUE_VERIFIED: { email: true, telegram: true, inapp: true },
  CREATOR_READY_FOR_IPO:    { email: true, telegram: true, inapp: true },
  CREATOR_IPO_LIVE:         { email: true, telegram: true, inapp: true },
  CREATOR_LISTED:           { email: true, telegram: true, inapp: true },
  CREATOR_IPO_FAILED:       { email: true, telegram: true, inapp: true },
  CREATOR_DIVIDEND_DUE:     { email: true, telegram: true, inapp: true },
  CREATOR_DEFAULT_WARNING:  { email: true, telegram: true, inapp: true },
  CREATOR_DEFAULTED:        { email: true, telegram: true, inapp: true },
  CREATOR_VESTING_FAILED:   { email: true, telegram: true, inapp: true },
  PRICE_ALERT:              { email: false, telegram: false, inapp: true }, // opt-in
  DIVIDEND_CLAIMABLE:       { email: true, telegram: true, inapp: true },
  HELD_CREATOR_IPO:         { email: false, telegram: false, inapp: true }, // opt-in
  HELD_CREATOR_LISTED:      { email: false, telegram: false, inapp: true }, // opt-in
  HELD_CREATOR_DEFAULT:     { email: false, telegram: false, inapp: true }, // opt-in
  HELD_CREATOR_IPO_FAILED:  { email: true,  telegram: true,  inapp: true }, // money-critical → default-ON
  PORTFOLIO_MOVE:           { email: false, telegram: false, inapp: true }, // opt-in
  // Marketplace (T-059) — lifecycle alerts are money-/deal-relevant → default-ON
  MARKET_INVITE:             { email: true, telegram: true, inapp: true },
  MARKET_APPLICATION:        { email: true, telegram: true, inapp: true },
  MARKET_DEAL_OPENED:        { email: true, telegram: true, inapp: true },
  MARKET_MILESTONE_HOLD:     { email: true, telegram: true, inapp: true },
  MARKET_MILESTONE_RELEASED: { email: true, telegram: true, inapp: true },
  MARKET_QUEST_CLAIMABLE:    { email: true, telegram: true, inapp: true },
  MARKET_DISPUTE:            { email: true, telegram: true, inapp: true },
  // ── Agency + Cooperation (AGENCY.md §7) — deal-/relationship-relevant → default-ON ──
  AGENCY_INVITE:             { email: true, telegram: true, inapp: true },
  AGENCY_INVITE_RECEIVED:    { email: true, telegram: true, inapp: true },
  AGENCY_INVITE_REMINDER:    { email: true, telegram: true, inapp: true }, // email-driven (outreach to not-yet-registered creators)
  AGENCY_LINK_ACCEPTED:      { email: true, telegram: true, inapp: true },
  AGENCY_LINK_REVOKED:       { email: true, telegram: true, inapp: true },
  AGENCY_DEAL_OPENED:        { email: true, telegram: true, inapp: true },
  AGENCY_COMMISSION_ACCRUED: { email: true, telegram: true, inapp: true },
  AGENCY_PAYOUT:             { email: true, telegram: true, inapp: true },
  COOPERATION_REQUEST:       { email: true, telegram: true, inapp: true },
  COOPERATION_ACCEPTED:      { email: true, telegram: true, inapp: true },
  COOPERATION_DECLINED:      { email: true, telegram: true, inapp: true },
};

function resolvePrefs(
  event: NotificationEvent,
  contactPrefs: unknown
): ResolvedPrefs {
  const def = DEFAULT_PREFS[event];
  if (!contactPrefs || typeof contactPrefs !== "object") return def;
  const eventPrefs = (contactPrefs as Record<string, unknown>)[event];
  if (!eventPrefs || typeof eventPrefs !== "object") return def;
  const e = eventPrefs as Record<string, unknown>;
  return {
    email:    typeof e.email === "boolean" ? e.email : def.email,
    telegram: typeof e.telegram === "boolean" ? e.telegram : def.telegram,
    inapp:    typeof e.inapp === "boolean" ? e.inapp : def.inapp,
  };
}

/**
 * Insert a NotificationLog row for the (wallet, event, channel, dedupeKey) tuple.
 * Returns true if inserted (first send), false if a row already exists (duplicate).
 *
 * Uses the @@unique constraint as the dedupe primitive — race-safe.
 */
async function tryReserveSend(
  wallet: string,
  event: NotificationEvent,
  channel: NotifChannel,
  dedupeKey: string
): Promise<boolean> {
  try {
    await prisma.notificationLog.create({
      data: { walletAddress: wallet, event, channel, dedupeKey },
    });
    return true;
  } catch (err: any) {
    if (err?.code === "P2002") return false; // already sent
    throw err;
  }
}

// Plain-text Telegram message — the SAME per-event copy the email renders
// (renderEventText), just as text: subject as the title line, the body, then the CTA.
// Telegram auto-links bare URLs, so no parse_mode (and no HTML-escaping) needed.
function renderTelegram(event: NotificationEvent, payload: Record<string, unknown>): string {
  const c = renderEventText(event, payload);
  const lines = [c.subject];
  if (c.body) lines.push("", c.body);
  if (c.ctaUrl) lines.push("", `${c.ctaText} ${c.ctaUrl}`.trim());
  return lines.join("\n");
}

/**
 * Send one notification. Loads contact, resolves prefs, dedupes per channel,
 * fans out to email (Resend) / telegram / inapp (Redis pub/sub).
 *
 * Never throws — all per-channel failures are logged and swallowed so a bad
 * email provider state cannot break the trigger site.
 */
export async function notify(
  wallet: string,
  event: NotificationEvent,
  opts: NotifyOpts
): Promise<void> {
  try {
    const contact = await prisma.notificationContact.findUnique({
      where: { walletAddress: wallet },
    });

    // No contact → still publish in-app (best effort), skip email/telegram.
    const prefs = resolvePrefs(event, contact?.prefs);

    // ── In-app (Redis → WebSocket) ────────────────────────────────────────
    if (prefs.inapp) {
      // No dedupe on inapp — it's ephemeral, the WS hook handles client-side dedup.
      // Publish the RENDERED content (same copy as email/telegram) so the toast has a
      // real heading/body/CTA for EVERY event — not just the marketplace ones that
      // happen to pre-compose it in their payload.
      const c = renderEventText(event, opts.payload);
      redis
        .publish(
          `notifs:${wallet}`,
          JSON.stringify({
            event,
            payload: { badge: c.badge, heading: c.heading, body: c.body, ctaText: c.ctaText, ctaUrl: c.ctaUrl },
            timestamp: Date.now(),
          })
        )
        .catch((err) => logger.error({ err, wallet, event }, "[Notify] redis publish failed"));
    }

    if (!contact) return;

    // ── Email (Resend) ────────────────────────────────────────────────────
    if (prefs.email && contact.email && contact.emailVerified) {
      const reserved = await tryReserveSend(wallet, event, "email", opts.dedupeKey);
      if (reserved) {
        // Backend route — must use BACKEND_PUBLIC_URL, not FRONTEND_URL.
        const unsubscribeUrl = `${BACKEND_PUBLIC_URL}/api/notifications/unsubscribe/${contact.unsubscribeToken}?event=${event}`;
        try {
          await sendEventMail(contact.email, event, opts.payload, unsubscribeUrl);
        } catch (err) {
          logger.error({ err, wallet, event, dedupeKey: opts.dedupeKey }, "[Notify] email send failed");
          // Rollback the log row so a retry can re-attempt. If the rollback ITSELF
          // fails, the dedupe row survives and this notification is permanently
          // suppressed (never retried) — so surface it loudly instead of swallowing.
          await prisma.notificationLog
            .deleteMany({
              where: { walletAddress: wallet, event, channel: "email", dedupeKey: opts.dedupeKey },
            })
            .catch((rbErr) =>
              logger.error(
                { rbErr, wallet, event, dedupeKey: opts.dedupeKey },
                "[Notify] log rollback failed after email error — event now permanently deduped (will NOT retry)"
              )
            );
        }
      }
    }

    // ── Telegram ──────────────────────────────────────────────────────────
    // Same platform bot as the marketplace TELEGRAM_JOIN checker; chatId is bound
    // once via the deep-link + /api/webhooks/telegram. Mirrors the email rollback.
    if (prefs.telegram && contact.telegramChatId) {
      const reserved = await tryReserveSend(wallet, event, "telegram", opts.dedupeKey);
      if (reserved) {
        const { sendTelegramMessage } = await import("./telegramService");
        const ok = await sendTelegramMessage(contact.telegramChatId, renderTelegram(event, opts.payload));
        if (!ok) {
          // send failed → roll back the dedup row so a retry can re-attempt (mirrors email)
          logger.error({ wallet, event, dedupeKey: opts.dedupeKey }, "[Notify] telegram send failed");
          await prisma.notificationLog
            .deleteMany({ where: { walletAddress: wallet, event, channel: "telegram", dedupeKey: opts.dedupeKey } })
            .catch((rbErr) =>
              logger.error(
                { rbErr, wallet, event, dedupeKey: opts.dedupeKey },
                "[Notify] log rollback failed after telegram error — event now permanently deduped (will NOT retry)"
              )
            );
        }
      }
    }
  } catch (err) {
    // Last-resort guard: notify() must NEVER throw to the caller.
    logger.error({ err, wallet, event, dedupeKey: opts.dedupeKey }, "[Notify] unexpected failure (swallowed)");
  }
}

// Milestone challenge-window hold (D1) — fired BOTH on instant deterministic pass
// (verifyDealMilestone) and on metric-threshold reach (questTrackingJob). Same
// notification; only the heading + detail line differ → one helper, no duplicated
// payload (DRY). Caller passes the two variable parts.
const MKT_FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
const MKT_HOLD_HOURS = Number(process.env.MILESTONE_RELEASE_HOLD_HOURS || "48");

export function notifyMilestoneHold(opts: {
  brandWallet: string; milestoneId: string; campaignId: string; campaignTitle: string;
  amountUsdc: bigint; heading: string; detailLine: string;
}): Promise<void> {
  const amount = (Number(opts.amountUsdc) / 1e6).toLocaleString();
  return notify(opts.brandWallet, "MARKET_MILESTONE_HOLD", {
    dedupeKey: `mkt-hold:${opts.milestoneId}`,
    payload: {
      subject: `Challenge window started — ${opts.campaignTitle}`,
      badge: "CHALLENGE WINDOW",
      heading: opts.heading,
      body: `${opts.detailLine} ${amount} USDC auto-releases after the ${MKT_HOLD_HOURS}h window — disputing it (in the Studio) is your only action.`,
      ctaText: "View in Studio →",
      ctaUrl: `${MKT_FRONTEND_URL}/marketplace/studio/${opts.campaignId}`,
    },
  }).catch(() => undefined);
}

/**
 * Batched fan-out to many wallets (e.g. all holders of a dividend round).
 * Chunked to ~50 in-flight at a time to respect Resend rate-limits
 * (Free = 100/day, Pro = 10/sec). Uses allSettled so a single bad recipient
 * never aborts the batch.
 */
export async function notifyMany(
  wallets: string[],
  event: NotificationEvent,
  perWallet: (wallet: string) => NotifyOpts
): Promise<void> {
  if (wallets.length === 0) return;
  const CHUNK = 50;
  for (let i = 0; i < wallets.length; i += CHUNK) {
    const slice = wallets.slice(i, i + CHUNK);
    await Promise.allSettled(slice.map((w) => notify(w, event, perWallet(w))));
  }
}

/**
 * Upsert a NotificationContact with an email + (optionally) fire a verify mail.
 *
 * Used during creator onboarding (creators.ts /init) and the generic
 * POST /api/notifications/contact. Will also be used in Phase 1 from the Privy
 * identity-token flow: when Privy provides an email it has already OTP-verified
 * for us, the caller passes `alreadyVerified: true` so we trust Privy's check
 * and skip our own confirm mail — saves the user a redundant click.
 *
 * No-op if the email is unchanged AND already verified. Never throws —
 * always logs + swallows.
 */
export async function attachNotificationEmail(
  wallet: string,
  rawEmail: string,
  opts?: { alreadyVerified?: boolean }
): Promise<"ok" | "email_taken" | "invalid" | "error"> {
  const email = rawEmail.toLowerCase().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    logger.warn({ wallet }, "[Notify] attachNotificationEmail: invalid email shape — ignored");
    return "invalid";
  }
  const alreadyVerified = !!opts?.alreadyVerified;
  try {
    const existing = await prisma.notificationContact.findUnique({
      where: { walletAddress: wallet },
    });
    // Skip if already verified, OR if this email belongs to a linked Privy identity
    // (Privy already OTP-verified it). The privyDid clause guards the race where the
    // privy-link write hasn't flipped emailVerified yet when onboarding /init runs —
    // otherwise a Privy user gets a redundant "confirm your email" mail.
    if (existing?.email === email && (existing.emailVerified || !!existing.privyDid)) return "ok";

    // alreadyVerified=true (Privy path): trust the upstream, no token, no mail.
    // alreadyVerified=false (manual path): generate a single-use verify token + send mail.
    const verifyToken = alreadyVerified ? null : randomUUID();
    await prisma.notificationContact.upsert({
      where: { walletAddress: wallet },
      create: {
        walletAddress: wallet,
        email,
        emailVerified: alreadyVerified,
        emailVerifyToken: verifyToken,
      },
      update: {
        email,
        emailVerified: alreadyVerified,
        emailVerifyToken: verifyToken,
      },
    });

    if (alreadyVerified) {
      // Privy already OTP-verified this email → fire the agency-invite conversion (choke-point parity
      // with the verify-link path). No-op until a Creator row exists — creators.ts /init fires it again.
      fireAgencyInviteConversion(wallet, email).catch(() => null);
    } else if (verifyToken) {
      const verifyUrl = `${BACKEND_PUBLIC_URL}/api/notifications/verify-email/${verifyToken}`;
      sendVerifyMail(email, verifyUrl, wallet).catch((err) =>
        logger.error({ err, wallet }, "[Notify] verify mail failed")
      );
    }
    return "ok";
  } catch (err: any) {
    if (err?.code === "P2002") {
      // The email is already @unique-bound to ANOTHER wallet — do NOT pretend success.
      logger.warn({ wallet, email }, "[Notify] email already linked to ANOTHER wallet — not attached (P2002)");
      return "email_taken";
    }
    logger.error({ err, wallet }, "[Notify] attachNotificationEmail failed (swallowed)");
    return "error";
  }
}

// Fire the (idempotent) agency-invite conversion for a wallet whose email is now proven. Dynamic
// import breaks the service→route cycle (agencies.ts imports this service). No-op without a Creator
// row yet — creators.ts /init fires it again once the creator exists (covers the Privy signup order).
export async function fireAgencyInviteConversion(walletAddress: string, rawEmail: string | null): Promise<void> {
  const email = (rawEmail || "").trim().toLowerCase();
  if (!email) return;
  try {
    const { convertPendingAgencyInvitesForEmail } = await import("../routes/agencies");
    await convertPendingAgencyInvitesForEmail(walletAddress, email);
  } catch (err) {
    logger.warn({ err: (err as Error)?.message, walletAddress }, "[Notify] agency-invite conversion failed");
  }
}

// THE single choke point for "an email is now verified": set the flag, clear the token, and fire the
// agency-invite conversion. EVERY path that proves an email (verify-link click, Privy OTP) routes here
// so conversion can never silently drift away from a future verification path again.
export async function markEmailVerified(walletAddress: string, rawEmail: string | null): Promise<void> {
  await prisma.notificationContact.update({
    where: { walletAddress },
    data: { emailVerified: true, emailVerifyToken: null },
  }).catch((err) => logger.error({ err, walletAddress }, "[Notify] markEmailVerified update failed"));
  await fireAgencyInviteConversion(walletAddress, rawEmail);
}
