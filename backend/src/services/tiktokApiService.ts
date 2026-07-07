import axios from "axios";
import { randomBytes, createHash } from "crypto";
import prisma from "../config/database";
import redis from "../config/redis";
import { encryptSafe, decryptSafe } from "../utils/crypto";
import logger from "../config/logger";
import { mirrorImageToR2 } from "../config/r2";
import { apifyAuthHeaders } from "../config/apify";
import type { SocialMetrics } from "./socialApiService";

const TIKTOK_API_BASE = "https://open.tiktokapis.com";
const PKCE_TTL_SECONDS = 600; // 10 minutes

function getTikTokConfig() {
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
  const redirectUri = process.env.TIKTOK_OAUTH_REDIRECT_URI;

  if (!clientKey || !clientSecret || !redirectUri) {
    throw new Error(
      "Missing TikTok OAuth environment variables (TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET, TIKTOK_OAUTH_REDIRECT_URI)"
    );
  }

  return { clientKey, clientSecret, redirectUri };
}

// ── PKCE helpers ─────────────────────────────────────────────────────────────

function generateCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

function generateCodeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

// ── Apify scraper for per-video stats ────────────────────────────────────────

interface ApifyVideoStats {
  avgViews: number;
  avgLikes: number;
  avgComments: number;
  avgShares: number;
}

async function fetchApifyVideoStats(handle: string): Promise<ApifyVideoStats | null> {
  const apifyToken = process.env.APIFY_API_TOKEN;
  if (!apifyToken || !handle) return null;

  try {
    const cleanHandle = handle.replace(/^@/, "").trim();
    const runRes = await axios.post(
      `https://api.apify.com/v2/acts/clockworks~tiktok-scraper/runs?waitForFinish=60`,
      {
        profiles: [`https://www.tiktok.com/@${cleanHandle}`],
        resultsType: "posts",
        maxPostsPerProfile: 15,
      },
      { timeout: 70_000, headers: apifyAuthHeaders(apifyToken) }
    );

    const datasetId = runRes.data?.data?.defaultDatasetId;
    if (!datasetId) return null;

    const itemsRes = await axios.get(
      `https://api.apify.com/v2/datasets/${datasetId}/items?limit=15`,
      { headers: apifyAuthHeaders(apifyToken) }
    );
    const posts: any[] = itemsRes.data ?? [];
    if (posts.length === 0) return null;

    const totals = posts.reduce(
      (acc, p) => ({
        views: acc.views + (p.playCount ?? 0),
        likes: acc.likes + (p.diggCount ?? 0),
        comments: acc.comments + (p.commentCount ?? 0),
        shares: acc.shares + (p.shareCount ?? 0),
      }),
      { views: 0, likes: 0, comments: 0, shares: 0 }
    );

    return {
      avgViews: Math.round(totals.views / posts.length),
      avgLikes: Math.round(totals.likes / posts.length),
      avgComments: Math.round(totals.comments / posts.length),
      avgShares: totals.shares / posts.length,
    };
  } catch (err: any) {
    logger.warn({ handle, err: err?.message }, "[TikTok/Apify] Video stats fetch failed, skipping");
    return null;
  }
}

// ── Public profile via Apify (handle-based, no OAuth) ──────────────────────────
// Same scraper as fetchApifyVideoStats, but also reads authorMeta (followers,
// verified, bio) — everything the TikTok OAuth user.info gives us, plus verified.
export interface TikTokPublicProfile {
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  followers: number;
  verified: boolean;
  bio: string | undefined;
  avgViews: number;
  avgLikes: number;
  avgComments: number;
  engagementRate: number;
}

