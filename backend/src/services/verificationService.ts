// verificationService — EPIC F (§6.1): predicate router + platform checkers.
//
// SECURITY POSTURE: money only moves on a verdict whose confidence ≥
// AI_AUTOAPPROVE_CONFIDENCE from REAL checks — and even then only after the D1
// hold. Anything un-fetchable / unimplemented routes to NEEDS_REVIEW (admin),
// NEVER an auto-pass. Predicate misses are hard FAILs.
//
// Checkers (public-data lane, per §6.1 + cost decisions):
//   YOUTUBE  — Data API videos.list (YOUTUBE_API_KEY): title/description/stats
//   X        — twitterapi.io GET /twitter/tweets (TWITTER_API_IO_KEY): text/author/metrics
//   X FOLLOW — twitterapi.io followings page-1 of the CREATOR (cheap, newest-first)
//   TIKTOK   — Apify clockworks~tiktok-scraper (APIFY_API_TOKEN): desc/stats
//   AI       — OpenRouter content-vs-guidelines verdict (post-authenticity rule:
//              content predicates are checked BEFORE any AI/metric judgement)
//
// VERIFICATION_MODE: content_only (test phase — any public link that satisfies
// the content predicates) | author_bound (post must come from the creator's
// OAuth-bound / known handle; unknown handle → NEEDS_REVIEW).

import axios from "axios";
import prisma from "../config/database";
import logger from "../config/logger";

const HOLD_HOURS = Number(process.env.MILESTONE_RELEASE_HOLD_HOURS || "48");
const AUTO_CONF = Number(process.env.AI_AUTOAPPROVE_CONFIDENCE || "0.8");
const MODE = (process.env.VERIFICATION_MODE || "content_only") as "content_only" | "author_bound";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export type Predicate = { label: string; pass: boolean; detail: string };
export type Verdict = {
  pass: boolean;
  confidence: number;
  source: string;
  reason: string;
  predicates: Predicate[];
};

export type FetchedContent = {
  text: string;
  authorHandle: string | null;
  metrics: Record<string, number>;
  raw?: unknown;
};

// ── URL / platform structure ─────────────────────────────────────────────────

const PLATFORM_HOSTS: Record<string, RegExp> = {
  X: /(^|\.)x\.com$|(^|\.)twitter\.com$/i,
  YOUTUBE: /(^|\.)youtube\.com$|(^|\.)youtu\.be$/i,
  TIKTOK: /(^|\.)tiktok\.com$/i,
  INSTAGRAM: /(^|\.)instagram\.com$/i,
  TELEGRAM: /(^|\.)t\.me$|(^|\.)telegram\.me$/i,
};

function structuralCheck(url: string, platform: string): { ok: boolean; predicates: Predicate[] } {
  const predicates: Predicate[] = [];
  let host = "";
  let parses = false;
  try { host = new URL(url).hostname; parses = true; } catch { /* not a URL */ }
  predicates.push({ label: "Evidence is a valid URL", pass: parses, detail: parses ? host : "unparseable" });
  const hostOk = parses && (PLATFORM_HOSTS[platform]?.test(host) ?? false);
  predicates.push({ label: `URL is on ${platform}`, pass: hostOk, detail: host || "—" });
  return { ok: parses && hostOk, predicates };
}

export function extractYouTubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (/youtu\.be$/i.test(u.hostname)) return u.pathname.slice(1).split("/")[0] || null;
    if (u.pathname.startsWith("/watch")) return u.searchParams.get("v");
    const m = u.pathname.match(/\/(shorts|embed|live)\/([A-Za-z0-9_-]{6,})/);
    return m ? m[2] : null;
  } catch { return null; }
}

export function extractTweetId(url: string): string | null {
  const m = url.match(/status(?:es)?\/(\d+)/);
  return m ? m[1] : null;
}

// ── platform fetchers (public data) ──────────────────────────────────────────

export async function fetchYouTubeContent(url: string): Promise<FetchedContent | null> {
  const key = process.env.YOUTUBE_API_KEY;
  const id = extractYouTubeId(url);
  if (!key || !id) return null;
  const res = await axios.get("https://www.googleapis.com/youtube/v3/videos", {
    params: { part: "snippet,statistics", id, key },
    timeout: 10_000,
  });
  const item = res.data?.items?.[0];
  if (!item) return null;
  return {
    text: `${item.snippet?.title ?? ""}\n${item.snippet?.description ?? ""}`,
    authorHandle: item.snippet?.channelTitle ?? item.snippet?.channelId ?? null,
    metrics: {
      views: Number(item.statistics?.viewCount ?? 0),
      likes: Number(item.statistics?.likeCount ?? 0),
      comments: Number(item.statistics?.commentCount ?? 0),
    },
    raw: { channelId: item.snippet?.channelId },
  };
}

