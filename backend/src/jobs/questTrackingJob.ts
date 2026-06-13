// questTrackingJob — re-polls metric thresholds (§6.4) every ~30 min (env
// QUEST_TRACK_INTERVAL_MIN). One metric engine for BOTH modes:
//   • Quest submissions in TRACKING with params.minMetric → snapshot metrics;
//     threshold reached → PASSED → promoteIfQualified rolls the winner set
//     (instantly claimable). Only FUNDED/ACTIVE quests are polled — tracking
//     stops at quest end.
//   • Deal milestones in TRACKING with a metric target → snapshot; reached →
//     x402-C′-Anker zuerst, dann APPROVED_PENDING_RELEASE + D1 hold (never an
//     instant release; kein Anker ⇒ bleibt TRACKING).
//   • VERIFYING re-poll (§20.6 Bug-2 fix): deal milestones / quest submissions
//     parked by a transient fetch error or anchor failure are re-driven through
//     verifyDealMilestone/verifyQuestSubmission; MAX_FETCH_ATTEMPTS caps them
//     into REJECTED/FAILED with a resubmit reason.
// External API calls live here (NOT in the 30s campaignMonitorJob).

import { keccak256 } from "js-sha3";
import logger from "../config/logger";
import prisma from "../config/database";
import { notify } from "../services/notificationService";
import { anchorVerificationOnChain } from "../services/escrowService";
import { metricFetchKey } from "../services/platformCapabilities";
import {
  fetchContent,
  promoteIfQualified,
  verifyDealMilestone,
  verifyQuestSubmission,
} from "../services/verificationService";

const INTERVAL_MS = Number(process.env.QUEST_TRACK_INTERVAL_MIN || "30") * 60_000;
const HOLD_HOURS = Number(process.env.MILESTONE_RELEASE_HOLD_HOURS || "48");
const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

let timer: NodeJS.Timeout | null = null;
let running = false;

function metricValue(metrics: Record<string, number>, key: string): number {
  return Number(metrics[key] ?? metrics.views ?? 0);
}

async function trackSubmissions() {
  const stale = new Date(Date.now() - INTERVAL_MS);
  const subs = await prisma.submission.findMany({
    where: {
      status: "TRACKING",
      OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lte: stale } }],
      campaign: { status: { in: ["FUNDED", "ACTIVE"] } },
    },
    include: { task: true },
    take: 20,
  });
  for (const sub of subs) {
    const params = (sub.task.params as any) ?? {};
    const min = Number(params.minMetric ?? 0);
    // metricKey holds a MilestoneMetric name (LIKES/VIEWS/…); resolve to the
    // platform's fetcher key via the capability matrix (P9). Falls back to raw.
    const key = metricFetchKey(sub.platform, String(params.metricKey ?? "")) || String(params.metricKey ?? "views");
    if (!sub.postUrl || !min) continue;
    const content = await fetchContent(sub.platform, sub.postUrl).catch(() => null);
    if (!content) {
      await prisma.submission.update({ where: { id: sub.id }, data: { lastCheckedAt: new Date() } });
      continue;
    }
    const current = metricValue(content.metrics, key);
    const reached = current >= min;
    await prisma.submission.update({
      where: { id: sub.id },
      data: {
        metricsSnapshot: content.metrics as any,
        lastCheckedAt: new Date(),
        ...(reached ? { status: "PASSED" } : {}),
      },
    });
    if (reached) {
      logger.info(`[QuestTracking] submission ${sub.id} hit ${key} ${current}/${min} → PASSED`);
      await promoteIfQualified(sub.campaignId, sub.creatorId).catch((err) =>
        logger.error({ err, submissionId: sub.id }, "[QuestTracking] promote failed")
      );
    }
  }
}