export async function fetchTikTokPublicProfile(rawHandle: string): Promise<TikTokPublicProfile | null> {
  const apifyToken = process.env.APIFY_API_TOKEN;
  if (!apifyToken) return null;
  const handle = rawHandle.trim()
    .replace(/^@/, "")
    .replace(/.*tiktok\.com\/@?/, "")
    .replace(/\/.*/, "")
    .trim();
  if (!handle) return null;

  try {
    const runRes = await axios.post(
      `https://api.apify.com/v2/acts/clockworks~tiktok-scraper/runs?waitForFinish=60`,
      {
        profiles: [`https://www.tiktok.com/@${handle}`],
        resultsType: "posts",
        maxPostsPerProfile: 15,
        shouldDownloadVideos: false,
        shouldDownloadCovers: false,
        shouldDownloadSubtitles: false,
        shouldDownloadSlideshowImages: false,
        shouldDownloadAvatars: false,
      },
      { timeout: 70_000, headers: apifyAuthHeaders(apifyToken) }
    );
    const datasetId = runRes.data?.data?.defaultDatasetId;
    if (!datasetId) return null;
    const itemsRes = await axios.get(
      `https://api.apify.com/v2/datasets/${datasetId}/items?limit=15`,
      { headers: apifyAuthHeaders(apifyToken) }
    );
    const posts: any[] = itemsRes.data ?? [];
    if (posts.length === 0) return null;
    const m = posts[0].authorMeta;
    if (!m) return null;

    const followers: number = m.fans ?? 0;
    let totalViews = 0, totalLikes = 0, totalComments = 0;
    for (const p of posts) {
      totalViews += p.playCount ?? 0;
      totalLikes += p.diggCount ?? 0;
      totalComments += p.commentCount ?? 0;
    }
    const avgViews = Math.round(totalViews / posts.length);
    const avgLikes = Math.round(totalLikes / posts.length);
    const avgComments = Math.round(totalComments / posts.length);
    let engagementRate = avgViews > 0
      ? (avgLikes + avgComments) / avgViews
      : followers > 0 ? 0.05 : 0;

    // TikTok CDN avatar URLs are hotlink-protected/short-lived → re-host on R2.
    const origAvatar: string | null = m.avatar ?? null;
    const avatarUrl = origAvatar ? ((await mirrorImageToR2(origAvatar, `tt-${m.name ?? handle}`)) ?? origAvatar) : null;

    return {
      handle: m.name ?? handle,
      displayName: m.nickName ?? handle,
      avatarUrl,
      followers,
      verified: typeof m.verified === "boolean" ? m.verified : false,
      bio: m.signature || undefined,
      avgViews, avgLikes, avgComments, engagementRate,
    };
  } catch (err: any) {
    logger.warn({ handle, err: err?.message }, "[TikTok/Apify] public profile fetch failed");
    return null;
  }
}

// ── OAuth Flow ────────────────────────────────────────────────────────────────

export async function getTikTokAuthUrl(creatorId: string): Promise<string> {
  const { clientKey, redirectUri } = getTikTokConfig();

  const codeVerifier = generateCodeVerifier();
  const codeChallenge = generateCodeChallenge(codeVerifier);
  const state = creatorId;

  await redis.setex(`tiktok_cv_${creatorId}`, PKCE_TTL_SECONDS, codeVerifier);

  const params = new URLSearchParams({
    client_key: clientKey,
    response_type: "code",
    // user.info.profile gives us username (@handle), user.info.stats gives follower/like/video counts
    scope: "user.info.profile,user.info.stats",
    redirect_uri: redirectUri,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });

  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}

export async function handleTikTokCallback(
  code: string,
  creatorId: string
): Promise<{ openId: string; displayName: string; tiktokHandle: string | null; followerCount: number; likesCount: number; videoCount: number }> {
  const { clientKey, clientSecret, redirectUri } = getTikTokConfig();

  const codeVerifier = await redis.get(`tiktok_cv_${creatorId}`);
  if (!codeVerifier) {
    throw new Error(
      "PKCE code verifier expired or not found — please restart the OAuth flow"
    );
  }
  await redis.del(`tiktok_cv_${creatorId}`);

  // Exchange code for tokens
  const tokenRes = await axios.post(
    `${TIKTOK_API_BASE}/v2/oauth/token/`,
    new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
  );

  const { access_token, refresh_token, expires_in, open_id } = tokenRes.data;

  if (!access_token || !open_id) {
    throw new Error("TikTok token exchange failed — no access_token or open_id returned");
  }

  // Fetch user info — username (handle) from user.info.profile, stats from user.info.stats
  const userRes = await axios.get(
    `${TIKTOK_API_BASE}/v2/user/info/`,
    {
      headers: { Authorization: `Bearer ${access_token}` },
      params: {
        fields: "open_id,union_id,avatar_url,display_name,username,follower_count,following_count,likes_count,video_count",
      },
    }
  );

  const user = userRes.data.data?.user ?? {};
  const displayName: string = user.display_name ?? open_id;
  // username is the actual @handle (e.g. "charlidamelio"), available via user.info.profile scope
  const tiktokHandle: string | null = user.username ?? null;
  const followerCount: number = user.follower_count ?? 0;
  const likesCount: number = user.likes_count ?? 0;
  const videoCount: number = user.video_count ?? 0;

  const tokenExpiry = expires_in
    ? new Date(Date.now() + expires_in * 1000)
    : new Date(Date.now() + 24 * 60 * 60 * 1000);

  await prisma.creator.update({
    where: { id: creatorId },
    data: {
      tiktokOpenId: open_id,
      tiktokUserId: displayName,
      tiktokHandle: tiktokHandle,
      tiktokAccessToken: encryptSafe(access_token),
      tiktokRefreshToken: encryptSafe(refresh_token ?? null),
      tiktokTokenExpiry: tokenExpiry,
    },
  });

  logger.info({ creatorId, openId: open_id, displayName, tiktokHandle, followerCount }, "[TikTok API] OAuth callback successful");

  return { openId: open_id, displayName, tiktokHandle, followerCount, likesCount, videoCount };
}

