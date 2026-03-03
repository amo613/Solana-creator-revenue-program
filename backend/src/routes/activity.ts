import { FastifyInstance } from "fastify";
import IORedis from "ioredis";
import logger from "../config/logger";
import { CHANNEL, getRecentActivity } from "../services/activityFeed";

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

// All connected activity WS clients
const activityClients = new Set<WS>();
let subscribed = false;

function ensureSubscribed() {
    if (subscribed) return;
    subscribed = true;
    const sub = getSubscriber();
    sub.subscribe(CHANNEL, (err) => {
        if (err) logger.error({ err }, "[ActivityFeed] subscribe error");
    });
    sub.on("message", (_channel: string, message: string) => {
        for (const client of activityClients) {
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
}
