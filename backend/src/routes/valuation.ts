import { FastifyInstance } from "fastify";
import axios from "axios";
import { calculateValuation } from "../services/valuationService";
import logger from "../config/logger";

// ── Helpers to resolve YouTube / X handles to metrics ──────────────────────

interface PublicMetrics {
  platform: "youtube" | "x" | "tiktok";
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

    if (videoIds) {
      const statsRes = await axios.get("https://www.googleapis.com/youtube/v3/videos", {
        params: { part: "statistics", id: videoIds, key: apiKey },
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
      }
    }

    const engagementRate = avgViews > 0 ? (avgLikes + avgComments) / avgViews : 0;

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
      params: { "user.fields": "public_metrics,profile_image_url,name,created_at" },
    });

    const user = userRes.data.data;
    if (!user) return null;

    const pub = user.public_metrics ?? {};
    const followers: number = pub.followers_count ?? 0;

    // Try to get recent tweets for engagement
    let avgLikes = 0;
    let avgComments = 0;
    let avgViews = 0;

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
    // 20 posts for a better sample of video length distribution and posting frequency
    const runRes = await axios.post(
      `https://api.apify.com/v2/acts/clockworks~tiktok-scraper/runs?token=${apifyToken}&waitForFinish=60`,
      {
        profiles: [`https://www.tiktok.com/@${handle}`],
        resultsType: "posts",
        maxPostsPerProfile: 20,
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
    };
  } catch (err: any) {
    logger.error({ err: err?.message }, "[Valuation] TikTok lookup failed");
    return null;
  }
}

// ── Estimate endpoint ──────────────────────────────────────────────────────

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

    if (!["youtube", "x", "tiktok"].includes(platform)) {
      return reply.status(400).send({ error: "platform must be youtube, x, or tiktok" });
    }

    const metrics = platform === "youtube"
      ? await resolveYouTube(input)
      : platform === "tiktok"
        ? await resolveTikTok(input)
        : await resolveX(input);

    if (!metrics) {
      return reply.status(404).send({ error: "Could not find that account. Check the URL or handle and try again." });
    }

    // ── Revenue estimation ──────────────────────────────────────────────
    let adRevenueMonthly = 0;
    let sponsorshipRevenueMonthly = 0;

    if (platform === "youtube") {
      // CPM tiers based on channel size (bigger channels = premium advertisers)
      const subs = metrics.subscribers;
      const cpm = subs > 100_000_000 ? 12
        : subs > 10_000_000 ? 8
        : subs > 1_000_000 ? 5
        : subs > 100_000 ? 3
        : 2;

      // Monthly ad revenue = videos/month × avg views per video × CPM
      adRevenueMonthly = (metrics.videosPerMonth * metrics.avgViews * cpm) / 1000;

      // Sponsorship estimate: ~$20 per 10K subs per sponsored video, ~2-4/month for big channels
      const sponsoredVideosPerMonth = subs > 10_000_000 ? 3 : subs > 1_000_000 ? 2 : 1;
      const ratePerSponsorship = (subs / 10_000) * 20;
      sponsorshipRevenueMonthly = sponsoredVideosPerMonth * Math.min(ratePerSponsorship, 2_000_000);
    } else if (platform === "tiktok") {
      const followers = metrics.subscribers;
      // Fraction of videos >= 60s (qualify for TikTok Creator Rewards Program 2024)
      // If duration data wasn't available from Apify, assume 30% as conservative default
      const longPct = metrics.longVideoPct ?? 0.30;

      // TikTok Creator Rewards Program 2024 RPM (per 1000 views, long-form videos only):
      //   Base rate:        $0.40 / 1000 views
      //   High engagement:  up to +$0.50 bonus (engagement drives ad fill rate)
      //   Short videos (<60s): $0 — ineligible for Creator Rewards
      const engBonus = Math.min(metrics.engagementRate * 8, 0.50);
      const rpmLongVideo = 0.40 + engBonus; // $0.40–$0.90 per 1000 views

      const qualifiedViewsMonthly = metrics.avgViews * metrics.videosPerMonth * longPct;
      adRevenueMonthly = (qualifiedViewsMonthly * rpmLongVideo) / 1000;

      // TikTok sponsorship rates 2024 (per sponsored post):
      // Industry benchmark: roughly $500-$1000 per 100K followers for standard integrations,
      // with diminishing per-follower rate at mega-influencer scale.
      const ratePerPost =
        followers > 10_000_000 ? followers * 0.003   // ~$30K per 10M followers
        : followers > 1_000_000 ? followers * 0.005  // ~$5K per 1M followers
        : followers > 100_000   ? followers * 0.007  // ~$700 per 100K followers
        : followers * 0.010;                          // ~$100 per 10K followers

      const sponsoredPostsPerMonth = followers > 10_000_000 ? 4 : followers > 1_000_000 ? 3 : 2;
      sponsorshipRevenueMonthly = sponsoredPostsPerMonth * Math.min(ratePerPost, 400_000);
    } else {
      // X: sponsorship-based (no direct ad revenue)
      const followers = metrics.subscribers;
      const sponsoredPostsPerMonth = followers > 10_000_000 ? 4 : followers > 1_000_000 ? 3 : 2;
      const ratePerPost = (followers / 10_000) * 15;
      sponsorshipRevenueMonthly = sponsoredPostsPerMonth * Math.min(ratePerPost, 500_000);
    }

    const estimatedMonthlyRevenueUsd = adRevenueMonthly + sponsorshipRevenueMonthly;

    // Estimate brand deals from channel size
    const estimatedBrandDeals = metrics.subscribers > 50_000_000 ? 5
      : metrics.subscribers > 10_000_000 ? 3
      : metrics.subscribers > 1_000_000 ? 2
      : metrics.subscribers > 100_000 ? 1
      : 0;

    const offeredPct = 20;
    const solPriceUsd = 170;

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
      offeredPct,
      solPriceUsd
    );

    // Landing multiplier for the valuation ONLY FOR THE LANDING PAGE AND START TODO TO DELETE IT LATER
    const landingMultiplier = (v: number) =>
      v < 50_000 ? 3.5 : v < 500_000 ? 1.75 : v < 5_000_000 ? 1.2 : 1.0;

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
}
