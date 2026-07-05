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
import { notifyMilestoneHold } from "../services/notificationService";
import { anchorVerificationOnChain } from "../services/escrowService";
import { metricFetchKey, isClickMetric, isClickTask } from "../services/platformCapabilities";
import {
  fetchContentCached,
  promoteIfQualified,
  verifyDealMilestone,
  verifyQuestSubmission,
} from "../services/verificationService";

const INTERVAL_MS = Number(process.env.QUEST_TRACK_INTERVAL_MIN || "30") * 60_000;
const HOLD_HOURS = Number(process.env.MILESTONE_RELEASE_HOLD_HOURS || "48");

let timer: NodeJS.Timeout | null = null;
let running = false;

function metricValue(metrics: Record<string, number>, key: string): number {
  return Number(metrics[key] ?? metrics.views ?? 0);
}

// Shared metric-reached → x402 anchor + APPROVED_PENDING_RELEASE + D1 hold + notify.
// Used by the periodic poll (social metrics) AND the event-driven click path. Anchor
// failure ⇒ leaves it TRACKING (snapshot saved) so the next trigger retries (fail-closed).
async function anchorAndHold(m: any, key: string, target: number, current: number, metricSnap: any): Promise<boolean> {
  const verdict = { ...((m.verifyVerdict as any) ?? {}), metricReached: { key, target, current, at: metricSnap.lastCheckedAt } };
  const verdictHash16 = keccak256(JSON.stringify(verdict)).slice(0, 16);
  let verifyTx: string;
  try {
    ({ sig: verifyTx } = await anchorVerificationOnChain({ milestoneId: m.id, pass: true, amountUsdc: m.amountUsdc, verdictHash16 }));
  } catch (err) {
    logger.error({ err, milestoneId: m.id }, "[QuestTracking] metric anchor failed — staying TRACKING");
    await prisma.dealMilestone.update({ where: { id: m.id }, data: { metric: metricSnap } }).catch(() => null);
    return false;
  }
  await prisma.dealMilestone.update({
    where: { id: m.id },
    data: {
      metric: metricSnap,
      status: "APPROVED_PENDING_RELEASE",
      verifyVerdict: { ...verdict, verifyTx, verdictHash16 } as any,
      releaseEligibleAt: new Date(Date.now() + HOLD_HOURS * 3600_000),
      approvedAt: new Date(),
    },
  });
  const campaign = m.deal.campaign;
  notifyMilestoneHold({
    brandWallet: campaign.brand.walletAddress, milestoneId: m.id,
    campaignId: campaign.id, campaignTitle: campaign.title, amountUsdc: m.amountUsdc,
    heading: `"${m.title}" hit its metric target`,
    detailLine: `${key} ${current.toLocaleString()} / ${target.toLocaleString()} reached — deterministically verified.`,
  });
  logger.info(`[QuestTracking] milestone ${m.id} hit ${key} ${current}/${target} → anchored ${verifyTx.slice(0, 8)}… + hold started`);
  return true;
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
    if (!min) continue;

    // CLICKS task: read OUR redirector count (per-participant TrackedLink) — no social
    // API, no postUrl needed. Everything else: fetch the post + read the platform metric.
    let current: number;
    let label: string;
    let snapshot: Record<string, number> | undefined;
    if (isClickTask(sub.task.type)) {
      const tl = await prisma.trackedLink.findFirst({ where: { campaignId: sub.campaignId, creatorId: sub.creatorId, taskId: sub.taskId } });
      current = tl ? await prisma.linkClick.count({ where: { trackedLinkId: tl.id } }) : 0;
      label = "CLICKS";
    } else {
      if (!sub.postUrl) continue;
      label = metricFetchKey(sub.platform, String(params.metricKey ?? "")) || String(params.metricKey ?? "views");
      const content = await fetchContentCached(sub.platform, sub.postUrl).catch(() => null);
      if (!content) {
        await prisma.submission.update({ where: { id: sub.id }, data: { lastCheckedAt: new Date() } });
        continue;
      }
      current = metricValue(content.metrics, label);
      snapshot = content.metrics;
    }
    const reached = current >= min;
    await prisma.submission.update({
      where: { id: sub.id },
      data: {
        ...(snapshot ? { metricsSnapshot: snapshot as any } : {}),
        lastCheckedAt: new Date(),
        ...(reached ? { status: "PASSED" } : {}),
      },
    });
    if (reached) {
      logger.info(`[QuestTracking] submission ${sub.id} hit ${label} ${current}/${min} → PASSED`);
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
    const target = Number(metric.target ?? 0);
    if (!target) continue;
    const platform = (m.deal.campaign.platforms?.[0] as string) ?? "X";
    const clicksMetric = isClickMetric(String(metric.key ?? ""));

    // CLICKS: count OUR redirector clicks (count(LinkClick) = single source of truth)
    // — no social API. Everything else: fetch the post and read the platform metric.
    let current: number;
    let key: string;
    if (clicksMetric) {
      key = "CLICKS";
      const tl = await prisma.trackedLink.findFirst({
        where: { campaignId: m.deal.campaignId, creatorId: m.deal.creatorId, milestoneIndex: m.index },
      });
      current = tl ? await prisma.linkClick.count({ where: { trackedLinkId: tl.id } }) : Number(metric.current ?? 0);
    } else {
      const url = (m.evidence as any)?.url as string | undefined;
      if (!url) continue;
      key = metricFetchKey(platform, String(metric.key ?? "")) || String(metric.key ?? "views");
      const content = await fetchContentCached(platform, url).catch(() => null);
      current = content ? metricValue(content.metrics, key) : Number(metric.current ?? 0);
    }
    const reached = current >= target;
    const metricSnap = { ...metric, current, pct: Math.min(100, Math.round((current / target) * 100)), lastCheckedAt: new Date().toISOString() };

    if (!reached) {
      await prisma.dealMilestone.update({ where: { id: m.id }, data: { metric: metricSnap as any } });
      continue;
    }

    // threshold moment = deterministic PASS → x402 anchor + hold (shared helper)
    await anchorAndHold(m, key, target, current, metricSnap);
  }
}

