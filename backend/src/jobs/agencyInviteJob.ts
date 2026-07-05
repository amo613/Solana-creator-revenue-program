// agencyInviteJob — bulk-roster outreach lifecycle (AGENCY.md §5.5.5 / §F1.4).
// Mirrors campaignMonitorJob's setInterval style (hourly is plenty for day-grained
// thresholds):
//   • 21d ungeclaimt → one reminder email (AGENCY_INVITE_REMINDER, status=REMINDED).
//     Reminders do NOT count toward the 150/agency/30d outreach cap.
//   • 30d ungeclaimt (expiresAt) → status=EXPIRED (drops out of roster/pending views).

import logger from "../config/logger";
import prisma from "../config/database";
import { sendAgencyOutreachEmail } from "../services/resendMailerService";

const INTERVAL_MS = Number(process.env.AGENCY_INVITE_TICK_MS || 3600_000); // hourly
const REMINDER_AFTER_MS = 21 * 24 * 3600 * 1000;
const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

let timer: NodeJS.Timeout | null = null;
let running = false;

async function processReminders() {
  const cutoff = new Date(Date.now() - REMINDER_AFTER_MS);
  const due = await prisma.pendingAgencyInvite.findMany({
    where: {
      // ONLY genuinely-EMAILED rows get a reminder. A PENDING row was NEVER sent (throttled/failed),
      // so reminding it would be a FIRST contact that bypasses the 150/30d outreach cap (review fix).
      status: "EMAILED",
      reminderSentAt: null,
      createdAt: { lte: cutoff },
      expiresAt: { gt: new Date() },
    },
    include: { agency: { select: { name: true } } },
    take: 50,
  });
  for (const p of due) {
    if (!p.email) continue;
    // Atomically CLAIM the row (REMINDED) BEFORE sending (review fix): a conditional
    // update on reminderSentAt:null means a concurrent tick can't also send → no duplicate
    // outreach. If the send then fails, the reminder is simply skipped (never doubled).
    const claimed = await prisma.pendingAgencyInvite.updateMany({
      where: { id: p.id, reminderSentAt: null },
      data: { status: "REMINDED", reminderSentAt: new Date() },
    });
    if (claimed.count === 0) continue; // another worker already claimed it
    try {
      await sendAgencyOutreachEmail({
        email: p.email,
        agencyName: p.agency.name,
        commissionBps: p.commissionBps,
        signupUrl: `${FRONTEND_URL}/creator-onboarding/step-1`,
        reportUrl: `${FRONTEND_URL}/agency/${p.agencyId}/report`,
      });
      logger.info({ pendingId: p.id }, "[AgencyInvite] reminder sent");
    } catch (err: any) {
      logger.warn({ err: err?.message, pendingId: p.id }, "[AgencyInvite] reminder failed (already marked REMINDED — not retried)");
    }
  }
}

async function processExpiry() {
  const res = await prisma.pendingAgencyInvite.updateMany({
    where: { status: { in: ["PENDING", "EMAILED", "REMINDED"] }, expiresAt: { lte: new Date() } },
    data: { status: "EXPIRED" },
  });
  if (res.count > 0) logger.info(`[AgencyInvite] expired ${res.count} pending invite(s)`);
}

export async function runAgencyInviteTick() {
  await processReminders();
  await processExpiry();
}

export function startAgencyInviteJob() {
  if (timer) return;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runAgencyInviteTick();
    } catch (err) {
      logger.error({ err }, "[AgencyInvite] tick failed");
    } finally {
      running = false;
    }
  }, INTERVAL_MS);
  logger.info(`[AgencyInvite] started (every ${INTERVAL_MS / 1000}s)`);
}
