import { Queue, Worker } from "bullmq";
import redis from "../config/redis";

// Continuous: Helius webhook receives on-chain events
// Parses PresaleBuyEvent, TradeEvent
// Writes to TradeEvent table
// Updates Redis cache with current price (for WebSocket broadcast)

export const priceQueue = new Queue("price-indexer", { connection: redis });

export const priceWorker = new Worker(
  "price-indexer",
  async (job) => {
    const { eventType, data } = job.data;
    // TODO: Parse event data and store in DB
    // TODO: Update Redis cache: SET price:{mint} {price}
    // TODO: Broadcast via WebSocket
    console.log(`Processing ${eventType} event`);
  },
  { connection: redis }
);

// Helius webhook handler (called from a route)
export async function handleHeliusWebhook(payload: any) {
  // TODO: Parse Helius webhook payload
  // TODO: Add job to priceQueue
}