// Event-driven click resolution: called by the redirector the instant a NEW unique
// click is recorded. Clicks live on OUR redirector, so we know the exact threshold
// moment — no polling needed (the periodic job stays only as a crash backstop). Runs
// async (never blocks the 302). Resolves BOTH a deal CLICKS milestone and a quest
// LINK_CLICKS task the moment its goal is hit.
export async function onClickRecorded(trackedLinkId: string): Promise<void> {
  const tl = await prisma.trackedLink.findUnique({ where: { id: trackedLinkId } });
  if (!tl || !tl.creatorId) return;
  const creatorId = tl.creatorId;
  const count = await prisma.linkClick.count({ where: { trackedLinkId } });

  if (tl.milestoneIndex != null) {
    const deal = await prisma.deal.findFirst({ where: { campaignId: tl.campaignId, creatorId } });
    if (!deal) return;
    const m = await prisma.dealMilestone.findFirst({
      where: { dealId: deal.id, index: tl.milestoneIndex, status: "TRACKING" },
      include: { deal: { include: { campaign: { include: { brand: true } } } } },
    });
    if (!m) return;
    const metric = (m.metric as any) ?? {};
    if (!isClickMetric(String(metric.key ?? ""))) return;
    const target = Number(metric.target ?? 0);
    if (!target) return;
    const metricSnap = { ...metric, current: count, pct: Math.min(100, Math.round((count / target) * 100)), lastCheckedAt: new Date().toISOString() };
    if (count < target) {
      await prisma.dealMilestone.update({ where: { id: m.id }, data: { metric: metricSnap as any } });
      return;
    }
    await anchorAndHold(m, "CLICKS", target, count, metricSnap);
  } else if (tl.taskId) {
    const sub = await prisma.submission.findFirst({
      where: { campaignId: tl.campaignId, creatorId, taskId: tl.taskId, status: "TRACKING" },
      include: { task: true },
    });
    if (!sub) return;
    const min = Number((sub.task.params as any)?.minMetric ?? 0);
    if (!min || count < min) return;
    await prisma.submission.update({ where: { id: sub.id }, data: { status: "PASSED", lastCheckedAt: new Date() } });
    logger.info(`[QuestTracking] submission ${sub.id} hit CLICKS ${count}/${min} → PASSED (event)`);
    await promoteIfQualified(sub.campaignId, sub.creatorId).catch((err) => logger.error({ err, submissionId: sub.id }, "[QuestTracking] promote failed"));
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
