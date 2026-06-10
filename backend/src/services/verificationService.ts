// verificationService — EPIC F skeleton (T-040): the predicate router + the
// safe defaults. SECURITY POSTURE: until a platform checker is implemented for
// a task type, the verdict is NEVER an auto-pass — it routes to NEEDS_REVIEW
// (admin queue). Money only moves on a verdict with confidence ≥
// AI_AUTOAPPROVE_CONFIDENCE from a REAL checker, followed by the D1 hold.
//
// Checkers to land next (per §6.1): X own-timeline (OAuth), twitterapi.io
// follow-check, YouTube Data API, TikTok Apify+Display, Telegram bot, IG Graph,
// AI content/vision verdict (openrouter). VERIFICATION_MODE=content_only|author_bound.

import prisma from "../config/database";
import logger from "../config/logger";

const HOLD_HOURS = Number(process.env.MILESTONE_RELEASE_HOLD_HOURS || "48");

export type Verdict = {
  pass: boolean;
  confidence: number;
  source: string;
  reason: string;
  predicates: { label: string; pass: boolean; detail: string }[];
};

const PLATFORM_HOSTS: Record<string, RegExp> = {
  X: /(^|\.)x\.com$|(^|\.)twitter\.com$/i,
  YOUTUBE: /(^|\.)youtube\.com$|(^|\.)youtu\.be$/i,
  TIKTOK: /(^|\.)tiktok\.com$/i,
  INSTAGRAM: /(^|\.)instagram\.com$/i,
  TELEGRAM: /(^|\.)t\.me$|(^|\.)telegram\.me$/i,
};

/** Structural pre-checks that need no API: URL parses + host matches the task platform. */
function structuralCheck(url: string, platform: string): Verdict {
  const predicates: Verdict["predicates"] = [];
  let host = "";
  let parses = false;
  try {
    host = new URL(url).hostname;
    parses = true;
  } catch {
    /* not a URL */
  }
  predicates.push({ label: "Evidence is a valid URL", pass: parses, detail: parses ? host : "unparseable" });
  const hostOk = parses && (PLATFORM_HOSTS[platform]?.test(host) ?? false);
  predicates.push({ label: `URL is on ${platform}`, pass: hostOk, detail: host || "—" });
  const pass = parses && hostOk;
  return {
    pass,
    // structural checks alone NEVER clear the 0.80 auto-approve bar
    confidence: pass ? 0.5 : 0.1,
    source: "structural",
    reason: pass
      ? "URL structure valid; platform checker not yet implemented → routed to admin review."
      : "Evidence URL is invalid or on the wrong platform.",
    predicates,
  };
}

/** Deal milestone: verify the submitted deliverable, then hold (D1) or escalate. */
export async function verifyDealMilestone(milestoneId: string): Promise<void> {
  const m = await prisma.dealMilestone.findUnique({
    where: { id: milestoneId },
    include: { deal: { include: { campaign: true, creator: true } } },
  });
  if (!m || m.status !== "VERIFYING") return;
  const url = (m.evidence as any)?.url as string | undefined;
  const platform = (m.deal.campaign.platforms?.[0] as string) ?? "X";
  const verdict = structuralCheck(url ?? "", platform);

  if (!verdict.pass) {
    await prisma.dealMilestone.update({
      where: { id: m.id },
      data: { status: "REJECTED", verifyVerdict: verdict as any },
    });
    return;
  }

  // metric milestones go to TRACKING (questTrackingJob re-polls, §6.4)
  if (m.metric) {
    await prisma.dealMilestone.update({
      where: { id: m.id },
      data: { status: "TRACKING", verifyVerdict: verdict as any, evidence: { ...(m.evidence as any) } },
    });
    return;
  }

  if (verdict.confidence >= Number(process.env.AI_AUTOAPPROVE_CONFIDENCE || "0.8")) {
    // real checker passed → D1 challenge window, NEVER an instant release
    await prisma.dealMilestone.update({
      where: { id: m.id },
      data: {
        status: "APPROVED_PENDING_RELEASE",
        verifyVerdict: verdict as any,
        releaseEligibleAt: new Date(Date.now() + HOLD_HOURS * 3600_000),
        approvedAt: new Date(),
      },
    });
  } else {
    await prisma.dealMilestone.update({
      where: { id: m.id },
      data: { status: "NEEDS_REVIEW", verifyVerdict: verdict as any },
    });
  }
  logger.info(`[Verify] milestone ${m.id} → ${verdict.pass ? "pass" : "fail"} conf=${verdict.confidence}`);
}

/** Quest submission: on-submit verify (full §6.1 checkers land next). */
export async function verifyQuestSubmission(submissionId: string): Promise<void> {
  const sub = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { task: true, campaign: true, creator: true },
  });
  if (!sub || sub.status !== "VERIFYING") return;
  const verdict = structuralCheck(sub.postUrl ?? "", sub.platform);

  await prisma.submission.update({
    where: { id: sub.id },
    data: {
      verdict: verdict as any,
      status: verdict.pass ? "TRACKING" : "FAILED",
      lastCheckedAt: new Date(),
    },
  });

  // a participant is QUALIFIED only when ALL required tasks have a passing submission
  if (verdict.pass) {
    const required = await prisma.campaignTask.count({ where: { campaignId: sub.campaignId, required: true } });
    const passed = await prisma.submission.count({
      where: { campaignId: sub.campaignId, creatorId: sub.creatorId, status: { in: ["TRACKING", "PASSED"] }, task: { required: true } },
    });
    if (passed >= required) {
      await prisma.questParticipation.updateMany({
        where: { campaignId: sub.campaignId, creatorId: sub.creatorId, status: "JOINED" },
        data: { status: "QUALIFIED" },
      });
    }
  }
  logger.info(`[Verify] submission ${sub.id} → ${verdict.pass ? "tracking" : "failed"}`);
}