export async function fetchXContent(url: string): Promise<FetchedContent | null> {
  const key = process.env.TWITTER_API_IO_KEY;
  const id = extractTweetId(url);
  if (!key || !id) return null;
  const res = await axios.get("https://api.twitterapi.io/twitter/tweets", {
    params: { tweet_ids: id },
    headers: { "X-API-Key": key },
    timeout: 12_000,
  });
  const t = res.data?.tweets?.[0] ?? res.data?.data?.[0];
  if (!t) return null;
  return {
    text: t.text ?? "",
    authorHandle: t.author?.userName ?? t.author?.username ?? null,
    metrics: {
      views: Number(t.viewCount ?? 0),
      likes: Number(t.likeCount ?? 0),
      retweets: Number(t.retweetCount ?? 0),
      replies: Number(t.replyCount ?? 0),
    },
  };
}

export async function fetchTikTokContent(url: string): Promise<FetchedContent | null> {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) return null;
  // run-sync against the same actor the platform already uses (tiktokApiService)
  const res = await axios.post(
    `https://api.apify.com/v2/acts/clockworks~tiktok-scraper/run-sync-get-dataset-items?token=${token}&timeout=90`,
    { postURLs: [url], resultsPerPage: 1, shouldDownloadVideos: false, shouldDownloadCovers: false },
    { timeout: 120_000 }
  );
  const item = Array.isArray(res.data) ? res.data[0] : null;
  // the actor returns {error, errorCode, url} items for unscrapeable posts
  if (!item || item.error || item.errorCode) return null;
  return {
    text: item.text ?? item.desc ?? "",
    authorHandle: item.authorMeta?.name ?? item["authorMeta.name"] ?? null,
    metrics: {
      views: Number(item.playCount ?? 0),
      likes: Number(item.diggCount ?? 0),
      shares: Number(item.shareCount ?? 0),
      comments: Number(item.commentCount ?? 0),
    },
  };
}

/** X follow-check (L14 cost decision): page-1 of the CREATOR's followings is
 *  newest-first — a campaign follow shows up there. ~1 call, then cacheable. */
export async function checkXFollows(creatorHandle: string, targetHandle: string): Promise<boolean | null> {
  const key = process.env.TWITTER_API_IO_KEY;
  if (!key) return null;
  try {
    const res = await axios.get("https://api.twitterapi.io/twitter/user/followings", {
      params: { userName: creatorHandle.replace(/^@/, ""), pageSize: 200 },
      headers: { "X-API-Key": key },
      timeout: 15_000,
    });
    const list: any[] = res.data?.followings ?? res.data?.users ?? [];
    const target = targetHandle.replace(/^@/, "").toLowerCase();
    return list.some((u) => (u.userName ?? u.username ?? "").toLowerCase() === target);
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "[Verify] follow-check failed");
    return null;
  }
}

export async function fetchContent(platform: string, url: string): Promise<FetchedContent | null> {
  try {
    if (platform === "YOUTUBE") return await fetchYouTubeContent(url);
    if (platform === "X") return await fetchXContent(url);
    if (platform === "TIKTOK") return await fetchTikTokContent(url);
    return null; // INSTAGRAM / TELEGRAM checkers: phase 2 lane
  } catch (err) {
    logger.warn({ err: (err as Error).message, platform, url }, "[Verify] content fetch failed");
    return null;
  }
}

// ── content predicates (post-authenticity rule: ALWAYS checked, §19.1) ───────

export function checkContentPredicates(
  text: string,
  params: Record<string, unknown>
): Predicate[] {
  const lower = (text || "").toLowerCase();
  const preds: Predicate[] = [];
  const want = (label: string, needle?: unknown) => {
    if (typeof needle !== "string" || !needle.trim()) return;
    const n = needle.trim().toLowerCase();
    preds.push({ label: `${label} "${needle}"`, pass: lower.includes(n), detail: "content scan" });
  };
  want("Contains hashtag", params.hashtag);
  want("Contains cashtag", params.cashtag);
  want("Mentions", params.mention);
  want("References account", params.account);
  want("Contains link/keyword", params.link ?? params.keyword);
  return preds;
}

// ── AI verdict (OpenRouter, same call pattern as openrouterService) ──────────

