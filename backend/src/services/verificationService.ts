// verificationService — 100% DETERMINISTIC verification (user directive
// 2026-06-11: AI is COMPLETELY out of every decision; admin exists ONLY for
// disputes; no NEEDS_REVIEW path, no confidence thresholds).
//
// A submission passes when ALL of these binary, API-verifiable facts hold:
//   1. evidence is a valid URL on the task's platform        (string check)
//   2. the post is fetchable via the platform API            (real API)
//   3. every required content predicate matches (tag/mention) (string check)
//   4. author_bound mode only: post author == bound handle    (string check)
//   5. metric tasks: threshold reached                        (number check)
// Anything false → FAILED with the exact failing predicate (creator fixes and
// resubmits). Transient fetch errors → stays VERIFYING and is retried
// (questTrackingJob); after MAX_FETCH_ATTEMPTS → FAILED ("could not fetch").
//
// Checkers: YOUTUBE Data API · X twitterapi.io (+follow via creator followings
// page-1) · TIKTOK Apify clockworks · TELEGRAM_JOIN via bot getChatMember.
// INSTAGRAM + TELEGRAM_POST are NOT offered in the wizard until their checkers
// exist (never an unverifiable task in the system).

import axios from "axios";
import { keccak256 } from "js-sha3";
import prisma from "../config/database";
import logger from "../config/logger";
import { metricFetchKey } from "./platformCapabilities";
import { apifyAuthHeaders } from "../config/apify";

const HOLD_HOURS = Number(process.env.MILESTONE_RELEASE_HOLD_HOURS || "48");
const MODE = (process.env.VERIFICATION_MODE || "content_only") as "content_only" | "author_bound";
const MAX_FETCH_ATTEMPTS = 5;
// Metric milestones (a threshold like "shares ≥ 50k") get a bigger fetch-retry budget: the
// data source (Apify for TikTok) is flaky/rate-limited, and a legit post must not be failed
// just because a scrape run missed. Non-metric tasks keep the tight budget.
const MAX_FETCH_ATTEMPTS_METRIC = Number(process.env.MAX_FETCH_ATTEMPTS_METRIC || "12");
// Short-TTL success cache (see fetchContentCached).
const CONTENT_TTL_MS = Number(process.env.VERIFY_CONTENT_TTL_MS || "300000"); // 5 min

export type Predicate = { label: string; pass: boolean; detail: string };
export type Verdict = {
  pass: boolean;
  retryable: boolean; // true = transient fetch problem, not a creator failure
  source: string;
  reason: string;
  predicates: Predicate[];
  // V2: NON-BINDING AI opinion on the media (display only — never affects `pass`)
  visionOpinion?: { checked: boolean; match: boolean | null; opinion: string | null; scope: string | null };
  // the post's fetched metrics (carried up so the caller can evaluate a threshold
  // immediately at submit — no second fetch, no 30-min wait for an already-met target)
  metrics?: Record<string, number>;
  metricReached?: { key: string; target: number; current: number; at: string };
};

