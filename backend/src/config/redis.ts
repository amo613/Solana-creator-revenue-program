import IORedis from "ioredis";
import logger from "./logger";

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

const redis = new IORedis(redisUrl, {
  maxRetriesPerRequest: null,
  retryStrategy(times) {
    if (times > 10) return null;
    return Math.min(times * 200, 5000);
  },
});

redis.on("error", (err) => {
  logger.error({ err }, "[Redis] Connection error");
});

redis.on("connect", () => {
  logger.info("[Redis] Connected");
});

const parsedUrl = new URL(redisUrl);
export const redisConnectionOpts = {
  host: parsedUrl.hostname || "localhost",
  port: parseInt(parsedUrl.port || "6379", 10),
  username: parsedUrl.username || undefined,
  password: parsedUrl.password || undefined,
  maxRetriesPerRequest: null as null,
};

export default redis;