export async function aiContentVerdict(
  text: string,
  guidelines: string,
  briefContext: string
): Promise<{ pass: boolean; confidence: number; reason: string } | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey || !guidelines.trim()) return null;
  try {
    const res = await axios.post(
      OPENROUTER_URL,
      {
        model: process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash",
        messages: [
          {
            role: "system",
            content:
              "You verify creator-marketplace deliverables against brand guidelines. " +
              "Judge ONLY whether the post content complies. Be strict but fair; spam, " +
              "off-topic or guideline-violating content fails. Respond ONLY with minified JSON: " +
              '{"pass": boolean, "confidence": number, "reason": string} where confidence is 0..1 ' +
              "(your certainty in the verdict) and reason is one specific sentence.",
          },
          {
            role: "user",
            content: `Brand guidelines:\n${guidelines}\n\nCampaign brief:\n${briefContext}\n\nSubmitted post content:\n${text.slice(0, 4000)}`,
          },
        ],
        max_tokens: 300,
        temperature: 0.2,
        response_format: { type: "json_object" },
        reasoning: { enabled: false },
      },
      {
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "Klout Marketplace Verify" },
        timeout: 15_000,
      }
    );
    const content = res.data?.choices?.[0]?.message?.content;
    const parsed = JSON.parse(typeof content === "string" ? content : "{}");
    if (typeof parsed.pass !== "boolean" || typeof parsed.confidence !== "number") return null;
    return { pass: parsed.pass, confidence: Math.max(0, Math.min(1, parsed.confidence)), reason: String(parsed.reason ?? "") };
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "[Verify] AI verdict failed");
    return null;
  }
}

// ── core: build a verdict for one piece of evidence ──────────────────────────

export async function buildVerdict(opts: {
  url: string;
  platform: string;
  params: Record<string, unknown>;
  aiGuidelines?: string | null;
  briefContext?: string;
  boundHandle?: string | null; // creator's OAuth/known handle on that platform
}): Promise<Verdict> {
  const { url, platform, params } = opts;
  const structural = structuralCheck(url, platform);
  if (!structural.ok) {
    return { pass: false, confidence: 0.95, source: "structural", reason: "Evidence URL is invalid or on the wrong platform.", predicates: structural.predicates };
  }

  const content = await fetchContent(platform, url);
  if (!content) {
    // cannot read the post → NEVER pass automatically
    return {
      pass: false, confidence: 0.4, source: "fetch",
      reason: `Could not fetch the ${platform} post for automatic verification — routed to admin review.`,
      predicates: [...structural.predicates, { label: "Post fetched", pass: false, detail: "fetch failed / unsupported" }],
    };
  }

  const predicates: Predicate[] = [...structural.predicates, { label: "Post fetched", pass: true, detail: platform }];

  // author binding (author_bound mode; in content_only this is informational)
  if (MODE === "author_bound") {
    const bound = (opts.boundHandle ?? "").replace(/^@/, "").toLowerCase();
    const author = (content.authorHandle ?? "").replace(/^@/, "").toLowerCase();
    const match = !!bound && !!author && (author === bound || author.includes(bound) || bound.includes(author));
    predicates.push({ label: "Posted by bound account", pass: match, detail: content.authorHandle ?? "unknown" });
    if (!bound) {
      return { pass: false, confidence: 0.4, source: "author-binding", reason: "No OAuth-bound handle on file for this platform — routed to admin review.", predicates };
    }
    if (!match) {
      return { pass: false, confidence: 0.9, source: "author-binding", reason: `Post author @${content.authorHandle} does not match the bound account @${opts.boundHandle}.`, predicates };
    }
  }

  // content predicates — the post-authenticity rule: these must ALL pass
  const contentPreds = checkContentPredicates(content.text, params);
  predicates.push(...contentPreds);
  if (contentPreds.some((p) => !p.pass)) {
    return { pass: false, confidence: 0.92, source: "content-predicates", reason: "Required content tag/mention is missing from the post.", predicates };
  }

  // AI guidelines check (when the campaign defines them)
  let confidence = 0.85; // real fetch + all predicates passed
  let source = `${platform} API`;
  let reason = "Post fetched; all required content predicates satisfied.";
  if (opts.aiGuidelines?.trim()) {
    const ai = await aiContentVerdict(content.text, opts.aiGuidelines, opts.briefContext ?? "");
    if (!ai) {
      predicates.push({ label: "On-brand vs AI guidelines", pass: false, detail: "AI unavailable" });
      return { pass: false, confidence: 0.5, source: `${platform} API + AI`, reason: "Predicates passed but the AI guideline check is unavailable — routed to admin review.", predicates };
    }
    predicates.push({ label: "On-brand vs AI guidelines", pass: ai.pass, detail: `AI · conf ${ai.confidence.toFixed(2)}` });
    source = `${platform} API + AI`;
    reason = ai.reason || reason;
    confidence = ai.pass ? Math.min(confidence, ai.confidence) : ai.confidence;
    if (!ai.pass) return { pass: false, confidence, source, reason, predicates };
  }

  return { pass: true, confidence, source, reason, predicates };
}