export type FetchedContent = {
  text: string;
  authorHandle: string | null;
  metrics: Record<string, number>;
  // V1 deterministic media presence + a still image for the V2 vision opinion
  media?: { hasImage: boolean; hasVideo: boolean; imageUrl: string | null };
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

export function structuralCheck(url: string, platform: string): { ok: boolean; predicates: Predicate[] } {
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

// ── platform fetchers (public data, deterministic) ───────────────────────────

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
  const thumb = item.snippet?.thumbnails?.high?.url ?? item.snippet?.thumbnails?.default?.url ?? null;
  return {
    text: `${item.snippet?.title ?? ""}\n${item.snippet?.description ?? ""}`,
    authorHandle: item.snippet?.channelTitle ?? item.snippet?.channelId ?? null,
    metrics: {
      views: Number(item.statistics?.viewCount ?? 0),
      likes: Number(item.statistics?.likeCount ?? 0),
      comments: Number(item.statistics?.commentCount ?? 0),
    },
    media: { hasImage: false, hasVideo: true, imageUrl: thumb }, // a YouTube post IS a video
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
  // media presence (V1): extendedEntities.media[].type = photo | video | animated_gif
  const mediaArr: any[] = t.extendedEntities?.media ?? t.entities?.media ?? [];
  const hasVideo = mediaArr.some((mm) => mm?.type === "video" || mm?.type === "animated_gif");
  const hasImage = mediaArr.some((mm) => mm?.type === "photo");
  const imageUrl = mediaArr.find((mm) => mm?.media_url_https)?.media_url_https ?? null;
  return {
    text: t.text ?? "",
    authorHandle: t.author?.userName ?? t.author?.username ?? null,
    metrics: {
      views: Number(t.viewCount ?? 0),
      likes: Number(t.likeCount ?? 0),
      retweets: Number(t.retweetCount ?? 0),
      replies: Number(t.replyCount ?? 0),
    },
    media: { hasImage, hasVideo, imageUrl },
  };
}

export async function fetchTikTokContent(url: string): Promise<FetchedContent | null> {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) return null;
  const res = await axios.post(
    `https://api.apify.com/v2/acts/clockworks~tiktok-scraper/run-sync-get-dataset-items?timeout=90`,
    { postURLs: [url], resultsPerPage: 1, shouldDownloadVideos: false, shouldDownloadCovers: false },
    { timeout: 120_000, headers: apifyAuthHeaders(token) }
  );
  const item = Array.isArray(res.data) ? res.data[0] : null;
  // the actor returns {error, errorCode, url} items for unscrapeable posts
  if (!item || item.error || item.errorCode) return null;
  const cover = item.videoMeta?.coverUrl ?? item.covers?.[0] ?? item.coverUrl ?? null;
  return {
    text: item.text ?? item.desc ?? "",
    authorHandle: item.authorMeta?.name ?? item["authorMeta.name"] ?? null,
    metrics: {
      views: Number(item.playCount ?? 0),
      likes: Number(item.diggCount ?? 0),
      shares: Number(item.shareCount ?? 0),
      comments: Number(item.commentCount ?? 0),
    },
    media: { hasImage: false, hasVideo: true, imageUrl: cover }, // a TikTok post IS a video
  };
}

export async function fetchInstagramContent(url: string): Promise<FetchedContent | null> {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) return null;
  const res = await axios.post(
    `https://api.apify.com/v2/acts/apify~instagram-scraper/run-sync-get-dataset-items?timeout=90`,
    { directUrls: [url], resultsType: "posts", resultsLimit: 1, addParentData: false },
    { timeout: 120_000, headers: apifyAuthHeaders(token) }
  );
  const item = Array.isArray(res.data) ? res.data[0] : null;
  // unscrapeable posts (private/deleted) come back as error items or an empty dataset
  if (!item || item.error || item.errorCode || !item.ownerUsername) return null;
  // media type (probed 2026-07): "Image" | "Video" (productType "clips" = Reel) | "Sidecar"
  // (carousel — childPosts[] carry their own types). displayUrl = cover on ALL types.
  const children: any[] = Array.isArray(item.childPosts) ? item.childPosts : [];
  const hasVideo = item.type === "Video" || children.some((c) => c?.type === "Video");
  const hasImage = item.type === "Image" || item.type === "Sidecar" || children.some((c) => c?.type === "Image");
  // caption + STRUCTURED hashtag/mention arrays (more robust than a caption-only scan)
  const tags = (Array.isArray(item.hashtags) ? item.hashtags : []).map((h: string) => `#${h}`).join(" ");
  const mentions = (Array.isArray(item.mentions) ? item.mentions : []).map((m: string) => `@${m}`).join(" ");
  return {
    text: `${item.caption ?? ""}\n${tags}\n${mentions}`,
    authorHandle: item.ownerUsername ?? null,
    metrics: {
      // views exist ONLY on Video/Reel posts (Image/Sidecar have no view fields)
      views: Number(item.videoViewCount ?? item.videoPlayCount ?? 0),
      likes: Math.max(0, Number(item.likesCount ?? 0)), // hidden like counts come back as -1
      comments: Math.max(0, Number(item.commentsCount ?? 0)), // same defensive clamp (never negative)
    },
    media: { hasImage, hasVideo, imageUrl: item.displayUrl ?? null },
  };
}

/** X follow-check: page-1 of the CREATOR's followings is newest-first (L14). */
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
    if (platform === "INSTAGRAM") return await fetchInstagramContent(url);
    return null; // TELEGRAM_POST is not offered until a checker exists
  } catch (err) {
    logger.warn({ err: (err as Error).message, platform, url }, "[Verify] content fetch failed");
    return null;
  }
}

