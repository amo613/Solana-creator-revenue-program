import { Queue, Worker } from "bullmq";
import redis from "../config/redis";

// Daily at 03:00 UTC: Update all creator social metrics
// Cron: "0 3 * * *"

export const metricsQueue = new Queue("metrics", { connection: redis });

export const metricsWorker = new Worker(
  "metrics",
  async (job) => {
    console.log("Running metrics update job...");
    // TODO: For each creator in DB:
    // 1. Fetch YouTube/Twitch/TikTok/Instagram metrics
    // 2. Store new CreatorMetrics row in DB
    // 3. Recalculate influenceScore
  },
  { connection: redis }
);

export async function scheduleMetricsJob() {
  await metricsQueue.upsertJobScheduler(
    "daily-metrics",
    { pattern: "0 3 * * *" },
    { name: "update-all-metrics" }
  );
}
