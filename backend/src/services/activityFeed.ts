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

// ── Whale Watch ──────────────────────────────────────────────────────────────
const WHALE_CHANNEL = "activity:whales";
const WHALE_LIST_KEY = "activity:whale_feed";
const MAX_WHALE_FEED_LEN = 100;

export const WHALE_THRESHOLD_LAMPORTS = BigInt(
    process.env.WHALE_THRESHOLD_LAMPORTS || "400000000" // 0.4 SOL default
);

export interface WhaleEvent {
    type: "WHALE_TRADE";
    traderWallet: string;
    creatorHandle: string;
    creatorAvatarUrl: string | null;
    creatorMint: string;
    isBuy: boolean;
    tokenAmount: string;    // BigInt as string
    solAmount: string;      // BigInt as string (lamports)
    pricePerToken: string;  // BigInt as string
    holdingPct: number;     // approximate % of offered supply
    timestamp: number;
    txSignature: string;
}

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

export async function publishWhaleActivity(event: WhaleEvent): Promise<void> {
    try {
        const payload = JSON.stringify(event);
        await redis.lpush(WHALE_LIST_KEY, payload);
        await redis.ltrim(WHALE_LIST_KEY, 0, MAX_WHALE_FEED_LEN - 1);
        await redis.publish(WHALE_CHANNEL, payload);
    } catch (err) {
        logger.error({ err }, "[ActivityFeed] whale publish error");
    }
}

export async function getRecentWhaleActivity(limit = 50): Promise<WhaleEvent[]> {
    try {
        const raw = await redis.lrange(WHALE_LIST_KEY, 0, limit - 1);
        return raw.map((r) => JSON.parse(r) as WhaleEvent);
    } catch (err) {
        logger.error({ err }, "[ActivityFeed] getRecentWhales error");
        return [];
    }
}

// ── Live Feed (unified) ─────────────────────────────────────────────────────
const FEED_CHANNEL = "activity:live_feed";
const FEED_LIST_KEY = "activity:live_feed_list";
const MAX_LIVE_FEED_LEN = 200;

export type FeedItemType =
    | "WHALE_TRADE"
    | "ANNOUNCEMENT"
    | "NEW_CREATOR"
    | "IPO_LAUNCHED"
    | "DIVIDEND_FUNDED"
    | "MILESTONE_HIT";

export interface FeedItem {
    id: string;
    type: FeedItemType;
    timestamp: number;
    creatorHandle: string;
    creatorAvatarUrl: string | null;
    creatorMint: string | null;
    payload: Record<string, unknown>;
}

let feedIdCounter = 0;
const INSTANCE_ID = Math.random().toString(36).slice(2, 8);

export function makeFeedId(): string {
    return `${Date.now()}-${INSTANCE_ID}-${++feedIdCounter}`;
}

export async function publishFeedItem(item: FeedItem): Promise<void> {
    try {
        const json = JSON.stringify(item);
        await redis.lpush(FEED_LIST_KEY, json);
        await redis.ltrim(FEED_LIST_KEY, 0, MAX_LIVE_FEED_LEN - 1);
        await redis.publish(FEED_CHANNEL, json);
    } catch (err) {
        logger.error({ err }, "[ActivityFeed] feed publish error");
    }
}

export async function getRecentFeed(limit = 20, cursor?: number): Promise<FeedItem[]> {
    try {
        // Read a bigger window and filter by cursor client-side (Redis list is <=200 items)
        const raw = await redis.lrange(FEED_LIST_KEY, 0, MAX_LIVE_FEED_LEN - 1);
        let items = raw.map((r) => JSON.parse(r) as FeedItem);
        if (cursor) {
            items = items.filter((i) => i.timestamp < cursor);
        }
        return items.slice(0, limit);
    } catch (err) {
        logger.error({ err }, "[ActivityFeed] getRecentFeed error");
        return [];
    }
}

// ── Milestone thresholds ────────────────────────────────────────────────────
const HOLDER_MILESTONES = [10, 25, 50, 100, 250, 500, 1000];

export function checkMilestone(prevCount: number, newCount: number): number | null {
    for (const threshold of HOLDER_MILESTONES) {
        if (prevCount < threshold && newCount >= threshold) return threshold;
    }
    return null;
}

export { CHANNEL, WHALE_CHANNEL, FEED_CHANNEL };
