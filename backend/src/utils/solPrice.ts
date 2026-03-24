import WebSocket from "ws";
import redis from "../config/redis";
import logger from "../config/logger";

const POLYMARKET_WS_URL = "wss://ws-live-data.polymarket.com";
const CACHE_KEY = "sol_price_usd";
const CACHE_TTL_SECONDS = 120;
const PING_INTERVAL_MS = 5_000;

let wsStarted = false;

/** Start a persistent Polymarket WebSocket that pushes SOL/USD into Redis. */
export function startSolPriceWs(): void {
  if (wsStarted) return;
  wsStarted = true;

  function connect() {
    const ws = new WebSocket(POLYMARKET_WS_URL);
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    ws.on("open", () => {
      logger.info("[SolPrice] Polymarket WS connected");
      ws.send(JSON.stringify({
        action: "subscribe",
        subscriptions: [{
          topic: "crypto_prices",
          type: "update",
          filters: JSON.stringify({ symbol: "solusdt" }),
        }],
      }));
      pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.ping();
      }, PING_INTERVAL_MS);
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        // Live update: { topic, payload: { symbol, value } }
        if (msg.payload?.symbol === "solusdt" && typeof msg.payload.value === "number") {
          redis.set(CACHE_KEY, String(msg.payload.value), "EX", CACHE_TTL_SECONDS).catch(() => {});
          return;
        }
        // Initial bulk: { payload: { data: [{ value }] } }
        if (msg.payload?.data && Array.isArray(msg.payload.data)) {
          const last = msg.payload.data[msg.payload.data.length - 1];
          if (last && typeof last.value === "number" && last.value > 0) {
            redis.set(CACHE_KEY, String(last.value), "EX", CACHE_TTL_SECONDS).catch(() => {});
          }
        }
      } catch { /* ignore non-JSON */ }
    });

    ws.on("close", () => {
      if (pingTimer) clearInterval(pingTimer);
      logger.warn("[SolPrice] Polymarket WS closed, reconnecting in 5s");
      setTimeout(connect, 5000);
    });

    ws.on("error", (err) => {
      logger.error({ err }, "[SolPrice] Polymarket WS error");
      ws.close();
    });
  }

  connect();
}

/** Get SOL/USD price from Redis (fed by Polymarket WS). Returns null if no price available. */
export async function getSolPriceUsd(): Promise<number | null> {
  const cached = await redis.get(CACHE_KEY);
  if (cached) {
    const val = parseFloat(cached);
    if (Number.isFinite(val) && val > 0) return val;
  }
  return null;
}