async function trackMilestones() {
  const stale = new Date(Date.now() - INTERVAL_MS);
  const milestones = await prisma.dealMilestone.findMany({
    where: { status: "TRACKING" },
    include: { deal: { include: { campaign: { include: { brand: true } } } } },
    take: 20,
  });
  for (const m of milestones) {
    const metric = (m.metric as any) ?? {};
    const lastChecked = metric.lastCheckedAt ? new Date(metric.lastCheckedAt) : null;
    if (lastChecked && lastChecked > stale) continue;
    const url = (m.evidence as any)?.url as string | undefined;
    const target = Number(metric.target ?? 0);
    const platform = (m.deal.campaign.platforms?.[0] as string) ?? "X";
    // metric.key is a MilestoneMetric name (LIKES/VIEWS/…) → platform fetcher key (P9)
    const key = metricFetchKey(platform, String(metric.key ?? "")) || String(metric.key ?? "views");
    if (!url || !target) continue;
    const content = await fetchContent(platform, url).catch(() => null);
    const current = content ? metricValue(content.metrics, key) : Number(metric.current ?? 0);
    const reached = current >= target;
    const metricSnap = { ...metric, current, pct: Math.min(100, Math.round((current / target) * 100)), lastCheckedAt: new Date().toISOString() };

    if (!reached) {
      await prisma.dealMilestone.update({ where: { id: m.id }, data: { metric: metricSnap as any } });
      continue;
    }

    // x402 C′ (§21.3 / §20.6 Bug-1 fix): the threshold moment IS the deterministic
    // PASS of a metric milestone — without the anchor here, the verifyTx release
    // gate would withhold it forever. Anchor failure ⇒ stay TRACKING, next tick.
    const verdict = { ...((m.verifyVerdict as any) ?? {}), metricReached: { key, target, current, at: metricSnap.lastCheckedAt } };
    const verdictHash16 = keccak256(JSON.stringify(verdict)).slice(0, 16);
    let verifyTx: string;
    try {
      ({ sig: verifyTx } = await anchorVerificationOnChain({ milestoneId: m.id, pass: true, amountUsdc: m.amountUsdc, verdictHash16 }));
    } catch (err) {
      logger.error({ err, milestoneId: m.id }, "[QuestTracking] metric anchor failed — staying TRACKING");
      await prisma.dealMilestone.update({ where: { id: m.id }, data: { metric: metricSnap as any } }).catch(() => null);
      continue;
    }

    await prisma.dealMilestone.update({
      where: { id: m.id },
      data: {
        metric: metricSnap as any,
        status: "APPROVED_PENDING_RELEASE",
        verifyVerdict: { ...verdict, verifyTx, verdictHash16 } as any,
        releaseEligibleAt: new Date(Date.now() + HOLD_HOURS * 3600_000),
        approvedAt: new Date(),
      },
    });

    // D1: same hold-started event the instant-pass path sends (verifyDealMilestone)
    const campaign = m.deal.campaign;
    const amount = (Number(m.amountUsdc) / 1e6).toLocaleString();
    notify(campaign.brand.walletAddress, "MARKET_MILESTONE_HOLD", {
      dedupeKey: `mkt-hold:${m.id}`,
      payload: {
        subject: `Challenge-Window gestartet — ${campaign.title}`,
        badge: "CHALLENGE-WINDOW",
        heading: `"${m.title}" hat das Metrik-Ziel erreicht`,
        body: `${key} ${current.toLocaleString()} / ${target.toLocaleString()} erreicht — deterministisch verifiziert. ${amount} USDC werden nach Ablauf des ${HOLD_HOURS}h-Fensters automatisch freigegeben — Einspruch ist deine einzige Aktion (im Studio).`,
        ctaText: "Im Studio ansehen →",
        ctaUrl: `${FRONTEND_URL}/marketplace/studio/${campaign.id}`,
      },
    }).catch(() => null);
    logger.info(`[QuestTracking] milestone ${m.id} hit ${key} ${current}/${target} → anchored ${verifyTx.slice(0, 8)}… + hold started`);
  }
}

// ── VERIFYING re-poll (§20.6 Bug-2 fix) ──────────────────────────────────────
// verifyDealMilestone/verifyQuestSubmission run ONLY on submit (setImmediate);
// a transient fetch error, a failed C′ anchor or a deploy restart parked items
// in VERIFYING forever. Re-drive them here; the MAX_FETCH_ATTEMPTS branches in
// verificationService then terminate stuck items with a resubmit reason.

async function retryVerifyingMilestones() {
  const stale = new Date(Date.now() - INTERVAL_MS);
  const milestones = await prisma.dealMilestone.findMany({
    where: { status: "VERIFYING" },
    select: { id: true, evidence: true },
    take: 10,
  });
  for (const m of milestones) {
    const ev = (m.evidence as any) ?? {};
    const last = ev.lastTriedAt ?? ev.submittedAt ?? null;
    if (last && new Date(last) > stale) continue; // fresh submit / recent try — let setImmediate finish
    await verifyDealMilestone(m.id).catch((err) =>
      logger.error({ err, milestoneId: m.id }, "[QuestTracking] milestone re-verify failed")
    );
  }
}

async function retryVerifyingSubmissions() {
  const stale = new Date(Date.now() - INTERVAL_MS);
  const subs = await prisma.submission.findMany({
    where: {
      status: "VERIFYING",
      OR: [{ lastCheckedAt: null }, { lastCheckedAt: { lte: stale } }],
      createdAt: { lte: stale },
      campaign: { status: { in: ["FUNDED", "ACTIVE"] } },
    },
    select: { id: true },
    take: 20,
  });
  for (const s of subs) {
    await verifyQuestSubmission(s.id).catch((err) =>
      logger.error({ err, submissionId: s.id }, "[QuestTracking] submission re-verify failed")
    );
  }
}

export async function runQuestTrackingTick() {
  await trackSubmissions();
  await trackMilestones();
  await retryVerifyingMilestones();
  await retryVerifyingSubmissions();
}

export function startQuestTrackingJob() {
  if (timer) return;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runQuestTrackingTick();
    } catch (err) {
      logger.error({ err }, "[QuestTracking] tick failed");
    } finally {
      running = false;
    }
  }, Math.max(60_000, INTERVAL_MS));
  logger.info(`[QuestTracking] started (every ${Math.max(60_000, INTERVAL_MS) / 60000} min)`);
}
