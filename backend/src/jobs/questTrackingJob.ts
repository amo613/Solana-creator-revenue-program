// questTrackingJob — re-polls metric thresholds (§6.4) every ~30 min (env
// QUEST_TRACK_INTERVAL_MIN). One metric engine for BOTH modes:
//   • Quest submissions in TRACKING with params.minMetric → snapshot metrics;
//     threshold reached → PASSED (settlement re-check still applies).
//   • Deal milestones in TRACKING with a metric target → snapshot; reached →
//     APPROVED_PENDING_RELEASE + D1 hold (never an instant release).
// External API calls live here (NOT in the 30s campaignMonitorJob).

import logger from "../config/logger";
import prisma from "../config/database";
import { fetchContent } from "../services/verificationService";

const INTERVAL_MS = Number(process.env.QUEST_TRACK_INTERVAL_MIN || "30") * 60_000;
const HOLD_HOURS = Number(process.env.MILESTONE_RELEASE_HOLD_HOURS || "48");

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
    const key = String(params.metricKey ?? "views");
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
    if (reached) logger.info(`[QuestTracking] submission ${sub.id} hit ${key} ${current}/${min} → PASSED`);
  }
}

async function trackMilestones() {
  const stale = new Date(Date.now() - INTERVAL_MS);
  const milestones = await prisma.dealMilestone.findMany({
    where: { status: "TRACKING" },
    include: { deal: { include: { campaign: true } } },
    take: 20,
  });
  for (const m of milestones) {
    const metric = (m.metric as any) ?? {};
    const lastChecked = metric.lastCheckedAt ? new Date(metric.lastCheckedAt) : null;
    if (lastChecked && lastChecked > stale) continue;
    const url = (m.evidence as any)?.url as string | undefined;
    const target = Number(metric.target ?? 0);
    const key = String(metric.key ?? "views");
    const platform = (m.deal.campaign.platforms?.[0] as string) ?? "X";
    if (!url || !target) continue;
    const content = await fetchContent(platform, url).catch(() => null);
    const current = content ? metricValue(content.metrics, key) : Number(metric.current ?? 0);
    const reached = current >= target;
    await prisma.dealMilestone.update({
      where: { id: m.id },
      data: {
        metric: { ...metric, current, pct: Math.min(100, Math.round((current / target) * 100)), lastCheckedAt: new Date().toISOString() } as any,
        ...(reached
          ? { status: "APPROVED_PENDING_RELEASE", releaseEligibleAt: new Date(Date.now() + HOLD_HOURS * 3600_000), approvedAt: new Date() }
          : {}),
      },
    });
    if (reached) logger.info(`[QuestTracking] milestone ${m.id} hit ${key} ${current}/${target} → hold started`);
  }
}

export async function runQuestTrackingTick() {
  await trackSubmissions();
  await trackMilestones();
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