// A deal submits ONE post URL to EVERY milestone at once (submitDealUrl), so the verifier would
// otherwise scrape the SAME URL once per milestone → N flaky Apify runs, one of which fails by luck.
// Cache the IN-FLIGHT fetch PROMISE (not just the resolved value) for a short TTL so that N
// CONCURRENT verifies of the same URL all await ONE scrape (the N setImmediate verifies fire while
// the first Apify run is still going). Only successes stay cached — a fetch that resolves null (or
// rejects) is evicted so it retries fresh.
const contentCache = new Map<string, { at: number; p: Promise<FetchedContent | null> }>();
export async function fetchContentCached(platform: string, url: string): Promise<FetchedContent | null> {
  if (!url) return null;
  const key = `${platform}|${url}`;
  const hit = contentCache.get(key);
  if (hit && Date.now() - hit.at < CONTENT_TTL_MS) return hit.p; // in-flight OR resolved success → reuse
  const p = fetchContent(platform, url);
  contentCache.set(key, { at: Date.now(), p });
  // Evict on failure (only if this entry is still ours — never clobber a newer one) so it retries fresh.
  const evict = () => { const cur = contentCache.get(key); if (cur && cur.p === p) contentCache.delete(key); };
  p.then((c) => { if (!c) evict(); }, () => evict());
  if (contentCache.size > 500) { // light prune of expired entries
    const cutoff = Date.now() - CONTENT_TTL_MS;
    for (const [k, v] of contentCache) if (v.at < cutoff) contentCache.delete(k);
  }
  return p;
}

// ── content predicates (post-authenticity rule, §19.1) ───────────────────────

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

// ── core: deterministic verdict for one piece of evidence ────────────────────

export async function buildVerdict(opts: {
  url: string;
  platform: string;
  params: Record<string, unknown>;
  boundHandle?: string | null;
  requireMedia?: "image" | "video"; // V1: POST_IMAGE / POST_VIDEO tasks
  visionWant?: string | null;       // V2: brand's wished content (non-binding opinion)
}): Promise<Verdict> {
  const { url, platform, params } = opts;
  const structural = structuralCheck(url, platform);
  if (!structural.ok) {
    return { pass: false, retryable: false, source: "structural", reason: "Evidence URL is invalid or on the wrong platform.", predicates: structural.predicates };
  }

  const content = await fetchContentCached(platform, url);
  if (!content) {
    // transient or wrong link — retried; after MAX attempts the caller fails it
    return {
      pass: false, retryable: true, source: "fetch",
      reason: `Could not fetch the ${platform} post — will retry; check the link if this persists.`,
      predicates: [...structural.predicates, { label: "Post fetched", pass: false, detail: "fetch failed" }],
    };
  }

  const predicates: Predicate[] = [...structural.predicates, { label: "Post fetched", pass: true, detail: platform }];

  if (MODE === "author_bound") {
    const bound = (opts.boundHandle ?? "").replace(/^@/, "").toLowerCase();
    const author = (content.authorHandle ?? "").replace(/^@/, "").toLowerCase();
    const match = !!bound && !!author && (author === bound || author.includes(bound) || bound.includes(author));
    predicates.push({ label: "Posted by bound account", pass: match, detail: content.authorHandle ?? "unknown" });
    if (!match) {
      return { pass: false, retryable: false, source: "author-binding", reason: bound ? `Post author @${content.authorHandle} is not the connected account @${opts.boundHandle}.` : "No connected account for this platform — connect it in settings, then resubmit.", predicates };
    }
  }

  const contentPreds = checkContentPredicates(content.text, params);
  predicates.push(...contentPreds);
  if (contentPreds.some((p) => !p.pass)) {
    const missing = contentPreds.filter((p) => !p.pass).map((p) => p.label).join(", ");
    return { pass: false, retryable: false, source: "content-predicates", reason: `Required content missing from the post: ${missing}.`, predicates };
  }

  // V1 deterministic media-PRESENCE check (POST_IMAGE / POST_VIDEO tasks)
  const requireMedia = opts.requireMedia;
  if (requireMedia) {
    const m = content.media ?? { hasImage: false, hasVideo: false, imageUrl: null };
    const present = requireMedia === "image" ? m.hasImage : m.hasVideo;
    predicates.push({ label: requireMedia === "image" ? "Post contains an image" : "Post contains a video", pass: present, detail: present ? "present" : "not found" });
    if (!present) {
      return { pass: false, retryable: false, source: "media-presence", reason: `The post does not contain a ${requireMedia}.`, predicates };
    }
  }

  // V2 (NON-BINDING): a vision opinion on the brand's wished content. Never gates
  // `pass` — directive 1. Only runs on the success path (so it's the hold-window
  // hint). Scope = the post image, or a video's thumbnail/cover frame.
  let visionOpinion: Verdict["visionOpinion"];
  if (opts.visionWant && content.media?.imageUrl) {
    const { getVisionOpinion } = await import("./visionService");
    const v = await getVisionOpinion({ imageUrl: content.media.imageUrl, want: opts.visionWant, isVideoFrame: content.media.hasVideo });
    if (v.checked) visionOpinion = v;
  }

  return { pass: true, retryable: false, source: `${platform} API`, reason: "All required checks passed (deterministic).", predicates, metrics: content.metrics, ...(visionOpinion ? { visionOpinion } : {}) };
}

