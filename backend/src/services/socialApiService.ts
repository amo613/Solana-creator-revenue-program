import axios from "axios";
import logger from "../config/logger";

export interface SocialMetrics {
  subscribers: number;
  avgViews: number;
  avgLikes: number;
  avgComments: number;
  engagementRate: number;
  subscriberGrowthPctLastMonth: number;
}

export async function fetchYouTubeMetrics(
  channelId: string
): Promise<SocialMetrics | null> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey || !channelId) return null;

  try {
    const channelRes = await axios.get(
      "https://www.googleapis.com/youtube/v3/channels",
      {
        params: {
          part: "statistics,snippet",
          id: channelId,
          key: apiKey,
        },
      }
    );

    const channel = channelRes.data.items?.[0];
    if (!channel) return null;

    const stats = channel.statistics;
    const subscribers = parseInt(stats.subscriberCount, 10) || 0;
    const totalViews = parseInt(stats.viewCount, 10) || 0;
    const videoCount = parseInt(stats.videoCount, 10) || 1;

    const videosRes = await axios.get(
      "https://www.googleapis.com/youtube/v3/search",
      {
        params: {
          part: "id",
          channelId,
          order: "date",
          maxResults: 10,
          type: "video",
          key: apiKey,
        },
      }
    );

    const videoIds = videosRes.data.items
      ?.map((v: any) => v.id.videoId)
      .filter(Boolean)
      .join(",");

    let avgViews = Math.floor(totalViews / videoCount);
    let avgLikes = 0;
    let avgComments = 0;

    if (videoIds) {
      const statsRes = await axios.get(
        "https://www.googleapis.com/youtube/v3/videos",
        {
          params: {
            part: "statistics",
            id: videoIds,
            key: apiKey,
          },
        }
      );

      const videos = statsRes.data.items || [];
      if (videos.length > 0) {
        const totals = videos.reduce(
          (acc: any, v: any) => ({
            views: acc.views + parseInt(v.statistics.viewCount || "0", 10),
            likes: acc.likes + parseInt(v.statistics.likeCount || "0", 10),
            comments:
              acc.comments +
              parseInt(v.statistics.commentCount || "0", 10),
          }),
          { views: 0, likes: 0, comments: 0 }
        );
        avgViews = Math.floor(totals.views / videos.length);
        avgLikes = Math.floor(totals.likes / videos.length);
        avgComments = Math.floor(totals.comments / videos.length);
      }
    }

    const engagementRate =
      avgViews > 0 ? (avgLikes + avgComments) / avgViews : 0;

    return {
      subscribers,
      avgViews,
      avgLikes,
      avgComments,
      engagementRate,
      subscriberGrowthPctLastMonth: 0, // requires historical data comparison
    };
  } catch (err: any) {
    logger.error({ err }, "[YouTube API] Failed to fetch metrics");
    return null;
  }
}

export async function fetchTwitchMetrics(
  userId: string
): Promise<SocialMetrics | null> {
  const clientId = process.env.TWITCH_CLIENT_ID;
  const clientSecret = process.env.TWITCH_CLIENT_SECRET;
  if (!clientId || !clientSecret || !userId) return null;

  try {
    const tokenRes = await axios.post(
      "https://id.twitch.tv/oauth2/token",
      null,
      {
        params: {
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "client_credentials",
        },
      }
    );

    const accessToken = tokenRes.data.access_token;
    const headers = {
      "Client-ID": clientId,
      Authorization: `Bearer ${accessToken}`,
    };

    const userRes = await axios.get("https://api.twitch.tv/helix/users", {
      headers,
      params: { id: userId },
    });

    const user = userRes.data.data?.[0];
    if (!user) return null;

    const followRes = await axios.get(
      "https://api.twitch.tv/helix/channels/followers",
      {
        headers,
        params: { broadcaster_id: userId, first: 1 },
      }
    );

    const subscribers = followRes.data.total || 0;

    return {
      subscribers,
      avgViews: 0,
      avgLikes: 0,
      avgComments: 0,
      engagementRate: 0,
      subscriberGrowthPctLastMonth: 0,
    };
  } catch (err: any) {
    logger.error({ err }, "[Twitch API] Failed to fetch metrics");
    return null;
  }
}

export async function fetchTikTokMetrics(
  userId: string
): Promise<SocialMetrics | null> {
  const clientKey = process.env.TIKTOK_CLIENT_KEY;
  if (!clientKey || !userId) return null;

  // TikTok Display API requires OAuth user access token
  // Placeholder until OAuth flow is implemented
  logger.warn("[TikTok] API integration requires OAuth flow");
  return null;
}

export async function fetchInstagramMetrics(
  userId: string
): Promise<SocialMetrics | null> {
  const appId = process.env.INSTAGRAM_APP_ID;
  if (!appId || !userId) return null;

  // Instagram Graph API requires user access token
  // Placeholder until OAuth flow is implemented
  logger.warn("[Instagram] API integration requires OAuth flow");
  return null;
}
