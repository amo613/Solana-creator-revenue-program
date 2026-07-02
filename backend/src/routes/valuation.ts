import { FastifyInstance } from "fastify";
import axios from "axios";
import { calculateValuation } from "../services/valuationService";
import { computeKloutScore, type ScorePlatform } from "../services/scoreService";
import { generateKloutVerdict, classifyCreatorCategory } from "../services/openrouterService";
import { getCategory } from "../services/categoryConfig";
import { fetchInstagramPublicProfile } from "../services/instagramApiService";
import redis from "../config/redis";
import prisma from "../config/database";
import logger from "../config/logger";
import { notify } from "../services/notificationService";

// Klout Score cache TTL (default 36h). The expensive parts (Apify, X/YT quota,
// AI verdict) are only paid once per handle per window.
const SCORE_CACHE_TTL = Number(process.env.SCORE_CACHE_TTL_SECONDS || 129_600);

// ── Helpers to resolve YouTube / X handles to metrics ──────────────────────

interface PublicMetrics {
  platform: "youtube" | "x" | "tiktok" | "instagram";
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  subscribers: number;
  avgViews: number;
  avgLikes: number;
  avgComments: number;
  engagementRate: number;
  videosPerMonth: number;
  // TikTok only: fraction of recent videos that are >= 60 seconds
  // (only these qualify for TikTok Creator Rewards Program payouts)
  longVideoPct?: number;
  // Optional credibility signals — used by the Klout Score when available.
  verified?: boolean;
  accountAgeDays?: number;
  listedCount?: number; // X only
  // Category classification (LLM) + Potential pillar inputs.
  bio?: string;
  recentTitles?: string[];
  recentViewsByRecency?: number[]; // newest → oldest
  lifetimeAvgViews?: number; // YouTube
}

/** Accepts @handle, /channel/UCxxx, /c/name, or full URL */
async function resolveYouTube(input: string): Promise<PublicMetrics | null> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return null;

  let channelId: string | null = null;
  let forHandle: string | null = null;

  const trimmed = input.trim().replace(/\/+$/, "");

  // /channel/UCxxx
  const channelMatch = trimmed.match(/\/channel\/(UC[\w-]+)/);
  if (channelMatch) channelId = channelMatch[1];

  // @handle or /@handle
  if (!channelId) {
    const handleMatch = trimmed.match(/@([\w.-]+)/);
    if (handleMatch) forHandle = handleMatch[1];
  }

  // /c/CustomName or /user/Name
  if (!channelId && !forHandle) {
    const customMatch = trimmed.match(/\/(?:c|user)\/([\w.-]+)/);
    if (customMatch) forHandle = customMatch[1];
  }

  // plain text — treat as handle
  if (!channelId && !forHandle) {
    forHandle = trimmed.replace(/^@/, "");
  }

  try {
    // Resolve channel ID
    if (!channelId && forHandle) {
      // Try forHandle lookup first
      const searchRes = await axios.get("https://www.googleapis.com/youtube/v3/channels", {
        params: { part: "id", forHandle, key: apiKey },
      });
      channelId = searchRes.data.items?.[0]?.id ?? null;

      // Fallback: search by username
      if (!channelId) {
        const userRes = await axios.get("https://www.googleapis.com/youtube/v3/channels", {
          params: { part: "id", forUsername: forHandle, key: apiKey },
        });
        channelId = userRes.data.items?.[0]?.id ?? null;
      }
    }

    if (!channelId) return null;

    // Fetch channel stats
    const channelRes = await axios.get("https://www.googleapis.com/youtube/v3/channels", {
      params: { part: "statistics,snippet", id: channelId, key: apiKey },
    });
    const channel = channelRes.data.items?.[0];
    if (!channel) return null;

    const stats = channel.statistics;
    const subscribers = parseInt(stats.subscriberCount, 10) || 0;
    const totalViews = parseInt(stats.viewCount, 10) || 0;
    const videoCount = parseInt(stats.videoCount, 10) || 1;

    // Fetch recent videos (last 30 days) for engagement + upload frequency
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const videosRes = await axios.get("https://www.googleapis.com/youtube/v3/search", {
      params: {
        part: "id",
        channelId,
        order: "date",
        maxResults: 50,
        type: "video",
        publishedAfter: thirtyDaysAgo,
        key: apiKey,
      },
    });

    const recentVideoItems = videosRes.data.items ?? [];
    const videosPerMonth = Math.max(recentVideoItems.length, 1);

    const videoIds = recentVideoItems
      .slice(0, 10) // stats for up to 10 most recent
      .map((v: any) => v.id.videoId)
      .filter(Boolean)
      .join(",");

    let avgViews = Math.floor(totalViews / videoCount);
    let avgLikes = 0;
    let avgComments = 0;
    let recentTitles: string[] = [];
    let recentViewsByRecency: number[] = []; // newest → oldest (search is ordered by date)

    if (videoIds) {
      const statsRes = await axios.get("https://www.googleapis.com/youtube/v3/videos", {
        params: { part: "statistics,snippet", id: videoIds, key: apiKey },
      });
      const videos = statsRes.data.items || [];
      if (videos.length > 0) {
        const totals = videos.reduce(
          (acc: any, v: any) => ({
            views: acc.views + parseInt(v.statistics.viewCount || "0", 10),
            likes: acc.likes + parseInt(v.statistics.likeCount || "0", 10),
            comments: acc.comments + parseInt(v.statistics.commentCount || "0", 10),
          }),
          { views: 0, likes: 0, comments: 0 }
        );
        avgViews = Math.floor(totals.views / videos.length);
        avgLikes = Math.floor(totals.likes / videos.length);
        avgComments = Math.floor(totals.comments / videos.length);
        recentViewsByRecency = videos.map((v: any) => parseInt(v.statistics.viewCount || "0", 10));
        recentTitles = videos.map((v: any) => v.snippet?.title).filter(Boolean);
      }
    }

    const lifetimeAvgViews = videoCount > 0 ? Math.floor(totalViews / videoCount) : 0;

    const engagementRate = avgViews > 0 ? (avgLikes + avgComments) / avgViews : 0;

    const publishedAt = channel.snippet.publishedAt;
    const accountAgeDays = publishedAt
      ? Math.max(0, Math.round((Date.now() - new Date(publishedAt).getTime()) / 86_400_000))
      : undefined;

    return {
      platform: "youtube",
      handle: channel.snippet.customUrl?.replace(/^@/, "") ?? channelId,
      displayName: channel.snippet.title,
      avatarUrl: channel.snippet.thumbnails?.high?.url ?? channel.snippet.thumbnails?.default?.url ?? null,
      subscribers,
      avgViews,
      avgLikes,
      avgComments,
      engagementRate,
      videosPerMonth,
      accountAgeDays,
      bio: channel.snippet.description ?? undefined,
      recentTitles,
      recentViewsByRecency,
      lifetimeAvgViews,
    };
  } catch (err: any) {
    logger.error({ err: err?.message }, "[Valuation] YouTube lookup failed");
    return null;
  }
}