// ── CLICKS metric: tracked-link placement check ──────────────────────────────
// Did the creator actually publish OUR tracked link? Matched on the `/l/<shortId>`
// path (robust to host changes / t.co-style wrapping). POST = scan the post text;
// BIO = scan the profile bio + links (fetchProfile). The click COUNT itself comes
// from TrackedLink.clicks (the redirector) — this only proves placement.
export async function verifyTrackedLinkPlacement(opts: {
  platform: string;
  location: "POST" | "BIO";
  shortId: string;
  postUrl?: string | null;
  profileHandle?: string | null;
}): Promise<Verdict> {
  const needle = `/l/${opts.shortId}`.toLowerCase();

  if (opts.location === "POST") {
    const url = opts.postUrl ?? "";
    const structural = structuralCheck(url, opts.platform);
    if (!structural.ok) return { pass: false, retryable: false, source: "structural", reason: "Evidence URL is invalid or on the wrong platform.", predicates: structural.predicates };
    const content = await fetchContentCached(opts.platform, url);
    if (!content) return { pass: false, retryable: true, source: "fetch", reason: `Could not fetch the ${opts.platform} post — will retry.`, predicates: [{ label: "Post fetched", pass: false, detail: "fetch failed" }] };
    const hay = `${content.text} ${JSON.stringify(content.raw ?? "")}`.toLowerCase();
    const found = hay.includes(needle);
    const preds: Predicate[] = [{ label: "Post fetched", pass: true, detail: opts.platform }, { label: "Post contains your tracked link", pass: found, detail: found ? "found" : "not found" }];
    return found
      ? { pass: true, retryable: false, source: `${opts.platform} API`, reason: "Tracked link found in the post.", predicates: preds }
      : { pass: false, retryable: false, source: "content-predicates", reason: "Your tracked link is not in the post.", predicates: preds };
  }

  // BIO
  const { fetchProfile } = await import("./emailFinder/platforms");
  const prof = await fetchProfile(opts.platform, (opts.profileHandle ?? "").replace(/^@/, ""));
  if (!prof) return { pass: false, retryable: true, source: "fetch", reason: `Could not fetch the ${opts.platform} profile — will retry.`, predicates: [{ label: "Profile fetched", pass: false, detail: "fetch failed" }] };
  const hay = `${prof.bio} ${prof.links.join(" ")}`.toLowerCase();
  const found = hay.includes(needle);
  const preds: Predicate[] = [{ label: "Profile fetched", pass: true, detail: opts.platform }, { label: "Bio contains your tracked link", pass: found, detail: found ? "found" : "not found" }];
  return found
    ? { pass: true, retryable: false, source: `${opts.platform} profile`, reason: "Tracked link found in the bio.", predicates: preds }
    : { pass: false, retryable: false, source: "content-predicates", reason: "Your tracked link is not in your bio.", predicates: preds };
}

// ── entry points ─────────────────────────────────────────────────────────────

