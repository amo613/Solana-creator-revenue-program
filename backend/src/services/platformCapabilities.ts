// platformCapabilities.ts — THE single source of truth for what the deterministic
// verification engine can actually check per platform (P9 fix, 2026-06-13).
//
// Both the campaign wizard (mirrored in frontend) and the backend validation read
// this. A platform may ONLY offer task types / milestone metrics that have a real
// checker — never "Post with cashtag" on YouTube, never a metric the fetcher
// doesn't return. Reference model: Brand-Escrow MilestoneMetric + content predicates.

export type MarketPlatform = "X" | "YOUTUBE" | "TIKTOK" | "INSTAGRAM" | "TELEGRAM";

// Deal milestone gate (Brand-Escrow MilestoneMetric parity).
// CLICKS is special: NOT platform-reported — counted by OUR branded redirector
// (routes/redirect.ts). It has no fetcher key; the tracking poll reads
// TrackedLink.clicks instead of fetchContent(). Telegram can't host a verifiable
// clickable link, so CLICKS is offered on X / YouTube / TikTok only.
export type MilestoneMetric = "POSTED" | "LIKES" | "VIEWS" | "COMMENTS" | "SHARES" | "CLICKS";

// Sentinel fetcher key for CLICKS — never hits a social API.
export const CLICK_METRIC_KEY = "__clicks__";
export function isClickMetric(metric: string): boolean {
  return metric === "CLICKS";
}
// Where a tracked link can be placed + verified, per platform. POST = link in the
// post/caption/description; BIO = link in the profile bio (the real one for TikTok,
// whose captions aren't clickable). Telegram: none.
// order = wizard display order; TikTok lists BIO first (its captions aren't clickable).
export const PLATFORM_CLICK_LOCATIONS: Record<MarketPlatform, ("POST" | "BIO")[]> = {
  X: ["POST", "BIO"],
  YOUTUBE: ["POST", "BIO"],
  TIKTOK: ["BIO", "POST"],
  INSTAGRAM: ["BIO", "POST"], // captions aren't clickable on IG either → BIO first (same as TikTok)
  TELEGRAM: [],
};

// Quest content-predicate task types (subset of MarketTaskType the engine verifies).
export type QuestTaskType =
  | "FOLLOW" | "RETWEET" | "QUOTE" | "REPLY"
  | "POST_HASHTAG" | "POST_CASHTAG" | "POST_MENTION" | "POST_LINK"
  | "POST_IMAGE" | "POST_VIDEO" | "TELEGRAM_JOIN" | "LINK_CLICKS";

// quest CLICKS task (per-participant tracked link → unique-click threshold)
export function isClickTask(type: string): boolean {
  return type === "LINK_CLICKS";
}

// Required content elements (Brand-Escrow Required parity — each its OWN field).
export type RequiredElements = {
  hashtag?: string;
  cashtag?: string;
  mention?: string;
  link?: string;
  media?: "video" | "image" | "post";
};

// ── DEAL: which milestone metrics are real per platform, mapped to the fetcher
//    metric key (verificationService FetchedContent.metrics[...]). "" = POSTED
//    (delivery-only, no threshold). A metric absent here is NOT offerable. ──────
// NOTE: key order here IS the wizard's dropdown display order (buildWizardCapabilities
// derives the option list from Object.keys). YouTube/TikTok list VIEWS before LIKES.
export const PLATFORM_METRICS: Record<MarketPlatform, Partial<Record<MilestoneMetric, string>>> = {
  X:        { POSTED: "", LIKES: "likes", VIEWS: "views", COMMENTS: "replies", SHARES: "retweets", CLICKS: CLICK_METRIC_KEY },
  YOUTUBE:  { POSTED: "", VIEWS: "views", LIKES: "likes", COMMENTS: "comments", CLICKS: CLICK_METRIC_KEY },
  TIKTOK:   { POSTED: "", VIEWS: "views", LIKES: "likes", COMMENTS: "comments", SHARES: "shares", CLICKS: CLICK_METRIC_KEY },
  // IG: VIEWS exists ONLY on Video/Reel posts (probed 2026-07: Image/Sidecar have no view fields) —
  // enforced by requiresVideoForViews below. NO SHARES: the scraper exposes no share/reshare field.
  INSTAGRAM: { POSTED: "", VIEWS: "views", LIKES: "likes", COMMENTS: "comments", CLICKS: CLICK_METRIC_KEY },
  TELEGRAM: { POSTED: "" },
};