// ── entry points used by routes + jobs ───────────────────────────────────────

function boundHandleFor(creator: { xHandle: string | null; tiktokHandle: string | null; youtubeChannelId: string | null }, platform: string): string | null {
  if (platform === "X") return creator.xHandle;
  if (platform === "TIKTOK") return creator.tiktokHandle;
  if (platform === "YOUTUBE") return creator.youtubeChannelId;
  return null;
}

/** Deal milestone: verify the submitted deliverable, then hold (D1) or escalate. */
export async function verifyDealMilestone(milestoneId: string): Promise<void> {
  const m = await prisma.dealMilestone.findUnique({
    where: { id: milestoneId },
    include: { deal: { include: { campaign: true, creator: true } } },
  });
  if (!m || m.status !== "VERIFYING") return;
  const url = (m.evidence as any)?.url as string | undefined;
  const campaign = m.deal.campaign;
  const platform = (campaign.platforms?.[0] as string) ?? "X";

  const verdict = await buildVerdict({
    url: url ?? "",
    platform,
    params: {},
    aiGuidelines: campaign.aiGuidelines,
    briefContext: `${campaign.title} — ${campaign.description}\nMilestone: ${m.title}`,
    boundHandle: boundHandleFor(m.deal.creator, platform),
  });

  let status: "REJECTED" | "NEEDS_REVIEW" | "APPROVED_PENDING_RELEASE" | "TRACKING";
  let extra: Record<string, unknown> = {};
  if (verdict.pass && verdict.confidence >= AUTO_CONF) {
    if (m.metric) {
      status = "TRACKING"; // metric milestones pay only once the threshold holds
    } else {
      status = "APPROVED_PENDING_RELEASE";
      extra = { releaseEligibleAt: new Date(Date.now() + HOLD_HOURS * 3600_000), approvedAt: new Date() };
    }
  } else if (!verdict.pass && verdict.confidence >= AUTO_CONF) {
    status = "REJECTED"; // confidently wrong (bad URL / wrong author / missing tag)
  } else {
    status = "NEEDS_REVIEW"; // uncertain → admin
  }

  await prisma.dealMilestone.update({
    where: { id: m.id },
    data: { status, verifyVerdict: verdict as any, ...extra },
  });
  logger.info(`[Verify] milestone ${m.id} → ${status} (pass=${verdict.pass} conf=${verdict.confidence.toFixed(2)} src=${verdict.source})`);
}

/** Quest submission: on-submit verify (§6.4); thresholds re-poll via questTrackingJob. */
export async function verifyQuestSubmission(submissionId: string): Promise<void> {
  const sub = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { task: true, campaign: true, creator: true },
  });
  if (!sub || sub.status !== "VERIFYING") return;

  const params = (sub.task.params as Record<string, unknown>) ?? {};
  const verdict = await buildVerdict({
    url: sub.postUrl ?? "",
    platform: sub.platform,
    params,
    aiGuidelines: sub.task.aiGuidelines ?? sub.campaign.aiGuidelines,
    briefContext: `${sub.campaign.title} — ${sub.campaign.description}`,
    boundHandle: boundHandleFor(sub.creator, sub.platform),
  });

  const hasThreshold = !!(params as any).minMetric;
  let status: "PASSED" | "TRACKING" | "FAILED" | "PENDING";
  if (verdict.pass && verdict.confidence >= AUTO_CONF) {
    status = hasThreshold ? "TRACKING" : "PASSED";
  } else if (!verdict.pass && verdict.confidence >= AUTO_CONF) {
    status = "FAILED";
  } else {
    status = "PENDING"; // uncertain → stays pending for admin/settlement re-check
  }

  const content = verdict.predicates.find((p) => p.label === "Post fetched")?.pass
    ? await fetchContent(sub.platform, sub.postUrl ?? "").catch(() => null)
    : null;

  await prisma.submission.update({
    where: { id: sub.id },
    data: {
      verdict: verdict as any,
      status,
      lastCheckedAt: new Date(),
      ...(content ? { metricsSnapshot: content.metrics as any, evidenceHandle: content.authorHandle } : {}),
    },
  });

  // QUALIFIED only when ALL required tasks have a passing submission
  if (status === "PASSED" || status === "TRACKING") {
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
  logger.info(`[Verify] submission ${sub.id} → ${status} (conf=${verdict.confidence.toFixed(2)} src=${verdict.source})`);
}