function boundHandleFor(creator: { xHandle: string | null; tiktokHandle: string | null; youtubeChannelId: string | null; instagramHandle?: string | null }, platform: string): string | null {
  if (platform === "X") return creator.xHandle;
  if (platform === "TIKTOK") return creator.tiktokHandle;
  if (platform === "YOUTUBE") return creator.youtubeChannelId;
  if (platform === "INSTAGRAM") return creator.instagramHandle ?? null;
  return null;
}

/** Deal milestone: deterministic verify → D1 hold (brand can dispute) or FAILED. */
export async function verifyDealMilestone(milestoneId: string): Promise<void> {
  const m = await prisma.dealMilestone.findUnique({
    where: { id: milestoneId },
    include: { deal: { include: { campaign: { include: { brand: true } }, creator: true } } },
  });
  if (!m || m.status !== "VERIFYING") return;
  const evidence = (m.evidence as any) ?? {};
  const url = evidence.url as string | undefined;
  const campaign = m.deal.campaign;
  const platform = (campaign.platforms?.[0] as string) ?? "X";

  // Deterministic predicates from the campaign's REQUIRED ELEMENTS (each its own
  // field — brand-escrow parity). media:"post" carries no media requirement.
  const req = (campaign.requiredElements as any) ?? {};
  const reqMedia = req.media === "video" ? "video" : req.media === "image" ? "image" : undefined;
  const metricObj = (m.metric as any) ?? null;

  let verdict;
  if (metricObj?.key === "CLICKS") {
    // CLICKS milestone: verify the creator actually placed OUR tracked link (post or
    // bio). The click COUNT is tracked afterwards by questTrackingJob from
    // TrackedLink.clicks (the redirector). Placement pass → TRACKING.
    const tl = await prisma.trackedLink.findFirst({
      where: { campaignId: campaign.id, creatorId: m.deal.creatorId, milestoneIndex: m.index },
    });
    if (!tl) {
      await prisma.dealMilestone.update({
        where: { id: m.id },
        data: { status: "REJECTED", verifyVerdict: { pass: false, retryable: false, source: "config", reason: "Tracked link was not minted for this milestone.", predicates: [] } as any },
      });
      return;
    }
    verdict = await verifyTrackedLinkPlacement({
      platform,
      location: tl.location as "POST" | "BIO",
      shortId: tl.shortId,
      postUrl: url,
      profileHandle: boundHandleFor(m.deal.creator, platform),
    });
  } else {
    verdict = await buildVerdict({
      url: url ?? "",
      platform,
      params: { hashtag: req.hashtag, cashtag: req.cashtag, mention: req.mention, link: req.link },
      boundHandle: boundHandleFor(m.deal.creator, platform),
      requireMedia: reqMedia,
      // brand's wished content (free text) → non-binding V2 opinion shown in the hold window
      visionWant: campaign.aiGuidelines ?? null,
    });
  }

  if (verdict.retryable) {
    const attempts = Number(evidence.attempts ?? 0) + 1;
    const maxAttempts = m.metric ? MAX_FETCH_ATTEMPTS_METRIC : MAX_FETCH_ATTEMPTS; // metric = bigger budget (flaky source)
    if (attempts < maxAttempts) {
      await prisma.dealMilestone.update({
        where: { id: m.id },
        data: { evidence: { ...evidence, attempts, lastTriedAt: new Date().toISOString() } as any, verifyVerdict: verdict as any },
      });
      return; // stays VERIFYING — questTrackingJob's VERIFYING re-poll re-runs this (§20.6)
    }
    await prisma.dealMilestone.update({
      where: { id: m.id },
      data: { status: "REJECTED", verifyVerdict: { ...verdict, retryable: false, reason: "Post could not be fetched after multiple attempts — check the link and resubmit." } as any },
    });
    return;
  }

  if (!verdict.pass) {
    await prisma.dealMilestone.update({ where: { id: m.id }, data: { status: "REJECTED", verifyVerdict: verdict as any } });
    return;
  }

  // Metric milestone: the post was JUST fetched (buildVerdict carries its metrics), so
  // evaluate the threshold RIGHT NOW instead of parking it for the periodic job. Already
  // met → straight to the on-chain hold below; not yet → TRACKING with the REAL current
  // value shown, and the job re-polls only for further growth. CLICKS has no fetched
  // metric here (counted by the redirector) → current 0 → TRACKING, as before.
  let metricSnap: any = null;
  if (m.metric) {
    const target = Number(metricObj?.target ?? 0);
    const fkey = metricFetchKey(platform, String(metricObj?.key ?? "")) || String(metricObj?.key ?? "views");
    const current = Number(verdict.metrics?.[fkey] ?? 0);
    metricSnap = { ...metricObj, current, pct: target ? Math.min(100, Math.round((current / target) * 100)) : 0, lastCheckedAt: new Date().toISOString() };
    if (current < target) {
      await prisma.dealMilestone.update({ where: { id: m.id }, data: { status: "TRACKING", metric: metricSnap, verifyVerdict: verdict as any } });
      return;
    }
    // threshold already reached at submit → record the checked values, fall through to anchor + hold
    verdict = { ...verdict, metricReached: { key: String(metricObj.key), target, current, at: metricSnap.lastCheckedAt } };
  }

  // x402 C′ (§21.3): anchor the verification result + its checked VALUES on-chain
  // BEFORE the hold starts. The release gate requires this verifyTx → "values
  // match → release, else withheld". Anchor failure ⇒ stay VERIFYING (retry).
  const { anchorVerificationOnChain } = await import("./escrowService");
  const verdictHash16 = keccak256(JSON.stringify(verdict)).slice(0, 16);
  let verifyTx: string;
  try {
    const anchored = await anchorVerificationOnChain({ milestoneId: m.id, pass: true, amountUsdc: m.amountUsdc, verdictHash16 });
    verifyTx = anchored.sig;
  } catch (err) {
    // Anchor failure = infra problem (RPC/signer), NOT a creator failure — it
    // does NOT count toward MAX_FETCH_ATTEMPTS and retries indefinitely
    // (fail-closed: no anchor ⇒ no hold ⇒ no release). §20.6.
    logger.error({ err, milestoneId: m.id }, "[Verify] on-chain anchor failed — staying VERIFYING");
    await prisma.dealMilestone.update({ where: { id: m.id }, data: { evidence: { ...evidence, lastTriedAt: new Date().toISOString() } as any } }).catch(() => null);
    return; // re-driven by questTrackingJob's VERIFYING re-poll
  }

  await prisma.dealMilestone.update({
    where: { id: m.id },
    data: {
      status: "APPROVED_PENDING_RELEASE",
      ...(metricSnap ? { metric: metricSnap } : {}),
      verifyVerdict: { ...verdict, verifyTx, verdictHash16 } as any,
      releaseEligibleAt: new Date(Date.now() + HOLD_HOURS * 3600_000),
      approvedAt: new Date(),
    },
  });

  // D1: tell the BRAND the challenge window started (their only action: dispute)
  const { notifyMilestoneHold } = await import("./notificationService");
  notifyMilestoneHold({
    brandWallet: campaign.brand.walletAddress, milestoneId: m.id,
    campaignId: campaign.id, campaignTitle: campaign.title, amountUsdc: m.amountUsdc,
    heading: `"${m.title}" was verified`,
    detailLine: "All deterministic checks passed.",
  });
  logger.info(`[Verify] milestone ${m.id} → hold (deterministic pass)`);
}

