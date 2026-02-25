import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import redis from "../config/redis";

interface HeliusWebhookEvent {
  type: string;
  description: string;
  signature: string;
  slot: number;
  timestamp: number;
  events: Record<string, any>;
  nativeTransfers?: Array<{
    fromUserAccount: string;
    toUserAccount: string;
    amount: number;
  }>;
  tokenTransfers?: Array<{
    mint: string;
    fromUserAccount: string;
    toUserAccount: string;
    tokenAmount: number;
  }>;
}

export async function webhookRoutes(app: FastifyInstance) {
  app.post<{ Body: HeliusWebhookEvent[] }>(
    "/helius",
    async (request, reply) => {
      const events = request.body;

      if (!Array.isArray(events)) {
        return reply.code(400).send({ error: "Expected array of events" });
      }

      for (const event of events) {
        try {
          await processHeliusEvent(event);
        } catch (err: any) {
          request.log.error(
            { err, signature: event.signature },
            "Failed to process Helius event"
          );
        }
      }

      return { received: events.length };
    }
  );
}

async function processHeliusEvent(event: HeliusWebhookEvent) {
  if (!event.tokenTransfers?.length) return;

  for (const transfer of event.tokenTransfers) {
    const creator = await prisma.creator.findUnique({
      where: { tokenMint: transfer.mint },
    });
    if (!creator) continue;

    const existingTrade = await prisma.tradeEvent.findUnique({
      where: { txSignature: event.signature },
    });
    if (existingTrade) continue;

    const isBuy = transfer.toUserAccount !== creator.walletAddress;
    const solTransfer = event.nativeTransfers?.find(
      (nt) =>
        nt.fromUserAccount === transfer.fromUserAccount ||
        nt.toUserAccount === transfer.fromUserAccount
    );

    await prisma.tradeEvent.create({
      data: {
        creatorMint: transfer.mint,
        traderWallet: isBuy
          ? transfer.toUserAccount
          : transfer.fromUserAccount,
        isBuy,
        tokenAmount: BigInt(Math.floor(transfer.tokenAmount)),
        solAmount: BigInt(solTransfer?.amount || 0),
        pricePerToken:
          transfer.tokenAmount > 0
            ? BigInt(
                Math.floor(
                  (solTransfer?.amount || 0) / transfer.tokenAmount
                )
              )
            : BigInt(0),
        phase: creator.status === "IPO_ACTIVE" ? "PRESALE" : "RAYDIUM",
        txSignature: event.signature,
        slot: BigInt(event.slot),
        timestamp: new Date(event.timestamp * 1000),
      },
    });

    const priceData = {
      mint: transfer.mint,
      pricePerToken:
        transfer.tokenAmount > 0
          ? Math.floor(
              (solTransfer?.amount || 0) / transfer.tokenAmount
            ).toString()
          : "0",
      phase: creator.status === "IPO_ACTIVE" ? "PRESALE" : "RAYDIUM",
      timestamp: new Date(event.timestamp * 1000).toISOString(),
    };
    await redis.set(
      `price:${transfer.mint}`,
      JSON.stringify(priceData),
      "EX",
      60
    );
  }
}
