import { Queue, Worker } from "bullmq";
import logger from "../config/logger";
import redis from "../config/redis";
import { redisConnectionOpts } from "../config/redis";
import prisma from "../config/database";

const QUEUE_NAME = "price-indexer";

export const priceIndexerQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOpts });

export const priceIndexerWorker = new Worker(
  QUEUE_NAME,
  async (job) => {
    const { events } = job.data;

    for (const event of events) {
      try {
        const existing = await prisma.tradeEvent.findUnique({
          where: { txSignature: event.txSignature },
        });
        if (existing) continue;

        await prisma.tradeEvent.create({
          data: {
            creatorMint: event.creatorMint,
            traderWallet: event.traderWallet,
            isBuy: event.isBuy,
            tokenAmount: BigInt(event.tokenAmount),
            solAmount: BigInt(event.solAmount),
            pricePerToken: BigInt(event.pricePerToken),
            phase: event.phase,
            txSignature: event.txSignature,
            slot: BigInt(event.slot),
            timestamp: new Date(event.timestamp),
          },
        });

        await redis.set(
          `price:${event.creatorMint}`,
          JSON.stringify({
            mint: event.creatorMint,
            pricePerToken: event.pricePerToken,
            phase: event.phase,
            timestamp: event.timestamp,
          }),
          "EX",
          60
        );
      } catch (err: any) {
        logger.error({ err }, "[PriceIndexer] Failed");
      }
    }
  },
  { connection: redisConnectionOpts }
);

export async function indexTradeEvents(
  events: Array<{
    creatorMint: string;
    traderWallet: string;
    isBuy: boolean;
    tokenAmount: string;
    solAmount: string;
    pricePerToken: string;
    phase: "PRESALE" | "BONDING_CURVE" | "RAYDIUM";
    txSignature: string;
    slot: number;
    timestamp: string;
  }>
) {
  await priceIndexerQueue.add("index-events", { events });
}
