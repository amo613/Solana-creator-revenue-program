import { Queue, Worker } from "bullmq";
import { redisConnectionOpts } from "../config/redis";
import prisma from "../config/database";
import {
  fetchYouTubeMetrics,
  fetchTwitchMetrics,
  fetchTikTokMetrics,
  fetchInstagramMetrics,
} from "../services/socialApiService";

const QUEUE_NAME = "metrics-update";

export const metricsQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOpts });

export const metricsWorker = new Worker(
  QUEUE_NAME,
  async (job) => {
    console.log("[MetricsJob] Starting daily metrics update");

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

        if (creator.tiktokUserId) {
          const metrics = await fetchTikTokMetrics(creator.tiktokUserId);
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
                subscriberGrowthPctLastMonth:
                  metrics.subscriberGrowthPctLastMonth,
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

        console.log(`[MetricsJob] Updated metrics for ${creator.handle}`);
      } catch (err: any) {
        console.error(
          `[MetricsJob] Failed for ${creator.handle}:`,
          err.message
        );
      }
    }

    console.log(`[MetricsJob] Done. Processed ${creators.length} creators`);
  },
  { connection: redisConnectionOpts }
);

// Daily at 03:00 UTC
export async function scheduleMetricsJob() {
  await metricsQueue.add("daily-update", {}, {
    repeat: { pattern: "0 3 * * *" },
  });
  console.log("[MetricsJob] Scheduled daily at 03:00 UTC");
}