// ── VIEWS↔video coupling: platforms where VIEWS exists only on VIDEO posts. A VIEWS
//    milestone there MUST pin required media to "video", else a brand could set a Views
//    threshold on an image post that can never move (escrow stuck until deadline-refund). ──
export const VIEWS_REQUIRES_VIDEO: MarketPlatform[] = ["INSTAGRAM"];
export function requiresVideoForViews(platform: string, metric: string): boolean {
  return metric === "VIEWS" && (VIEWS_REQUIRES_VIDEO as string[]).includes(platform);
}

// ── QUEST: which content-predicate task types are real per platform. ──────────
// RETWEET/QUOTE/REPLY are NOT offered — no on-chain-grade verifier exists for them
// (twitterapi.io can't reliably prove a specific user retweeted/replied). FOLLOW IS
// offered: verified via the creator's followings (checkXFollows). Only verifiable
// types are ever offered (user directive).
export const PLATFORM_TASKS: Record<MarketPlatform, QuestTaskType[]> = {
  X: ["FOLLOW", "POST_HASHTAG", "POST_CASHTAG", "POST_MENTION", "POST_LINK", "POST_IMAGE", "POST_VIDEO", "LINK_CLICKS"],
  YOUTUBE: ["POST_HASHTAG", "POST_MENTION", "POST_LINK", "POST_VIDEO", "LINK_CLICKS"],
  TIKTOK: ["POST_HASHTAG", "POST_MENTION", "POST_VIDEO", "LINK_CLICKS"],
  // IG has BOTH media task types (type: Image/Video/Sidecar — the only platform besides X).
  // No FOLLOW (followings not verifiable), no POST_LINK (captions aren't clickable, like TikTok).
  INSTAGRAM: ["POST_HASHTAG", "POST_MENTION", "POST_IMAGE", "POST_VIDEO", "LINK_CLICKS"],
  TELEGRAM: ["TELEGRAM_JOIN"],
};

// Which required-element fields a platform can verify (drives the wizard's Brief step).
// media is ONLY meaningful on X (a tweet can be text/image/video). YouTube & TikTok
// posts are inherently video → no media field (image/plain-post don't exist there).
export const PLATFORM_ELEMENTS: Record<MarketPlatform, (keyof RequiredElements)[]> = {
  X: ["hashtag", "cashtag", "mention", "link", "media"],
  YOUTUBE: ["hashtag", "mention", "link"],
  TIKTOK: ["hashtag", "mention"],
  INSTAGRAM: ["hashtag", "mention", "media"], // media: every IG post HAS media → no "plain post" option
  TELEGRAM: [],
};

// media options offerable per platform (X + INSTAGRAM; IG has no "plain post" — every post has media).
export const PLATFORM_MEDIA_OPTIONS: Record<string, { v: string; label: string }[]> = {
  X: [{ v: "", label: "Media type — any" }, { v: "video", label: "Must be a video" }, { v: "image", label: "Must contain an image" }, { v: "post", label: "Plain post" }],
  INSTAGRAM: [{ v: "", label: "Media type — any" }, { v: "video", label: "Must be a video / Reel" }, { v: "image", label: "Must contain an image" }],
};

export const ALL_PLATFORMS: MarketPlatform[] = ["X", "YOUTUBE", "TIKTOK", "INSTAGRAM", "TELEGRAM"];
export const DEAL_PLATFORMS: MarketPlatform[] = ["X", "YOUTUBE", "TIKTOK", "INSTAGRAM"]; // TELEGRAM has no postable deliverable

export function isPlatform(p: string): p is MarketPlatform {
  return (ALL_PLATFORMS as string[]).includes(p);
}

/** The fetcher metric key for a (platform, metric), or null if not offerable / POSTED. */
export function metricFetchKey(platform: string, metric: string): string | null {
  if (!isPlatform(platform)) return null;
  const m = PLATFORM_METRICS[platform][metric as MilestoneMetric];
  return m === undefined ? null : m; // "" (POSTED) is valid → returns ""
}

/** Validate one deal milestone metric is real on the platform. */
export function isMetricValid(platform: string, metric: string): boolean {
  if (!isPlatform(platform)) return false;
  return (metric as MilestoneMetric) in PLATFORM_METRICS[platform];
}

/** Validate one quest task type is real on its platform. */
export function isTaskValid(platform: string, type: string): boolean {
  if (!isPlatform(platform)) return false;
  return (PLATFORM_TASKS[platform] as string[]).includes(type);
}