async function resolveX(input: string): Promise<PublicMetrics | null> {
  const bearerToken = process.env.X_BEARER_TOKEN;
  if (!bearerToken) return null;

  const handle = input.trim().replace(/^@/, "").replace(/.*x\.com\//, "").replace(/.*twitter\.com\//, "").replace(/\/.*/, "").trim();
  if (!handle) return null;

  try {
    const userRes = await axios.get(`https://api.twitter.com/2/users/by/username/${handle}`, {
      headers: { Authorization: `Bearer ${bearerToken}` },
      params: { "user.fields": "public_metrics,profile_image_url,name,created_at,verified,verified_type,description" },
    });

    const user = userRes.data.data;
    if (!user) return null;

    const pub = user.public_metrics ?? {};
    const followers: number = pub.followers_count ?? 0;
    const listedCount: number = pub.listed_count ?? 0;
    const isVerified: boolean =
      user.verified === true || user.verified_type === "blue" || user.verified_type === "business";
    const accountAgeDays: number | undefined = user.created_at
      ? Math.max(0, Math.round((Date.now() - new Date(user.created_at).getTime()) / 86_400_000))
      : undefined;
    const bio: string | undefined = user.description || undefined;

    // Try to get recent tweets for engagement
    let avgLikes = 0;
    let avgComments = 0;
    let avgViews = 0;
    let recentTitles: string[] = [];
    let recentViewsByRecency: number[] = []; // newest → oldest (timeline is reverse-chron)

    try {
      const tweetsRes = await axios.get(`https://api.twitter.com/2/users/${user.id}/tweets`, {
        headers: { Authorization: `Bearer ${bearerToken}` },
        params: {
          max_results: 10,
          "tweet.fields": "public_metrics",
          exclude: "retweets,replies",
        },
      });

      const tweets: any[] = tweetsRes.data.data ?? [];
      if (tweets.length > 0) {
        const totals = tweets.reduce(
          (acc: any, t: any) => ({
            likes: acc.likes + (t.public_metrics?.like_count ?? 0),
            replies: acc.replies + (t.public_metrics?.reply_count ?? 0),
            impressions: acc.impressions + (t.public_metrics?.impression_count ?? 0),
          }),
          { likes: 0, replies: 0, impressions: 0 }
        );
        avgLikes = Math.round(totals.likes / tweets.length);
        avgComments = Math.round(totals.replies / tweets.length);
        avgViews = Math.round(totals.impressions / tweets.length);
        recentViewsByRecency = tweets.map((t: any) => t.public_metrics?.impression_count ?? 0);
        recentTitles = tweets.map((t: any) => t.text).filter(Boolean);
      }
    } catch (tweetErr: any) {
      logger.warn({ err: tweetErr?.message, status: tweetErr?.response?.status, data: tweetErr?.response?.data }, "[Valuation] X tweet fetch failed");
    }

    // Engagement = (likes + replies) / impressions (not followers — too diluted for large accounts)
    let engagementRate = avgViews > 0
      ? (avgLikes + avgComments) / avgViews
      : followers > 0
        ? (avgLikes + avgComments) / followers
        : 0;

    // Fallback: if no tweet data at all, estimate from follower tier
    if (engagementRate === 0 && followers > 0) {
      engagementRate = followers > 100_000_000 ? 0.008
        : followers > 10_000_000 ? 0.012
        : followers > 1_000_000 ? 0.02
        : followers > 100_000 ? 0.035
        : 0.05;
    }

    return {
      platform: "x",
      handle: user.username,
      displayName: user.name,
      avatarUrl: user.profile_image_url?.replace("_normal", "_400x400") ?? null,
      subscribers: followers,
      avgViews,
      avgLikes,
      avgComments,
      engagementRate,
      videosPerMonth: pub.tweet_count ? Math.min(Math.round(pub.tweet_count / Math.max((Date.now() - new Date(user.created_at ?? "2020-01-01").getTime()) / (30 * 24 * 60 * 60 * 1000), 1)), 300) : 30,
      verified: isVerified,
      listedCount,
      accountAgeDays,
      bio,
      recentTitles,
      recentViewsByRecency,
    };
  } catch (err: any) {
    logger.error({ err: err?.message }, "[Valuation] X lookup failed");
    return null;
  }
}

async function resolveTikTok(input: string): Promise<PublicMetrics | null> {
  const apifyToken = process.env.APIFY_API_TOKEN;
  if (!apifyToken) return null;

  const handle = input.trim()
    .replace(/^@/, "")
    .replace(/.*tiktok\.com\/@?/, "")
    .replace(/\/.*/, "")
    .trim();
  if (!handle) return null;

  try {
    // 20 posts for a richer sample of length distribution + posting frequency.
    // Media downloads are disabled — we only need metadata, and downloads are the
    // slowest, costliest part of the run (so 20 still finishes in a few seconds).
    const runRes = await axios.post(
      `https://api.apify.com/v2/acts/clockworks~tiktok-scraper/runs?token=${apifyToken}&waitForFinish=60`,
      {
        profiles: [`https://www.tiktok.com/@${handle}`],
        resultsType: "posts",
        maxPostsPerProfile: 20,
        shouldDownloadVideos: false,
        shouldDownloadCovers: false,
        shouldDownloadSubtitles: false,
        shouldDownloadSlideshowImages: false,
        shouldDownloadAvatars: false,
      }
    );

    const datasetId = runRes.data.data?.defaultDatasetId;
    if (!datasetId) return null;

    const itemsRes = await axios.get(
      `https://api.apify.com/v2/datasets/${datasetId}/items?token=${apifyToken}&limit=20`
    );
    const posts: any[] = itemsRes.data ?? [];
    if (posts.length === 0) return null;

    // authorMeta is the same on every post item — grab from first
    const m = posts[0].authorMeta;
    if (!m) return null;

    const followers: number = m.fans ?? 0;

    // Aggregate per-video stats + duration analysis
    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    let longVideoCount = 0;   // videos >= 60 seconds (qualify for Creator Rewards)
    let durationDataCount = 0; // how many posts actually had a duration field
    const createTimestamps: number[] = [];

    for (const p of posts) {
      totalViews    += p.playCount     ?? 0;
      totalLikes    += p.diggCount     ?? 0;
      totalComments += p.commentCount  ?? 0;

      // videoMeta.duration is in seconds in the Apify TikTok scraper output
      // Only count it if the field is actually present (not undefined/null)
      const rawDuration = p.videoMeta?.duration;
      if (rawDuration != null && typeof rawDuration === "number") {
        durationDataCount++;
        if (rawDuration >= 60) longVideoCount++;
      }

      // createTime is a Unix timestamp (seconds since epoch)
      if (p.createTime && typeof p.createTime === "number") {
        createTimestamps.push(p.createTime);
      }
    }

    // Potential signals + category text — order posts newest → oldest by createTime.
    const sortedByRecency = [...posts]
      .filter((p) => typeof p.createTime === "number")
      .sort((a, b) => b.createTime - a.createTime);
    const recentViewsByRecency: number[] = sortedByRecency.map((p) => p.playCount ?? 0);
    const recentTitles: string[] = sortedByRecency
      .map((p) => p.text)
      .filter((t: any) => typeof t === "string" && t.length > 0)
      .slice(0, 12);
    const bio: string | undefined = m.signature || undefined;

    const avgViews    = Math.round(totalViews    / posts.length);
    const avgLikes    = Math.round(totalLikes    / posts.length);
    const avgComments = Math.round(totalComments / posts.length);

    // Only set longVideoPct if we actually got duration data from Apify.
    // If duration was missing on all posts, leave it undefined so the
    // revenue estimation falls back to the 0.30 industry default.
    const longVideoPct: number | undefined =
      durationDataCount > 0 ? longVideoCount / durationDataCount : undefined;

    // Estimate actual posting frequency from timestamps (more accurate than hardcoding 15)
    let videosPerMonth = 15; // sensible fallback
    if (createTimestamps.length >= 3) {
      createTimestamps.sort((a, b) => a - b);
      const spanDays =
        (createTimestamps[createTimestamps.length - 1] - createTimestamps[0]) / 86_400;
      if (spanDays > 0) {
        const rawPerMonth = (createTimestamps.length / spanDays) * 30;
        // Clamp to a realistic range (1–90 posts/month)
        videosPerMonth = Math.round(Math.max(1, Math.min(rawPerMonth, 90)));
      }
    }

    // Engagement: impression-based (views denominator), same as X
    let engagementRate = avgViews > 0
      ? (avgLikes + avgComments) / avgViews
      : followers > 0
        ? (m.heart ?? 0) / Math.max(m.videoCount ?? 1, 1) / followers
        : 0;

    // Fallback tier if no view data
    if (engagementRate === 0 && followers > 0) {
      engagementRate = followers > 10_000_000 ? 0.03
        : followers > 1_000_000 ? 0.05
        : 0.08;
    }

    return {
      platform: "tiktok",
      handle: m.name ?? handle,
      displayName: m.nickName ?? handle,
      avatarUrl: m.avatar ?? null,
      subscribers: followers,
      avgViews,
      avgLikes,
      avgComments,
      engagementRate,
      videosPerMonth,
      longVideoPct,
      verified: typeof m.verified === "boolean" ? m.verified : undefined,
      bio,
      recentTitles,
      recentViewsByRecency,
    };
  } catch (err: any) {
    logger.error({ err: err?.message }, "[Valuation] TikTok lookup failed");
    return null;
  }
}

/** Instagram via the Apify scraper (handle-based, no OAuth). */
async function resolveInstagram(input: string): Promise<PublicMetrics | null> {
  const p = await fetchInstagramPublicProfile(input);
  if (!p) return null;
  return {
    platform: "instagram",
    handle: p.handle,
    displayName: p.displayName,
    avatarUrl: p.avatarUrl,
    subscribers: p.followers,
    avgViews: p.avgViews,
    avgLikes: p.avgLikes,
    avgComments: p.avgComments,
    engagementRate: p.engagementRate,
    videosPerMonth: p.videosPerMonth,
    verified: p.verified,
    bio: p.bio,
    recentTitles: p.recentTitles,
    recentViewsByRecency: p.recentViewsByRecency,
  };
}

// ── Revenue + valuation estimation (shared by /estimate and /score) ─────────

interface EstimateResult {
  estimatedMonthlyRevenueUsd: number; // RAW (un-inflated)
  estimatedBrandDeals: number;
  valuation: ReturnType<typeof calculateValuation>;
}

// Marginal per-1,000-follower sponsorship rate for IG/X, summed across bands
// (tax-bracket style → strictly increasing, no cliff). IG/X are sponsorship-only
// (no platform ad-share), so this IS their revenue engine.
function sponsorshipRatePerPost(followers: number): number {
  const bands: [number, number][] = [
    [100_000, 30],      // 0–100k    → $30 / 1k
    [1_000_000, 18],    // 100k–1M   → $18 / 1k
    [10_000_000, 10],   // 1M–10M    → $10 / 1k
    [Infinity, 5],      // 10M+      → $5 / 1k
  ];
  let rate = 0, prev = 0;
  for (const [cap, perK] of bands) {
    if (followers <= prev) break;
    rate += ((Math.min(followers, cap) - prev) / 1000) * perK;
    prev = cap;
  }
  return rate;
}

// Engagement premium: high-ER accounts command higher rates (up to +50%).
function engagementBoost(engagementRate: number): number {
  return 1 + Math.min(Math.max(engagementRate, 0) * 8, 0.5);
}

export function computeRevenueAndValuation(metrics: PublicMetrics): EstimateResult {
  let adRevenueMonthly = 0;
  let sponsorshipRevenueMonthly = 0;

  if (metrics.platform === "youtube") {
    const subs = metrics.subscribers;
    const cpm = subs > 100_000_000 ? 12 : subs > 10_000_000 ? 8 : subs > 1_000_000 ? 5 : subs > 100_000 ? 3 : 2;
    adRevenueMonthly = (metrics.videosPerMonth * metrics.avgViews * cpm) / 1000;
    const sponsoredVideosPerMonth = subs > 10_000_000 ? 3 : subs > 1_000_000 ? 2 : 1;
    const ratePerSponsorship = (subs / 10_000) * 20;
    sponsorshipRevenueMonthly = sponsoredVideosPerMonth * Math.min(ratePerSponsorship, 2_000_000);
  } else if (metrics.platform === "tiktok") {
    const followers = metrics.subscribers;
    const longPct = metrics.longVideoPct ?? 0.30;
    const engBonus = Math.min(metrics.engagementRate * 8, 0.50);
    const rpmLongVideo = 0.40 + engBonus;
    const qualifiedViewsMonthly = metrics.avgViews * metrics.videosPerMonth * longPct;
    adRevenueMonthly = (qualifiedViewsMonthly * rpmLongVideo) / 1000;
    const ratePerPost =
      followers > 10_000_000 ? followers * 0.003
      : followers > 1_000_000 ? followers * 0.005
      : followers > 100_000 ? followers * 0.007
      : followers * 0.010;
    const sponsoredPostsPerMonth = followers > 10_000_000 ? 4 : followers > 1_000_000 ? 3 : 2;
    sponsorshipRevenueMonthly = sponsoredPostsPerMonth * Math.min(ratePerPost, 400_000);
  } else {
    // IG / X — sponsorship-only. Marginal per-1k tiers (no cliff, no hard cap),
    // boosted by engagement. X sponsorship pays ~half of Instagram, so X gets 0.5×.
    const followers = metrics.subscribers;
    const sponsoredPostsPerMonth = followers > 10_000_000 ? 4 : followers > 1_000_000 ? 3 : 2;
    const platformRate = metrics.platform === "x" ? 0.5 : 1.0;
    const ratePerPost = sponsorshipRatePerPost(followers) * engagementBoost(metrics.engagementRate) * platformRate;
    sponsorshipRevenueMonthly = sponsoredPostsPerMonth * ratePerPost;
  }

  const estimatedMonthlyRevenueUsd = adRevenueMonthly + sponsorshipRevenueMonthly;

  const estimatedBrandDeals = metrics.subscribers > 50_000_000 ? 5
    : metrics.subscribers > 10_000_000 ? 3
    : metrics.subscribers > 1_000_000 ? 2
    : metrics.subscribers > 100_000 ? 1
    : 0;

  const valuation = calculateValuation(
    {
      monthlyRevenueUsd: estimatedMonthlyRevenueUsd,
      activeBrandDeals: estimatedBrandDeals,
      totalSubscribers: metrics.subscribers,
      avgMonthlyViews: metrics.avgViews * metrics.videosPerMonth,
      engagementRate: metrics.engagementRate,
      monthlySubscriberGrowthPct: 0.5,
      platformCount: 1.05,
      viralMomentScore: 80,
    },
    20,
    170
  );

  return { estimatedMonthlyRevenueUsd, estimatedBrandDeals, valuation };
}

// Landing multiplier for the DISPLAYED valuation ONLY. Intentionally inflates the
// shown dollar figure for psychological effect — NEVER used for the Klout Score.
const landingMultiplier = (v: number) =>
  v < 50_000 ? 3.5 : v < 500_000 ? 1.75 : v < 5_000_000 ? 1.2 : 1.0;

async function resolveMetrics(platform: string, input: string): Promise<PublicMetrics | null> {
  return platform === "youtube"
    ? resolveYouTube(input)
    : platform === "tiktok"
      ? resolveTikTok(input)
      : platform === "instagram"
        ? resolveInstagram(input)
        : resolveX(input);
}

/** Normalized cache-key fragment for a raw handle/URL input. */
function cacheHandle(input: string): string {
  return input.trim().toLowerCase()
    .replace(/^@/, "")
    .replace(/https?:\/\//, "")
    .replace(/[^\w.\-/]/g, "")
    .slice(0, 80);
}

// ── Combined creator Klout score (all connected platforms) + discovery merge ──
// Used by the connect / disconnect / onboarding-submit flows (creators.ts) and by a
// landing /score lookup of a registered handle. Aggregates the creator's connected
// platforms into ONE score (Option a: reach + revenue summed, engagement follower-
// weighted, benchmark from the largest-follower platform) and merges any public
// discovery profiles into the creator. Best-effort / fire-and-forget.

type MktPlatform = "YOUTUBE" | "X" | "TIKTOK" | "INSTAGRAM";
const normHandle = (h: string) => (h || "").trim().replace(/^@/, "").toLowerCase();

/** Claim every unclaimed DiscoveryCreator row for this (platform, handle) onto the
 *  creator and convert its pending brand-invites into INVITED applications — so a
 *  person who connects a handle stops showing as a separate "discoverable" card.
 *  Idempotent, case-insensitive, best-effort. */
export async function linkDiscoveryToCreator(creatorId: string, platform: MktPlatform, handle: string): Promise<void> {
  const h = normHandle(handle);
  if (!h) return;
  try {
    const creator = await prisma.creator.findUnique({ where: { id: creatorId }, select: { id: true, walletAddress: true, pendingAgencyInviteToken: true } });
    if (!creator) return;

    const rows = await prisma.discoveryCreator.findMany({
      where: { platform: platform as any, handle: { equals: h, mode: "insensitive" }, claimedByCreatorId: null },
    });
    for (const disc of rows) {
      await prisma.discoveryCreator.update({ where: { id: disc.id }, data: { claimedByCreatorId: creatorId } });
      const pending = await prisma.pendingInvite.findMany({ where: { discoveryId: disc.id, status: { in: ["PENDING", "EMAILED"] } } });
      for (const p of pending) {
        if (p.campaignId) {
          await prisma.application.create({
            data: { campaignId: p.campaignId, creatorId, initiatedBy: "BRAND", pitch: p.message, proposedRateUsdc: p.offerUsdc, status: "INVITED" },
          }).catch(() => null);
        }
        await prisma.pendingInvite.update({ where: { id: p.id }, data: { status: "CLAIMED" } }).catch(() => null);
      }
      // (Agency invites are EMAIL-only now — their conversion fires on email-verify via
      //  convertPendingAgencyInvitesForEmail, not here on handle-connect.)
    }

    // §F1.5: OAuth-surviving invite-link token (set at creators.ts /init) → PENDING AgencyCreator.
    if (creator.pendingAgencyInviteToken) {
      const link = await prisma.agencyInviteLink.findUnique({ where: { token: creator.pendingAgencyInviteToken } });
      const usable = link && !link.revoked && (!link.expiresAt || link.expiresAt > new Date()) && (link.maxUses == null || link.uses < link.maxUses);
      // TARGETED links (review fix): a leaked/reshared one-shot token must NOT bind a DIFFERENT
      // creator. Verify the claimer actually owns the link's targetPlatform/targetHandle (via a
      // claimed discovery row or a connected handle). OPEN links bind anyone (by design).
      let targetOk = true;
      if (usable && link && link.mode === "TARGETED") {
        const tp = link.targetPlatform;
        const th = normHandle(link.targetHandle || "");
        if (!tp || !th) {
          targetOk = false;
        } else {
          const claimedDisc = await prisma.discoveryCreator.findFirst({
            where: { platform: tp as any, handle: { equals: th, mode: "insensitive" }, claimedByCreatorId: creatorId },
            select: { id: true },
          });
          if (claimedDisc) {
            targetOk = true;
          } else {
            const full = await prisma.creator.findUnique({ where: { id: creatorId }, select: { xHandle: true, instagramHandle: true, tiktokHandle: true, youtubeChannelId: true, handle: true } });
            const fieldVal = tp === "X" ? full?.xHandle : tp === "INSTAGRAM" ? full?.instagramHandle : tp === "TIKTOK" ? full?.tiktokHandle : tp === "YOUTUBE" ? (full?.youtubeChannelId || full?.handle) : null;
            targetOk = !!fieldVal && normHandle(fieldVal) === th;
          }
        }
      }
      if (usable && link && targetOk) {
        // Reserve a use slot ATOMICALLY before forming the link (review fix): the conditional
        // updateMany (uses < maxUses) means concurrent conversions can't exceed maxUses. Roll
        // the slot back if the link couldn't actually form (block / L1 / duplicate).
        const reserved = await prisma.agencyInviteLink.updateMany({
          where: { id: link.id, revoked: false, ...(link.maxUses != null ? { uses: { lt: link.maxUses } } : {}) },
          data: { uses: { increment: 1 } },
        });
        if (reserved.count === 1) {
          const created = await linkAgencyPending(creator, link.agencyId, link.commissionBps, link.id);
          if (!created) {
            await prisma.agencyInviteLink.update({ where: { id: link.id }, data: { uses: { decrement: 1 } } }).catch(() => null);
          }
        }
      }
      // Clear the carrier either way (consumed or stale) so it can't re-fire.
      await prisma.creator.update({ where: { id: creatorId }, data: { pendingAgencyInviteToken: null } }).catch(() => null);
    }
  } catch (err) {
    logger.warn({ err, creatorId }, "[kloutScore] linkDiscoveryToCreator failed (best-effort)");
  }
}

/** §F1.5 helper: create a PENDING AgencyCreator for a just-claimed creator, respecting
 *  AgencyBlock + L1 (one active link) + no-duplicate-PENDING. Returns true if a link was
 *  created. Never throws. */
async function linkAgencyPending(
  creator: { id: string; walletAddress: string },
  agencyId: string,
  commissionBps: number,
  inviteLinkId: string | null
): Promise<boolean> {
  try {
    // Reject conversions for a SUSPENDED/INCOMPLETE agency (review fix): a pending invite or
    // invite-link token must not form a new link if the agency can no longer operate.
    const ag = await prisma.agency.findUnique({ where: { id: agencyId }, select: { status: true } });
    if (!ag || ag.status === "SUSPENDED" || ag.status === "INCOMPLETE") return false;
    const blocked = await prisma.agencyBlock.findUnique({ where: { agencyId_creatorWallet: { agencyId, creatorWallet: creator.walletAddress } } });
    if (blocked) return false;
    const active = await prisma.agencyCreator.findFirst({ where: { creatorId: creator.id, status: "ACTIVE" } });
    if (active) return false;
    const dup = await prisma.agencyCreator.findFirst({ where: { agencyId, creatorId: creator.id, status: { in: ["PENDING", "ACTIVE"] } } });
    if (dup) return false;
    const link = await prisma.agencyCreator.create({
      data: { agencyId, creatorId: creator.id, status: "PENDING", initiatedBy: "AGENCY", commissionBps, ...(inviteLinkId ? { inviteLinkId } : {}) },
    });
    const agency = await prisma.agency.findUnique({ where: { id: agencyId }, select: { name: true } });
    notify(creator.walletAddress, "AGENCY_INVITE", {
      dedupeKey: `agency-invite:${link.id}`,
      payload: {
        subject: `${agency?.name ?? "An agency"} wants to represent you`,
        badge: "AGENCY INVITE",
        heading: `${agency?.name ?? "An agency"} invited you to their roster`,
        body: `They offer to manage your deals for a ${(commissionBps / 100).toFixed(2)}% commission. Accept or decline in your dashboard.`,
        ctaText: "Review invite →",
        ctaUrl: `${(process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "")}/creator`,
      },
    }).catch(() => null);
    return true;
  } catch {
    return false;
  }
}

// resolveMetrics with a short Redis cache, so connecting platforms one-by-one during
// onboarding (each fires a recompute) doesn't re-scrape the same handle every time.
async function resolveMetricsCached(platform: ScorePlatform, input: string): Promise<PublicMetrics | null> {
  const key = `pm:${platform}:${normHandle(input).slice(0, 80)}`;
  try { const cached = await redis.get(key); if (cached) return JSON.parse(cached) as PublicMetrics; } catch { /* best-effort */ }
  const m = await resolveMetrics(platform, input).catch(() => null);
  if (m) { try { await redis.set(key, JSON.stringify(m), "EX", 3600); } catch { /* best-effort */ } }
  return m;
}

/** Recompute the creator's COMBINED Klout score from ALL connected platforms and write
 *  it onto the Creator row (+ merge their discovery profiles). Never throws. */
export async function recomputeCreatorKloutScore(creatorId: string): Promise<void> {
  try {
    const c = await prisma.creator.findUnique({
      where: { id: creatorId },
      select: { id: true, youtubeChannelId: true, xHandle: true, tiktokHandle: true, instagramHandle: true, declaredMonthlyRevenueCents: true },
    });
    if (!c) return;

    const conns: { platform: ScorePlatform; mkt: MktPlatform; input: string }[] = [];
    if (c.youtubeChannelId) conns.push({ platform: "youtube", mkt: "YOUTUBE", input: c.youtubeChannelId });
    if (c.xHandle) conns.push({ platform: "x", mkt: "X", input: c.xHandle });
    if (c.tiktokHandle) conns.push({ platform: "tiktok", mkt: "TIKTOK", input: c.tiktokHandle });
    if (c.instagramHandle) conns.push({ platform: "instagram", mkt: "INSTAGRAM", input: c.instagramHandle });

    // Merge: claim existing discovery profiles for every connected handle (no scrape needed).
    for (const conn of conns) await linkDiscoveryToCreator(creatorId, conn.mkt, conn.input);

    if (conns.length === 0) {
      // last platform disconnected → clear the score so a stale number isn't shown
      await prisma.creator.update({
        where: { id: creatorId },
        data: { kloutScore: null, kloutScoreTier: null, kloutScoreComputedAt: null },
      }).catch(() => {});
      return;
    }

    // Per-platform metrics: PREFER the creator's OWN stored data. For OAuth platforms
    // (YouTube/X) that stored row IS the authoritative data fetched at connect (and refreshed
    // by metricsJob) → NO public re-fetch, NO reconnect needed (the creator is already
    // connected; we just read what's in the DB). A public scrape is used ONLY as a fallback
    // when nothing is stored for that platform. (User decision: use what's already there.)
    type Part = { m: PublicMetrics; estRevenueMonthly: number };
    const parts: Part[] = [];
    for (const conn of conns) {
      const metricsPlatform = conn.platform === "x" ? "TWITTER" : conn.mkt; // CreatorMetrics enum (X → TWITTER)
      const stored = await prisma.creatorMetrics
        .findFirst({ where: { creatorId, platform: metricsPlatform as any }, orderBy: { snapshotAt: "desc" } })
        .catch(() => null);

      if (stored) {
        const m: PublicMetrics = {
          platform: conn.platform,
          handle: conn.input,
          displayName: "",
          avatarUrl: null,
          subscribers: Number(stored.subscribers || 0),
          avgViews: Number(stored.avgViews || 0),
          avgLikes: Number(stored.avgLikes || 0),
          avgComments: Number(stored.avgComments || 0),
          engagementRate: stored.engagementRate || 0,
          videosPerMonth: 0, // posting cadence isn't stored → consistency stays conservative
          verified: typeof stored.xVerified === "boolean" ? stored.xVerified : undefined,
          listedCount: stored.xListedCount != null ? Number(stored.xListedCount) : undefined,
        };
        // YouTube stores a real (OAuth) revenue figure (90-day aggregate → /3 = monthly,
        // same convention as getCreatorValuation). X/others store no revenue → 0.
        const estRevenueMonthly = conn.platform === "youtube" ? Number(stored.estimatedRevenueUsd || 0) / 3 : 0;
        parts.push({ m, estRevenueMonthly });
        continue;
      }

      // Fallback only — nothing stored for this platform → public scrape.
      // (YouTube's raw "UC…" channel id needs the /channel/ form to resolve.)
      const resolveInput = conn.platform === "youtube" ? `/channel/${conn.input}` : conn.input;
      const pub = await resolveMetricsCached(conn.platform, resolveInput);
      if (pub) parts.push({ m: pub, estRevenueMonthly: computeRevenueAndValuation(pub).estimatedMonthlyRevenueUsd });
    }
    if (parts.length === 0) return; // no data anywhere → leave the existing score untouched

    const resolved = parts.map((p) => p.m);
    // ── Aggregate (Option a) — main platform (most followers) supplies the benchmark
    // + the per-post "shape" fields; reach + revenue are summed; engagement is
    // follower-weighted; platformCount drives the multi-platform influence boost.
    const main = resolved.reduce((a, b) => (b.subscribers > a.subscribers ? b : a));
    const totalSubs = resolved.reduce((s, m) => s + (m.subscribers || 0), 0);
    const totalViews = resolved.reduce((s, m) => s + (m.avgViews || 0), 0);
    const wEng = totalSubs > 0
      ? resolved.reduce((s, m) => s + (m.engagementRate || 0) * (m.subscribers || 0), 0) / totalSubs
      : resolved.reduce((s, m) => s + (m.engagementRate || 0), 0) / resolved.length;
    const summedRevenue = parts.reduce((s, p) => s + p.estRevenueMonthly, 0);
    const declared = c.declaredMonthlyRevenueCents != null ? Number(c.declaredMonthlyRevenueCents) / 100 : null;
    const anyVerified = resolved.some((m) => m.verified === true);
    const anyKnownVerified = resolved.some((m) => typeof m.verified === "boolean");

    const score = computeKloutScore({
      platform: main.platform,
      subscribers: totalSubs,
      avgViews: totalViews,
      engagementRate: wEng,
      videosPerMonth: main.videosPerMonth,
      estMonthlyRevenueUsd: declared != null ? declared : summedRevenue, // honest revenue (declared wins)
      verified: anyVerified ? true : anyKnownVerified ? false : undefined,
      accountAgeDays: main.accountAgeDays,
      listedCount: main.listedCount,
      platformCount: resolved.length,
      recentViewsByRecency: main.recentViewsByRecency,
      lifetimeAvgViews: main.lifetimeAvgViews,
    });

    await prisma.creator.update({
      where: { id: creatorId },
      data: {
        kloutScore: Math.round(score.total),
        kloutScoreTier: score.tier.name,
        kloutScorePillars: score.pillars as any,
        kloutScoreComputedAt: new Date(),
      },
    });
    logger.info({ creatorId, platforms: resolved.map((m) => m.platform), total: score.total }, "[kloutScore] recomputed combined creator score");
  } catch (err) {
    logger.warn({ err, creatorId }, "[kloutScore] recompute failed (best-effort)");
  }
}

// ── Routes ──────────────────────────────────────────────────────────────────

export async function valuationRoutes(app: FastifyInstance) {
  /**
   * POST /api/valuation/estimate
   * Body: { platform: "youtube" | "x", input: string }
   * Returns estimated valuation + metrics + share card URL
   */
  app.post("/estimate", async (req, reply) => {
    const { platform, input } = req.body as { platform?: string; input?: string };

    if (!platform || !input) {
      return reply.status(400).send({ error: "platform and input are required" });
    }

    if (!["youtube", "x", "tiktok", "instagram"].includes(platform)) {
      return reply.status(400).send({ error: "platform must be youtube, x, tiktok, or instagram" });
    }

    const metrics = await resolveMetrics(platform, input);
    if (!metrics) {
      return reply.status(404).send({ error: "Could not find that account. Check the URL or handle and try again." });
    }

    const { estimatedMonthlyRevenueUsd, valuation } = computeRevenueAndValuation(metrics);

    return {
      metrics: {
        platform: metrics.platform,
        handle: metrics.handle,
        displayName: metrics.displayName,
        avatarUrl: metrics.avatarUrl,
        subscribers: metrics.subscribers,
        avgViews: metrics.avgViews,
        engagementRate: metrics.engagementRate,
      },
      valuation: {
        totalValuationUsd: valuation.totalValuationUsd * landingMultiplier(valuation.totalValuationUsd),
        pricePerShareUsd: valuation.pricePerShareUsd,
        confidenceScore: valuation.confidenceScore,
        estimatedMonthlyRevenueUsd: estimatedMonthlyRevenueUsd * landingMultiplier(estimatedMonthlyRevenueUsd),
        breakdown: valuation.breakdown,
      },
    };
  });

  /**
   * POST /api/valuation/score — the Klout Score.
   * Body: { platform, input }
   * Returns metrics + (inflated, display-only) valuation + the REAL 0–1000 score.
   * Cached for SCORE_CACHE_TTL. The AI verdict is fetched separately via /verdict
   * so the score can render instantly while the verdict streams in.
   */
  app.post("/score", async (req, reply) => {
    const { platform, input } = req.body as { platform?: string; input?: string };
    if (!platform || !input) return reply.status(400).send({ error: "platform and input are required" });
    if (!["youtube", "x", "tiktok", "instagram"].includes(platform)) {
      return reply.status(400).send({ error: "platform must be youtube, x, tiktok, or instagram" });
    }

    const key = `score:${platform}:${cacheHandle(input)}`;
    try {
      const cached = await redis.get(key);
      if (cached) return JSON.parse(cached);
    } catch { /* cache read is best-effort */ }

    const metrics = await resolveMetrics(platform, input);
    if (!metrics) {
      return reply.status(404).send({ error: "Could not find that account. Check the URL or handle and try again." });
    }

    const { estimatedMonthlyRevenueUsd, valuation } = computeRevenueAndValuation(metrics);

    // Classify the creator (LLM + keyword fallback) and apply niche economics to
    // the Earning input: a view-based multiplier + a fanbase baseline that captures
    // off-platform income (royalties, LIVE gifts, affiliate/contracts) we can't fetch.
    const categoryKey = await classifyCreatorCategory({
      displayName: metrics.displayName,
      handle: metrics.handle,
      platform,
      bio: metrics.bio,
      recentTitles: metrics.recentTitles,
    });
    const cat = getCategory(categoryKey);
    const adjustedMonthlyRevenueUsd =
      estimatedMonthlyRevenueUsd * cat.revenueMultiplier +
      metrics.subscribers * cat.fanbaseUsdPerFollower;

    const score = computeKloutScore({
      platform: platform as ScorePlatform,
      subscribers: metrics.subscribers,
      avgViews: metrics.avgViews,
      engagementRate: metrics.engagementRate,
      videosPerMonth: metrics.videosPerMonth,
      estMonthlyRevenueUsd: adjustedMonthlyRevenueUsd, // category-adjusted, still honest
      verified: metrics.verified,
      accountAgeDays: metrics.accountAgeDays,
      listedCount: metrics.listedCount,
      platformCount: 1,
      recentViewsByRecency: metrics.recentViewsByRecency,
      lifetimeAvgViews: metrics.lifetimeAvgViews,
    });

    const payload = {
      metrics: {
        platform: metrics.platform,
        handle: metrics.handle,
        displayName: metrics.displayName,
        avatarUrl: metrics.avatarUrl,
        subscribers: metrics.subscribers,
        avgViews: metrics.avgViews,
        engagementRate: metrics.engagementRate,
        verified: metrics.verified ?? false,
      },
      category: { key: cat.key, label: cat.label, color: cat.color },
      valuation: {
        // Display only — intentionally inflated, same as /estimate.
        totalValuationUsd: valuation.totalValuationUsd * landingMultiplier(valuation.totalValuationUsd),
        pricePerShareUsd: valuation.pricePerShareUsd,
        // Category-adjusted (finance ≠ comedy) + inflated for display — the same
        // number the score uses, so the shown $ reflects the niche.
        estimatedMonthlyRevenueUsd: adjustedMonthlyRevenueUsd * landingMultiplier(adjustedMonthlyRevenueUsd),
      },
      score,
      generatedAt: new Date().toISOString(),
    };

    try {
      await redis.set(key, JSON.stringify(payload), "EX", SCORE_CACHE_TTL);
    } catch { /* cache write is best-effort */ }

    // Marketplace discovery directory (MARKETPLACE-ESCROW.md §19.1): persist every
    // score-looked-up creator as "discoverable" (public data) — best effort.
    try {
      const mktPlatform = platform === "youtube" ? "YOUTUBE" : platform === "x" ? "X" : platform === "instagram" ? "INSTAGRAM" : "TIKTOK";
      const s: any = score as any;
      await prisma.discoveryCreator.upsert({
        where: { platform_handle: { platform: mktPlatform as any, handle: metrics.handle } },
        create: {
          platform: mktPlatform as any,
          handle: metrics.handle,
          displayName: metrics.displayName,
          avatarUrl: metrics.avatarUrl ?? null,
          followers: BigInt(Math.round(metrics.subscribers || 0)),
          category: cat.label,
          score: typeof s?.total === "number" ? Math.round(s.total) : null,
          scoreTier: s?.tier?.name ?? null,
          scoreData: s ?? undefined,
          // Persist the LANDING-displayed value (incl. landingMultiplier) so brand-deals
          // discovery shows the SAME figure as the landing valuation tool (not the raw one).
          valuationUsd: BigInt(Math.round(valuation.totalValuationUsd * landingMultiplier(valuation.totalValuationUsd) || 0)),
        },
        update: {
          displayName: metrics.displayName,
          avatarUrl: metrics.avatarUrl ?? null,
          followers: BigInt(Math.round(metrics.subscribers || 0)),
          category: cat.label,
          score: typeof s?.total === "number" ? Math.round(s.total) : null,
          scoreTier: s?.tier?.name ?? null,
          scoreData: s ?? undefined,
          // Persist the LANDING-displayed value (incl. landingMultiplier) so brand-deals
          // discovery shows the SAME figure as the landing valuation tool (not the raw one).
          valuationUsd: BigInt(Math.round(valuation.totalValuationUsd * landingMultiplier(valuation.totalValuationUsd) || 0)),
          lookupCount: { increment: 1 },
          lastLookupAt: new Date(),
        },
      });
    } catch (err) {
      req.log.warn({ err }, "discovery upsert failed (best effort)");
    }

    // P4: if this handle belongs to a REGISTERED creator, persist the score onto
    // the Creator row too — the marketplace hire profile reads Creator.kloutScore*
    // (not DiscoveryCreator), so without this the score shows 0 / pillars empty.
    try {
      const s: any = score as any;
      if (typeof s?.total === "number") {
        const mktPlatform = platform === "youtube" ? "YOUTUBE" : platform === "x" ? "X" : platform === "instagram" ? "INSTAGRAM" : "TIKTOK";
        const h = (metrics.handle || "").replace(/^@/, "").toLowerCase();
        const orMatch: any[] = [];
        // match ONLY the platform-specific connected handle — no generic `handle`
        // catch-all (that cross-matched e.g. X:@bob to a YouTuber named "bob",
        // writing the score to the wrong creator — CodeRabbit false-positive fix)
        if (mktPlatform === "X") orMatch.push({ xHandle: { equals: metrics.handle, mode: "insensitive" } }, { xHandle: { equals: `@${h}`, mode: "insensitive" } });
        if (mktPlatform === "TIKTOK") orMatch.push({ tiktokHandle: { equals: metrics.handle, mode: "insensitive" } }, { tiktokHandle: { equals: `@${h}`, mode: "insensitive" } });
        if (mktPlatform === "INSTAGRAM") orMatch.push({ instagramHandle: { equals: metrics.handle, mode: "insensitive" } }, { instagramHandle: { equals: `@${h}`, mode: "insensitive" } });
        if (mktPlatform === "YOUTUBE") orMatch.push({ youtubeChannelId: metrics.handle }, { handle: { equals: h, mode: "insensitive" } });
        const creator = orMatch.length ? await prisma.creator.findFirst({ where: { OR: orMatch }, select: { id: true } }) : null;
        if (creator) {
          // recompute the creator's COMBINED score across ALL their connected platforms
          // (replaces the old single-platform last-writer-wins write). Best-effort.
          recomputeCreatorKloutScore(creator.id).catch(() => {});
          // a registered creator owns this discovery profile → hide it from the directory
          await prisma.discoveryCreator.updateMany({
            where: { platform: mktPlatform as any, handle: metrics.handle, claimedByCreatorId: null },
            data: { claimedByCreatorId: creator.id },
          }).catch((err) => req.log.warn({ err }, "discovery claim-on-score-match failed (best effort)"));
        }
      }
    } catch (err) {
      req.log.warn({ err }, "creator score sync failed (best effort)");
    }

    return payload;
  });

  /**
   * POST /api/valuation/verdict — the AI analyst take for a score.
   * Body: { platform, input }. Reads the cached score (call /score first),
   * generates the verdict, caches it separately.
   */
  app.post("/verdict", async (req, reply) => {
    const { platform, input } = req.body as { platform?: string; input?: string };
    if (!platform || !input) return reply.status(400).send({ error: "platform and input are required" });

    const handle = cacheHandle(input);
    const vKey = `verdict:${platform}:${handle}`;
    try {
      const cachedV = await redis.get(vKey);
      if (cachedV) return JSON.parse(cachedV);
    } catch { /* best-effort */ }

    let scorePayload: any = null;
    try {
      const raw = await redis.get(`score:${platform}:${handle}`);
      if (raw) scorePayload = JSON.parse(raw);
    } catch { /* best-effort */ }

    if (!scorePayload) {
      return reply.status(409).send({ error: "Score not computed yet — call /score first." });
    }

    const verdict = await generateKloutVerdict({
      displayName: scorePayload.metrics.displayName,
      handle: scorePayload.metrics.handle,
      platform,
      subscribers: scorePayload.metrics.subscribers,
      score: scorePayload.score,
    });

    try {
      await redis.set(vKey, JSON.stringify(verdict), "EX", SCORE_CACHE_TTL);
    } catch { /* best-effort */ }

    return verdict;
  });
}