// ── Token Refresh ─────────────────────────────────────────────────────────────

async function refreshTikTokToken(
  creatorId: string,
  refreshToken: string
): Promise<string> {
  const { clientKey, clientSecret } = getTikTokConfig();

  const res = await axios.post(
    `${TIKTOK_API_BASE}/v2/oauth/token/`,
    new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
  );

  const { access_token, refresh_token: newRefresh, expires_in } = res.data;

  await prisma.creator.update({
    where: { id: creatorId },
    data: {
      tiktokAccessToken: encryptSafe(access_token),
      ...(newRefresh && { tiktokRefreshToken: encryptSafe(newRefresh) }),
      tiktokTokenExpiry: expires_in
        ? new Date(Date.now() + expires_in * 1000)
        : new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });

  return access_token;
}

async function getValidTikTokAccessToken(creator: {
  id: string;
  tiktokAccessToken: string | null;
  tiktokRefreshToken: string | null;
  tiktokTokenExpiry: Date | null;
}): Promise<string> {
  const rawAccess = decryptSafe(creator.tiktokAccessToken);
  const rawRefresh = decryptSafe(creator.tiktokRefreshToken);

  if (!rawAccess) throw new Error("No TikTok access token stored for this creator");

  const isExpired =
    creator.tiktokTokenExpiry &&
    creator.tiktokTokenExpiry.getTime() < Date.now() + 60_000;

  if (!isExpired) return rawAccess;

  if (!rawRefresh) {
    throw new Error("TikTok access token expired and no refresh token available");
  }

  return refreshTikTokToken(creator.id, rawRefresh);
}

// ── Metrics Fetch (TikTok Display API + Apify combined) ──────────────────────

export async function fetchTikTokMetricsForCreator(
  creatorId: string
): Promise<SocialMetrics | null> {
  const creator = await prisma.creator.findUnique({
    where: { id: creatorId },
    select: {
      id: true,
      tiktokOpenId: true,
      tiktokHandle: true,
      tiktokAccessToken: true,
      tiktokRefreshToken: true,
      tiktokTokenExpiry: true,
    },
  });

  if (!creator?.tiktokOpenId) return null;

  try {
    const accessToken = await getValidTikTokAccessToken(creator);

    // TikTok Display API — follower count, total hearts, video count
    const userRes = await axios.get(
      `${TIKTOK_API_BASE}/v2/user/info/`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: {
          fields: "display_name,follower_count,following_count,likes_count,video_count,avatar_url",
        },
      }
    );

    const user = userRes.data.data?.user ?? {};
    const followerCount: number = user.follower_count ?? 0;
    const totalLikes: number = user.likes_count ?? 0;
    const videoCount: number = user.video_count ?? 1;

    // Apify — per-video stats: avgViews (playCount), avgLikes (diggCount), avgComments, avgShares
    // Only call if we have the handle stored
    let apifyStats: ApifyVideoStats | null = null;
    if (creator.tiktokHandle) {
      apifyStats = await fetchApifyVideoStats(creator.tiktokHandle);
    }

    // Prefer Apify per-video data; fall back to Display API estimates
    const avgLikes = apifyStats?.avgLikes ?? (videoCount > 0 ? Math.round(totalLikes / videoCount) : 0);
    const avgViews = apifyStats?.avgViews ?? 0;
    const avgComments = apifyStats?.avgComments ?? 0;
    const avgShares = apifyStats?.avgShares ?? 0;

    // Engagement: prefer views-based (Apify) else likes-based fallback
    const engagementRate = avgViews > 0
      ? (avgLikes + avgComments) / avgViews
      : followerCount > 0 && avgLikes > 0
        ? avgLikes / followerCount
        : 0;

    logger.info(
      { creatorId, followerCount, avgViews, engagementRate, apifyUsed: !!apifyStats },
      "[TikTok API] Metrics fetched"
    );

    return {
      subscribers: followerCount,
      avgViews,
      avgLikes,
      avgComments,
      engagementRate,
      subscriberGrowthPctLastMonth: 0,
      tiktokVideoCount: videoCount,
      tiktokTotalHearts: totalLikes,
      tiktokAvgPlays: avgViews,
      tiktokAvgShares: avgShares,
    };
  } catch (err: any) {
    logger.error({ creatorId, err: err?.message }, "[TikTok API] Failed to fetch metrics");
    return null;
  }
}
