import axios from "axios";
import { randomBytes, createHash } from "crypto";
import prisma from "../config/database";
import redis from "../config/redis";
import { encryptSafe, decryptSafe } from "../utils/crypto";
import logger from "../config/logger";
import type { SocialMetrics } from "./socialApiService";

const X_API_BASE = "https://api.twitter.com";
const PKCE_TTL_SECONDS = 300; // 5 Minuten

function getXConfig() {
  const clientId = process.env.X_CLIENT_ID;
  const clientSecret = process.env.X_CLIENT_SECRET;
  const redirectUri = process.env.X_OAUTH_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("Missing X OAuth environment variables (X_CLIENT_ID, X_CLIENT_SECRET, X_OAUTH_REDIRECT_URI)");
  }

  return { clientId, clientSecret, redirectUri };
}

// ── PKCE helpers ─────────────────────────────────────────────────────────────

function generateCodeVerifier(): string {
  return randomBytes(32).toString("base64url");
}

function generateCodeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

// ── OAuth Flow ────────────────────────────────────────────────────────────────

export async function getXAuthUrl(creatorId: string): Promise<string> {
  const { clientId, redirectUri } = getXConfig();

  const codeVerifier = generateCodeVerifier();
  const codeChallenge = generateCodeChallenge(codeVerifier);
  const state = creatorId;

  // Speichere codeVerifier in Redis (5 Min TTL)
  await redis.setex(`x_pkce_${creatorId}`, PKCE_TTL_SECONDS, codeVerifier);

  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "tweet.read users.read offline.access",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });

  return `https://twitter.com/i/oauth2/authorize?${params.toString()}`;
}

export async function handleXCallback(code: string, creatorId: string): Promise<{
  xUserId: string;
  xHandle: string;
  followersCount: number;
}> {
  const { clientId, clientSecret, redirectUri } = getXConfig();

  // Hole codeVerifier aus Redis
  const codeVerifier = await redis.get(`x_pkce_${creatorId}`);
  if (!codeVerifier) {
    throw new Error("PKCE code verifier expired or not found — please restart the OAuth flow");
  }
  await redis.del(`x_pkce_${creatorId}`);

  // Tausche code gegen tokens
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const tokenRes = await axios.post(
    `${X_API_BASE}/2/oauth2/token`,
    new URLSearchParams({
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    }),
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${basicAuth}`,
      },
    }
  );

  const { access_token, refresh_token, expires_in } = tokenRes.data;

  // Hole Profil-Daten des Users
  const profileRes = await axios.get(`${X_API_BASE}/2/users/me`, {
    headers: { Authorization: `Bearer ${access_token}` },
    params: {
      "user.fields": "id,name,username,public_metrics,verified,verified_type,profile_image_url",
    },
  });

  const user = profileRes.data.data;
  const followersCount = user.public_metrics?.followers_count ?? 0;

  const tokenExpiry = expires_in
    ? new Date(Date.now() + expires_in * 1000)
    : new Date(Date.now() + 2 * 60 * 60 * 1000); // Fallback 2h

  // Speichere in DB (verschlüsselt)
  await prisma.creator.update({
    where: { id: creatorId },
    data: {
      xUserId: user.id,
      xHandle: user.username,
      xAccessToken: encryptSafe(access_token),
      xRefreshToken: encryptSafe(refresh_token ?? null),
      xTokenExpiry: tokenExpiry,
    },
  });

  logger.info({ creatorId, xHandle: user.username }, "[X API] OAuth callback successful");

  return {
    xUserId: user.id,
    xHandle: user.username,
    followersCount,
  };
}

// ── Token Refresh ─────────────────────────────────────────────────────────────

async function refreshXToken(creatorId: string, refreshToken: string): Promise<string> {
  const { clientId, clientSecret } = getXConfig();
  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const res = await axios.post(
    `${X_API_BASE}/2/oauth2/token`,
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    }),
    {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${basicAuth}`,
      },
    }
  );

  const { access_token, refresh_token: newRefresh, expires_in } = res.data;

  await prisma.creator.update({
    where: { id: creatorId },
    data: {
      xAccessToken: encryptSafe(access_token),
      ...(newRefresh && { xRefreshToken: encryptSafe(newRefresh) }),
      xTokenExpiry: expires_in
        ? new Date(Date.now() + expires_in * 1000)
        : new Date(Date.now() + 2 * 60 * 60 * 1000),
    },
  });

  return access_token;
}

