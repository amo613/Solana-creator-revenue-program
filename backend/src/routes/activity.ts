import { FastifyInstance } from "fastify";
import IORedis from "ioredis";
import logger from "../config/logger";
import { CHANNEL, WHALE_CHANNEL, FEED_CHANNEL, getRecentActivity, getRecentWhaleActivity, getRecentFeed } from "../services/activityFeed";

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

// Dedicated subscriber connection (ioredis subscribe mode blocks the connection)
let subscriber: IORedis | null = null;
function getSubscriber(): IORedis {
    if (!subscriber) {
        subscriber = new IORedis(redisUrl, { maxRetriesPerRequest: null });
        subscriber.on("error", (err) =>
            logger.error({ err }, "[ActivityFeed] subscriber error")
        );
    }
    return subscriber;
}

type WS = { readyState: number; send: (d: string) => void; ping: () => void; terminate: () => void; on: (e: string, cb: (...a: any[]) => void) => void };

// All connected WS clients per channel
const activityClients = new Set<WS>();
const whaleClients = new Set<WS>();
const feedClients = new Set<WS>();
let subscribed = false;

function ensureSubscribed() {
    if (subscribed) return;
    subscribed = true;
    const sub = getSubscriber();
    sub.subscribe(CHANNEL, WHALE_CHANNEL, FEED_CHANNEL, (err) => {
        if (err) logger.error({ err }, "[ActivityFeed] subscribe error");
    });
    sub.on("message", (channel: string, message: string) => {
        let targets: Set<WS>;
        if (channel === WHALE_CHANNEL) targets = whaleClients;
        else if (channel === FEED_CHANNEL) targets = feedClients;
        else targets = activityClients;
        for (const client of targets) {
            if (client.readyState === 1) {
                try { client.send(message); } catch { /* ignore */ }
            }
        }
    });
}

const WS_PING_MS = 25_000;
const WS_PONG_TIMEOUT_MS = 60_000;