/** Required media kind a task type implies (POST_IMAGE/POST_VIDEO) — else undefined. */
export function taskRequiredMedia(type: string): "image" | "video" | undefined {
  return type === "POST_IMAGE" ? "image" : type === "POST_VIDEO" ? "video" : undefined;
}

/**
 * Sanitise the campaign's required content elements against what the platform can
 * verify — each element its OWN named field (brand-escrow Required parity, P1).
 * Drops empty + unverifiable-on-this-platform fields. null when nothing remains.
 */
export function buildElementsCheck(platform: string, raw: any): RequiredElements | null {
  if (!raw || typeof raw !== "object" || !isPlatform(platform)) return null;
  const allowed = PLATFORM_ELEMENTS[platform];
  const out: RequiredElements = {};
  for (const k of ["hashtag", "cashtag", "mention", "link"] as const) {
    if (allowed.includes(k) && typeof raw[k] === "string" && raw[k].trim()) out[k] = raw[k].trim();
  }
  if (allowed.includes("media") && ["video", "image", "post"].includes(raw.media)) out.media = raw.media;
  return Object.keys(out).length ? out : null;
}

// ── Wizard presentation matrix (P9 §4 / Option B) ─────────────────────────────
// The campaign wizard FETCHES this from GET /api/marketplace/capabilities so the
// capability source of truth lives ONLY here — it is no longer mirrored in the
// frontend (kills the cross-stack drift risk). Labels are derived from the sets
// above + a thin label layer (no second copy of the matrix).
const METRIC_LABEL_BASE: Record<MilestoneMetric, string> = {
  POSTED: "Delivery (just post)", LIKES: "Likes", VIEWS: "Views",
  COMMENTS: "Comments", SHARES: "Shares", CLICKS: "Link clicks",
};
function metricLabel(platform: MarketPlatform, metric: MilestoneMetric): string {
  if (platform === "X" && metric === "COMMENTS") return "Replies"; // X terminology
  if (platform === "X" && metric === "SHARES") return "Reposts";
  return METRIC_LABEL_BASE[metric];
}
const CLICK_LOCATION_LABEL: Record<MarketPlatform, Partial<Record<"POST" | "BIO", string>>> = {
  X: { POST: "In the post", BIO: "In the bio" },
  YOUTUBE: { POST: "In the description", BIO: "In channel links" },
  TIKTOK: { BIO: "In the bio (recommended)", POST: "In the caption" },
  INSTAGRAM: { BIO: "In the bio (recommended)", POST: "In the caption" },
  TELEGRAM: {},
};

export type WizardCapabilities = {
  dealPlatforms: string[];
  metricOptions: Record<string, { v: MilestoneMetric; label: string }[]>;
  clickLocations: Record<string, { v: "POST" | "BIO"; label: string }[]>;
  taskOptions: Record<string, string[]>;
  elementFields: Record<string, string[]>;
  mediaOptions: Record<string, { v: string; label: string }[]>;
  // platforms where a VIEWS milestone forces required media = "video" (views only on video posts)
  viewsRequiresVideo: string[];
};

export function buildWizardCapabilities(): WizardCapabilities {
  const metricOptions: WizardCapabilities["metricOptions"] = {};
  const clickLocations: WizardCapabilities["clickLocations"] = {};
  const taskOptions: WizardCapabilities["taskOptions"] = {};
  const elementFields: WizardCapabilities["elementFields"] = {};
  for (const p of ALL_PLATFORMS) {
    const metrics = Object.keys(PLATFORM_METRICS[p]) as MilestoneMetric[];
    if (metrics.length) metricOptions[p] = metrics.map((m) => ({ v: m, label: metricLabel(p, m) }));
    const locs = PLATFORM_CLICK_LOCATIONS[p];
    if (locs.length) clickLocations[p] = locs.map((v) => ({ v, label: CLICK_LOCATION_LABEL[p][v] ?? v }));
    taskOptions[p] = PLATFORM_TASKS[p];
    elementFields[p] = PLATFORM_ELEMENTS[p] as string[];
  }
  return { dealPlatforms: DEAL_PLATFORMS, metricOptions, clickLocations, taskOptions, elementFields, mediaOptions: PLATFORM_MEDIA_OPTIONS, viewsRequiresVideo: VIEWS_REQUIRES_VIDEO };
}
