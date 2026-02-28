import { google } from "googleapis";
import prisma from "../config/database";

// Benötigt die folgenden Umgebungsvariablen in Railway und .env:
// GOOGLE_CLIENT_ID
// GOOGLE_CLIENT_SECRET
// YOUTUBE_OAUTH_REDIRECT_URI

function getOAuth2Client() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.YOUTUBE_OAUTH_REDIRECT_URI;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("Missing Google OAuth environment variables");
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

export function getYouTubeAuthUrl(creatorId: string) {
  const oauth2Client = getOAuth2Client();

  const scopes = [
    "https://www.googleapis.com/auth/youtube.readonly",
    "https://www.googleapis.com/auth/yt-analytics.readonly",
    "https://www.googleapis.com/auth/yt-analytics-monetary.readonly",
  ];

  const url = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent", // Forcing consent to ensure we get a refresh_token
    scope: scopes,
    state: creatorId, // So we know which creator initiated the flow when Google redirects back
  });

  return url;
}

export async function handleYouTubeCallback(code: string, creatorId: string) {
  const oauth2Client = getOAuth2Client();
  const { tokens } = await oauth2Client.getToken(code);
  oauth2Client.setCredentials(tokens);

  // 1. Get YouTube Channel ID
  const youtube = google.youtube({ version: "v3", auth: oauth2Client });
  const channelResponse = await youtube.channels.list({
    part: ["id"],
    mine: true,
  });

  const channelId = channelResponse.data.items?.[0]?.id;
  if (!channelId) {
    throw new Error("Could not find YouTube channel for this user.");
  }

  // 2. Save tokens and channel ID to Creator
  await prisma.creator.update({
    where: { id: creatorId },
    data: {
      youtubeChannelId: channelId,
      youtubeAccessToken: tokens.access_token,
      youtubeRefreshToken: tokens.refresh_token,
      youtubeTokenExpiry: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
    },
  });

  return { channelId, tokens };
}

// Service to fetch analytics for the last 90 days
export async function fetchYouTubeAnalytics(creatorId: string) {
  const creator = await prisma.creator.findUnique({
    where: { id: creatorId },
  });

  if (!creator || !creator.youtubeChannelId) {
    throw new Error("Creator has no linked YouTube channel.");
  }

  const oauth2Client = getOAuth2Client();
  oauth2Client.setCredentials({
    access_token: creator.youtubeAccessToken,
    refresh_token: creator.youtubeRefreshToken,
    expiry_date: creator.youtubeTokenExpiry?.getTime(),
  });

  // Handle auto-refresh of token
  oauth2Client.on("tokens", async (tokens) => {
    await prisma.creator.update({
      where: { id: creatorId },
      data: {
        youtubeAccessToken: tokens.access_token,
        ...(tokens.refresh_token && { youtubeRefreshToken: tokens.refresh_token }),
        ...(tokens.expiry_date && { youtubeTokenExpiry: new Date(tokens.expiry_date) }),
      },
    });
  });

  const youtubeAnalytics = google.youtubeAnalytics({ version: "v2", auth: oauth2Client });
  const youtube = google.youtube({ version: "v3", auth: oauth2Client });

  // 1. Basic Stats (Subscribers, Total Views)
  const channelData = await youtube.channels.list({
    part: ["statistics"],
    id: [creator.youtubeChannelId],
  });

  const stats = channelData.data.items?.[0]?.statistics;
  const totalSubscribers = Number(stats?.subscriberCount || 0);

  // 2. Analytics for the last 90 days
  const endDate = new Date().toISOString().split("T")[0];
  const startDate = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

  const analyticsResponse = await youtubeAnalytics.reports.query({
    ids: `channel==MINE`,
    startDate,
    endDate,
    metrics: "views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost,shares,likes,estimatedRevenue,cpm",
  });

  // Analytics API returns data in rows, with columns mapping to the metrics requested.
  // Because we didn't specify dimensions (like day), it returns a single row with the aggregate data.
  const headers = analyticsResponse.data.columnHeaders || [];
  const rows = analyticsResponse.data.rows || [[]];
  const aggregateData = rows[0];

  const getMetric = (metricName: string) => {
    const idx = headers.findIndex((h) => h.name === metricName);
    return idx >= 0 ? Number(aggregateData[idx] || 0) : 0;
  };

  const views = getMetric("views");
  const estimatedMinutesWatched = getMetric("estimatedMinutesWatched");
  // estimatedRevenue comes back in the user's currency. Assuming USD for simplicity in this V1.
  const estimatedRevenueUsd = getMetric("estimatedRevenue");
  const cpmUsd = getMetric("cpm");
  const likes = getMetric("likes");
  const subscribersGained = getMetric("subscribersGained");
  const subscribersLost = getMetric("subscribersLost");

  const netSubscribersGained = subscribersGained - subscribersLost;
  const avgMonthlyViews = Math.floor(views / 3);
  const watchTimeHours = estimatedMinutesWatched / 60;

  // Basic Engagement Rate proxy: (Likes + Shares) / Views
  const shares = getMetric("shares");
  const engagementRate = views > 0 ? (likes + shares) / views : 0;

  // Save the snapshot in DB
  const metricsRecord = await prisma.creatorMetrics.create({
    data: {
      creatorId,
      platform: "YOUTUBE",
      subscribers: BigInt(totalSubscribers),
      avgViews: BigInt(avgMonthlyViews),
      avgLikes: BigInt(Math.floor(likes / 3)), // Monthly avg
      avgComments: BigInt(0), // Would need separate API call per video to get exact comments reliably
      engagementRate,
      watchTimeHours,
      estimatedRevenueUsd,
      cpmUsd,
      // Rough estimate of RPM: Revenue per 1000 views
      rpmUsd: views > 0 ? (estimatedRevenueUsd / views) * 1000 : 0,
      subscriberGrowthPctLastMonth: totalSubscribers > 0 ? (netSubscribersGained / totalSubscribers) * 100 : 0,
    },
  });

  return metricsRecord;
}