export async function activityRoutes(app: FastifyInstance) {

    // REST: get recent events (for initial hydration)
    app.get("/recent", async (_req, _reply) => {
        const events = await getRecentActivity(40);
        return { events };
    });

    // WebSocket: live stream
    app.get("/ws", { websocket: true }, (socket, _request) => {
        const ws = socket as unknown as WS;
        ensureSubscribed();
        activityClients.add(ws);

        // Hydrate new client with last 20 events immediately
        getRecentActivity(20).then((events) => {
            if (ws.readyState !== 1) return;
            for (const ev of [...events].reverse()) {
                try { ws.send(JSON.stringify(ev)); } catch { /* ignore */ }
            }
        });

        let pingInterval: NodeJS.Timeout;
        let pongTimeout: NodeJS.Timeout | null = null;

        pingInterval = setInterval(() => {
            if (ws.readyState !== 1) return;
            ws.ping();
            pongTimeout = setTimeout(() => {
                if (ws.readyState === 1) ws.terminate();
            }, WS_PONG_TIMEOUT_MS);
        }, WS_PING_MS);

        ws.on("pong", () => {
            if (pongTimeout) { clearTimeout(pongTimeout); pongTimeout = null; }
        });

        const cleanup = () => {
            activityClients.delete(ws);
            clearInterval(pingInterval);
            if (pongTimeout) clearTimeout(pongTimeout);
        };

        ws.on("close", cleanup);
        ws.on("error", cleanup);
    });

    // ── Whale Watch ──────────────────────────────────────────────────────────

    // REST: recent whale trades
    app.get("/whales", async (req, _reply) => {
        const { limit } = req.query as { limit?: string };
        const parsed = Number(limit);
        const safeLimit = Math.min(Math.max(Number.isFinite(parsed) ? parsed : 50, 1), 100);
        const events = await getRecentWhaleActivity(safeLimit);
        return { events };
    });

    // WebSocket: live whale stream
    app.get("/whales/ws", { websocket: true }, (socket, _request) => {
        const ws = socket as unknown as WS;
        ensureSubscribed();
        whaleClients.add(ws);

        // Hydrate with last 20 whale events
        getRecentWhaleActivity(20).then((events) => {
            if (ws.readyState !== 1) return;
            for (const ev of [...events].reverse()) {
                try { ws.send(JSON.stringify(ev)); } catch { /* ignore */ }
            }
        });

        let pingInterval: NodeJS.Timeout;
        let pongTimeout: NodeJS.Timeout | null = null;

        pingInterval = setInterval(() => {
            if (ws.readyState !== 1) return;
            ws.ping();
            pongTimeout = setTimeout(() => {
                if (ws.readyState === 1) ws.terminate();
            }, WS_PONG_TIMEOUT_MS);
        }, WS_PING_MS);

        ws.on("pong", () => {
            if (pongTimeout) { clearTimeout(pongTimeout); pongTimeout = null; }
        });

        const cleanup = () => {
            whaleClients.delete(ws);
            clearInterval(pingInterval);
            if (pongTimeout) clearTimeout(pongTimeout);
        };

        ws.on("close", cleanup);
        ws.on("error", cleanup);
    });

    // ── Live Feed (unified) ─────────────────────────────────────────────────

    // REST: recent feed items (cursor-based pagination)
    app.get("/feed", async (req, _reply) => {
        const { limit, filter, cursor } = req.query as { limit?: string; filter?: string; cursor?: string };
        const parsedLimit = Number(limit);
        const pageSize = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : 20, 1), 50);
        const parsedCursor = cursor != null && cursor !== ""
            ? (Number.isFinite(Number(cursor)) ? Number(cursor) : undefined)
            : undefined;

        // Fetch a larger window to allow client-side type filtering without breaking pagination
        const typeMap: Record<string, string[]> = {
            whales: ["WHALE_TRADE"],
            announcements: ["ANNOUNCEMENT"],
            creators: ["NEW_CREATOR", "IPO_LAUNCHED", "MILESTONE_HIT"],
            dividends: ["DIVIDEND_FUNDED"],
        };
        const allowed = filter && filter !== "all" ? typeMap[filter] : null;

        // Over-fetch if filtering to ensure we get enough items after filter
        const fetchSize = allowed ? pageSize * 5 : pageSize;
        let items = await getRecentFeed(fetchSize, parsedCursor);
        if (allowed) items = items.filter((i) => allowed.includes(i.type));
        items = items.slice(0, pageSize);

        const nextCursor = items.length > 0 ? items[items.length - 1].timestamp : null;
        return { items, nextCursor };
    });

    // WebSocket: live feed stream
    app.get("/feed/ws", { websocket: true }, (socket, _request) => {
        const ws = socket as unknown as WS;
        ensureSubscribed();
        feedClients.add(ws);

        // Hydrate with last 30 feed items
        getRecentFeed(30).then((items) => {
            if (ws.readyState !== 1) return;
            for (const item of [...items].reverse()) {
                try { ws.send(JSON.stringify(item)); } catch { /* ignore */ }
            }
        });

        let pingInterval: NodeJS.Timeout;
        let pongTimeout: NodeJS.Timeout | null = null;

        pingInterval = setInterval(() => {
            if (ws.readyState !== 1) return;
            ws.ping();
            pongTimeout = setTimeout(() => {
                if (ws.readyState === 1) ws.terminate();
            }, WS_PONG_TIMEOUT_MS);
        }, WS_PING_MS);

        ws.on("pong", () => {
            if (pongTimeout) { clearTimeout(pongTimeout); pongTimeout = null; }
        });

        const cleanup = () => {
            feedClients.delete(ws);
            clearInterval(pingInterval);
            if (pongTimeout) clearTimeout(pongTimeout);
        };

        ws.on("close", cleanup);
        ws.on("error", cleanup);
    });
}
