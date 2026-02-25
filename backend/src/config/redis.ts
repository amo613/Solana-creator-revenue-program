import IORedis from "ioredis";

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

const redis = new IORedis(redisUrl, {
  maxRetriesPerRequest: null,
  retryStrategy(times) {
    if (times > 10) return null;
    return Math.min(times * 200, 5000);
  },
});

redis.on("error", (err) => {
  console.error("[Redis] Connection error:", err.message);
});

redis.on("connect", () => {
  console.log("[Redis] Connected");
});

export const redisConnectionOpts = {
  host: new URL(redisUrl).hostname || "localhost",
  port: parseInt(new URL(redisUrl).port || "6379", 10),
  maxRetriesPerRequest: null as null,
};

export default redis;