async function getValidAccessToken(creator: {
  id: string;
  xAccessToken: string | null;
  xRefreshToken: string | null;
  xTokenExpiry: Date | null;
}): Promise<string> {
  const rawAccess = decryptSafe(creator.xAccessToken);
  const rawRefresh = decryptSafe(creator.xRefreshToken);

  if (!rawAccess) throw new Error("No X access token stored for this creator");

  // Token noch gültig (mit 60s Puffer)?
  const isExpired =
    creator.xTokenExpiry && creator.xTokenExpiry.getTime() < Date.now() + 60_000;

  if (!isExpired) return rawAccess;

  if (!rawRefresh) {
    throw new Error("X access token expired and no refresh token available");
  }

  return refreshXToken(creator.id, rawRefresh);
}

// ── Metrics Fetch ─────────────────────────────────────────────────────────────

export interface XMetrics extends SocialMetrics {
  xVerified: boolean;
  xListedCount: number;
  xAvgRetweets: number;
}

export async function fetchXMetrics(creatorId: string): Promise<XMetrics | null> {
  const creator = await prisma.creator.findUnique({
    where: { id: creatorId },
    select: {
      id: true,
      xUserId: true,
      xAccessToken: true,
      xRefreshToken: true,
      xTokenExpiry: true,
    },
  });

  if (!creator?.xUserId) return null;

  try {
    const accessToken = await getValidAccessToken(creator);

    // Profil + Public Metrics
    const profileRes = await axios.get(`${X_API_BASE}/2/users/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: {
        "user.fields": "public_metrics,verified,verified_type",
      },
    });

    const user = profileRes.data.data;
    const pub = user.public_metrics ?? {};
    const followersCount: number = pub.followers_count ?? 0;
    const listedCount: number = pub.listed_count ?? 0;
    const isVerified: boolean =
      user.verified === true || user.verified_type === "blue" || user.verified_type === "business";

    // Letzte 20 Tweets holen
    let avgLikes = 0;
    let avgReplies = 0;
    let avgRetweets = 0;
    let avgImpressions = 0;

    try {
      const tweetsRes = await axios.get(`${X_API_BASE}/2/users/${creator.xUserId}/tweets`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: {
          max_results: 20,
          "tweet.fields": "public_metrics",
          exclude: "retweets,replies", // nur eigene Tweets
        },
      });

      const tweets: any[] = tweetsRes.data.data ?? [];

      if (tweets.length > 0) {
        const totals = tweets.reduce(
          (acc, t) => ({
            likes: acc.likes + (t.public_metrics?.like_count ?? 0),
            replies: acc.replies + (t.public_metrics?.reply_count ?? 0),
            retweets: acc.retweets + (t.public_metrics?.retweet_count ?? 0),
            impressions: acc.impressions + (t.public_metrics?.impression_count ?? 0),
          }),
          { likes: 0, replies: 0, retweets: 0, impressions: 0 }
        );

        avgLikes = Math.round(totals.likes / tweets.length);
        avgReplies = Math.round(totals.replies / tweets.length);
        avgRetweets = Math.round(totals.retweets / tweets.length);
        avgImpressions = Math.round(totals.impressions / tweets.length);
      }
    } catch (tweetsErr: any) {
      // Tweet-Timeline kann bei niedrigem API Tier fehlschlagen — kein harter Fehler
      logger.warn({ creatorId, err: tweetsErr?.message }, "[X API] Could not fetch tweet timeline — skipping engagement data");
    }

    const engagementRate =
      followersCount > 0
        ? (avgLikes + avgReplies + avgRetweets) / followersCount
        : 0;

    logger.info({ creatorId, followersCount, engagementRate }, "[X API] Metrics fetched");

    return {
      subscribers: followersCount,
      avgViews: avgImpressions,
      avgLikes,
      avgComments: avgReplies,
      engagementRate,
      subscriberGrowthPctLastMonth: 0, // Nicht verfügbar ohne Paid Tier
      xVerified: isVerified,
      xListedCount: listedCount,
      xAvgRetweets: avgRetweets,
    };
  } catch (err: any) {
    logger.error({ creatorId, err: err?.message }, "[X API] Failed to fetch metrics");
    return null;
  }
}
