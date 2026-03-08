import redis from "../config/redis";
import logger from "../config/logger";

export type ActivityEventType =
    | "BUY"
    | "SELL"
    | "PRESALE_BUY"
    | "IPO_LAUNCHED"
    | "DIVIDEND_FUNDED"
    | "NEW_CREATOR"
    | "ANNOUNCEMENT";

export interface ActivityEvent {
    type: ActivityEventType;
    handle: string;       // creator handle or shortened mint
    label: string;        // human-readable label e.g. "@mrBeast"
    detail: string;       // e.g. "+500 shares · 0.25 SOL"
    timestamp: number;    // unix ms
    minSharesRequired?: number | null; // for ANNOUNCEMENT events: 0 or null = public
}

const CHANNEL = "activity:global";
const LIST_KEY = "activity:feed";
const MAX_FEED_LEN = 200;

export async function publishActivity(event: ActivityEvent): Promise<void> {
    try {
        const payload = JSON.stringify(event);
        // Store in capped list for late-joining WS clients
        await redis.lpush(LIST_KEY, payload);
        await redis.ltrim(LIST_KEY, 0, MAX_FEED_LEN - 1);
        // Fan-out to all WS subscribers
        await redis.publish(CHANNEL, payload);
    } catch (err) {
        logger.error({ err }, "[ActivityFeed] publish error");
    }
}

export async function getRecentActivity(limit = 40): Promise<ActivityEvent[]> {
    try {
        const raw = await redis.lrange(LIST_KEY, 0, limit - 1);
        return raw.map((r) => JSON.parse(r) as ActivityEvent);
    } catch (err) {
        logger.error({ err }, "[ActivityFeed] getRecent error");
        return [];
    }
}

export { CHANNEL };