/** Quest submission: deterministic verify; on full qualification → ROLLING settle (instant claim). */
export async function verifyQuestSubmission(submissionId: string): Promise<void> {
  const sub = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { task: true, campaign: true, creator: true },
  });
  if (!sub || sub.status !== "VERIFYING") return;

  const params = (sub.task.params as Record<string, unknown>) ?? {};
  const requireMedia = sub.task.type === "POST_IMAGE" ? "image" : sub.task.type === "POST_VIDEO" ? "video" : undefined;

  let verdict: Verdict;
  if (sub.task.type === "FOLLOW") {
    // FOLLOW has no post to fetch — verify via the creator's followings (X only).
    const target = String(params.account ?? "").replace(/^@/, "");
    const me = (boundHandleFor(sub.creator, sub.platform) ?? "").replace(/^@/, "");
    const follows = me && target ? await checkXFollows(me, target) : null;
    verdict = follows === null
      ? { pass: false, retryable: true, source: "follow-check", reason: "Could not read followings yet — will retry.", predicates: [{ label: `Follows @${target}`, pass: false, detail: "unavailable" }] }
      : { pass: follows, retryable: false, source: "follow-check", reason: follows ? `@${me} follows @${target}.` : `@${me} does not follow @${target}.`, predicates: [{ label: `Follows @${target}`, pass: follows, detail: follows ? "following" : "not following" }] };
  } else if (sub.task.type === "LINK_CLICKS") {
    // CLICKS quest: verify the creator placed THEIR per-participant tracked link; the
    // count is tracked afterwards by questTrackingJob.trackSubmissions from TrackedLink.clicks.
    const tl = await prisma.trackedLink.findFirst({ where: { campaignId: sub.campaignId, creatorId: sub.creatorId, taskId: sub.taskId } });
    verdict = !tl
      ? { pass: false, retryable: false, source: "config", reason: "Tracked link was not minted for this task.", predicates: [] }
      : await verifyTrackedLinkPlacement({ platform: sub.platform, location: tl.location as "POST" | "BIO", shortId: tl.shortId, postUrl: sub.postUrl, profileHandle: boundHandleFor(sub.creator, sub.platform) });
  } else {
    verdict = await buildVerdict({
      url: sub.postUrl ?? "",
      platform: sub.platform,
      params,
      boundHandle: boundHandleFor(sub.creator, sub.platform),
      requireMedia,
      visionWant: (params.visionWant as string) ?? null,
    });
  }

  if (verdict.retryable) {
    const snap = (sub.metricsSnapshot as any) ?? {};
    const attempts = Number(snap._attempts ?? 0) + 1;
    const maxAttempts = (params as any).minMetric ? MAX_FETCH_ATTEMPTS_METRIC : MAX_FETCH_ATTEMPTS; // metric = bigger budget
    if (attempts < maxAttempts) {
      await prisma.submission.update({
        where: { id: sub.id },
        data: { metricsSnapshot: { ...snap, _attempts: attempts } as any, verdict: verdict as any, lastCheckedAt: new Date() },
      });
      return; // stays VERIFYING — questTrackingJob's VERIFYING re-poll re-runs this (§20.6)
    }
    await prisma.submission.update({
      where: { id: sub.id },
      data: { status: "FAILED", verdict: { ...verdict, retryable: false, reason: "Post could not be fetched after multiple attempts — check the link and resubmit." } as any, lastCheckedAt: new Date() },
    });
    return;
  }

  const hasThreshold = !!(params as any).minMetric;
  const status: "PASSED" | "TRACKING" | "FAILED" = !verdict.pass ? "FAILED" : hasThreshold ? "TRACKING" : "PASSED";

  const content = verdict.pass ? await fetchContentCached(sub.platform, sub.postUrl ?? "").catch(() => null) : null;
  await prisma.submission.update({
    where: { id: sub.id },
    data: {
      verdict: verdict as any,
      status,
      lastCheckedAt: new Date(),
      ...(content ? { metricsSnapshot: content.metrics as any, evidenceHandle: content.authorHandle } : {}),
    },
  });

  if (status === "PASSED") {
    await promoteIfQualified(sub.campaignId, sub.creatorId);
  }
  logger.info(`[Verify] submission ${sub.id} → ${status} (deterministic)`);
}

/** QUALIFIED when ALL required tasks pass → trigger the rolling on-chain settle. */
export async function promoteIfQualified(campaignId: string, creatorId: string): Promise<void> {
  const required = await prisma.campaignTask.count({ where: { campaignId, required: true } });
  // TRACKING counts as NOT passed — a metric threshold must actually be reached
  // before anyone qualifies (questTrackingJob flips TRACKING→PASSED and re-calls this)
  const passed = await prisma.submission.count({
    where: { campaignId, creatorId, status: "PASSED", task: { required: true } },
  });
  if (passed < required) return;
  const res = await prisma.questParticipation.updateMany({
    where: { campaignId, creatorId, status: "JOINED" },
    data: { status: "QUALIFIED" },
  });
  if (res.count > 0) {
    // instant-claim model: roll the winner set on-chain right away
    setImmediate(async () => {
      try {
        const { rollQuestWinners } = await import("../jobs/campaignMonitorJob");
        await rollQuestWinners(campaignId);
      } catch (err) {
        logger.error({ err, campaignId }, "[Verify] rolling settle failed (will retry on next tick)");
      }
    });
  }
}
