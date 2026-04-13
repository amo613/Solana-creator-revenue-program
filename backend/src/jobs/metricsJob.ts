import { Queue, Worker } from "bullmq";
import logger from "../config/logger";
import { redisConnectionOpts } from "../config/redis";
import prisma from "../config/database";
import {
  fetchYouTubeMetrics,
  fetchTwitchMetrics,
  fetchTikTokMetrics,
  fetchInstagramMetrics,
} from "../services/socialApiService";
import { fetchXMetrics } from "../services/xApiService";

const QUEUE_NAME = "metrics-update";

export const metricsQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOpts });

export const metricsWorker = new Worker(
  QUEUE_NAME,
  async (job) => {
    logger.info("[MetricsJob] Starting daily metrics update");

    const creators = await prisma.creator.findMany({
      where: { status: { in: ["IPO_ACTIVE", "LISTED"] } },
    });

    for (const creator of creators) {
      try {
        if (creator.youtubeChannelId) {
          const metrics = await fetchYouTubeMetrics(
            creator.youtubeChannelId
          );
          if (metrics) {
            await prisma.creatorMetrics.create({
              data: {
                creatorId: creator.id,
                platform: "YOUTUBE",
                subscribers: BigInt(metrics.subscribers),
                avgViews: BigInt(metrics.avgViews),
                avgLikes: BigInt(metrics.avgLikes),
                avgComments: BigInt(metrics.avgComments),
                engagementRate: metrics.engagementRate,
                subscriberGrowthPctLastMonth:
                  metrics.subscriberGrowthPctLastMonth,
              },
            });
          }
        }

        if (creator.twitchUserId) {
          const metrics = await fetchTwitchMetrics(creator.twitchUserId);
          if (metrics) {
            await prisma.creatorMetrics.create({
              data: {
                creatorId: creator.id,
                platform: "TWITCH",
                subscribers: BigInt(metrics.subscribers),
                avgViews: BigInt(metrics.avgViews),
                avgLikes: BigInt(metrics.avgLikes),
                avgComments: BigInt(metrics.avgComments),
                engagementRate: metrics.engagementRate,
                subscriberGrowthPctLastMonth:
                  metrics.subscriberGrowthPctLastMonth,
              },
            });
          }
        }

        if (creator.tiktokOpenId) {
          const metrics = await fetchTikTokMetrics(creator.id);
          if (metrics) {
            await prisma.creatorMetrics.create({
              data: {
                creatorId: creator.id,
                platform: "TIKTOK",
                subscribers: BigInt(metrics.subscribers),
                avgViews: BigInt(metrics.avgViews),
                avgLikes: BigInt(metrics.avgLikes),
                avgComments: BigInt(metrics.avgComments),
                engagementRate: metrics.engagementRate,
                subscriberGrowthPctLastMonth: metrics.subscriberGrowthPctLastMonth,
                tiktokVideoCount: metrics.tiktokVideoCount ?? null,
                tiktokTotalHearts: metrics.tiktokTotalHearts != null ? BigInt(metrics.tiktokTotalHearts) : null,
                tiktokAvgPlays: metrics.tiktokAvgPlays != null ? BigInt(metrics.tiktokAvgPlays) : null,
                tiktokAvgShares: metrics.tiktokAvgShares ?? null,
              },
            });
          }
        }

        if (creator.instagramUserId) {
          const metrics = await fetchInstagramMetrics(
            creator.instagramUserId
          );
          if (metrics) {
            await prisma.creatorMetrics.create({
              data: {
                creatorId: creator.id,
                platform: "INSTAGRAM",
                subscribers: BigInt(metrics.subscribers),
                avgViews: BigInt(metrics.avgViews),
                avgLikes: BigInt(metrics.avgLikes),
                avgComments: BigInt(metrics.avgComments),
                engagementRate: metrics.engagementRate,
                subscriberGrowthPctLastMonth:
                  metrics.subscriberGrowthPctLastMonth,
              },
            });
          }
        }

        if (creator.xUserId) {
          const metrics = await fetchXMetrics(creator.id);
          if (metrics) {
            await prisma.creatorMetrics.create({
              data: {
                creatorId: creator.id,
                platform: "TWITTER",
                subscribers: BigInt(metrics.subscribers),
                avgViews: BigInt(metrics.avgViews),
                avgLikes: BigInt(metrics.avgLikes),
                avgComments: BigInt(metrics.avgComments),
                engagementRate: metrics.engagementRate,
                subscriberGrowthPctLastMonth: 0,
                impressions: metrics.avgViews > 0 ? BigInt(metrics.avgViews) : null,
                xVerified: metrics.xVerified,
                xListedCount: metrics.xListedCount,
                xAvgRetweets: metrics.xAvgRetweets,
              },
            });
          }
        }

        logger.info(`[MetricsJob] Updated metrics for ${creator.handle}`);
      } catch (err: any) {
        logger.error(
          { err },
          `[MetricsJob] Failed for ${creator.handle}`
        );
      }
    }

    logger.info(`[MetricsJob] Done. Processed ${creators.length} creators`);
  },
  { connection: redisConnectionOpts }
);

// Daily at 03:00 UTC
export async function scheduleMetricsJob() {
  await metricsQueue.add("daily-update", {}, {
    repeat: { pattern: "0 3 * * *" },
  });
  logger.info("[MetricsJob] Scheduled daily at 03:00 UTC");
}
