import axios from "axios";
import { randomBytes, createHash } from "crypto";
import prisma from "../config/database";
import redis from "../config/redis";
import { encryptSafe, decryptSafe } from "../utils/crypto";
import logger from "../config/logger";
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
    scope: "user.info.stats",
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
): Promise<{ openId: string; displayName: string; followerCount: number }> {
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

  // Fetch user stats
  const userRes = await axios.get(
    `${TIKTOK_API_BASE}/v2/user/info/`,
    {
      headers: { Authorization: `Bearer ${access_token}` },
      params: { fields: "display_name,follower_count,following_count,likes_count,video_count,avatar_url" },
    }
  );

  const user = userRes.data.data?.user ?? {};
  const displayName: string = user.display_name ?? open_id;
  const followerCount: number = user.follower_count ?? 0;

  const tokenExpiry = expires_in
    ? new Date(Date.now() + expires_in * 1000)
    : new Date(Date.now() + 24 * 60 * 60 * 1000); // Fallback 24h

  await prisma.creator.update({
    where: { id: creatorId },
    data: {
      tiktokOpenId: open_id,
      tiktokAccessToken: encryptSafe(access_token),
      tiktokRefreshToken: encryptSafe(refresh_token ?? null),
      tiktokTokenExpiry: tokenExpiry,
    },
  });

  logger.info({ creatorId, openId: open_id }, "[TikTok API] OAuth callback successful");

  return { openId: open_id, displayName, followerCount };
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

// ── Metrics Fetch ─────────────────────────────────────────────────────────────

export async function fetchTikTokMetricsForCreator(
  creatorId: string
): Promise<SocialMetrics | null> {
  const creator = await prisma.creator.findUnique({
    where: { id: creatorId },
    select: {
      id: true,
      tiktokOpenId: true,
      tiktokAccessToken: true,
      tiktokRefreshToken: true,
      tiktokTokenExpiry: true,
    },
  });

  if (!creator?.tiktokOpenId) return null;

  try {
    const accessToken = await getValidTikTokAccessToken(creator);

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

    // Estimate engagement from total likes / video count / followers (fallback)
    const avgLikesEstimate = videoCount > 0 ? Math.round(totalLikes / videoCount) : 0;
    const engagementRate =
      followerCount > 0 ? avgLikesEstimate / followerCount : 0;

    logger.info({ creatorId, followerCount, engagementRate }, "[TikTok API] Metrics fetched");

    return {
      subscribers: followerCount,
      avgViews: 0, // not available via Display API
      avgLikes: avgLikesEstimate,
      avgComments: 0,
      engagementRate,
      subscriberGrowthPctLastMonth: 0,
    };
  } catch (err: any) {
    logger.error({ creatorId, err: err?.message }, "[TikTok API] Failed to fetch metrics");
    return null;
  }
}
