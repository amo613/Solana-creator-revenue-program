import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import redis from "../config/redis";

const HELIUS_AUTH_TOKEN = process.env.HELIUS_WEBHOOK_AUTH_TOKEN;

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
      if (HELIUS_AUTH_TOKEN) {
        const authHeader = request.headers.authorization;
        if (authHeader !== `Bearer ${HELIUS_AUTH_TOKEN}`) {
          return reply.code(401).send({ error: "Unauthorized webhook request" });
        }
      }

      const events = request.body;

      if (!Array.isArray(events)) {
        return reply.code(400).send({ error: "Expected array of events" });
      }

      try {
        await processHeliusEvents(events);
      } catch (err: any) {
        request.log.error({ err }, "Failed to process Helius events batch");
      }

      return { received: events.length };
    }
  );
}

async function processHeliusEvents(events: HeliusWebhookEvent[]) {
  const transferEvents = events.filter((e) => e.tokenTransfers?.length);
  if (transferEvents.length === 0) return;

  const allMints = new Set<string>();
  const allSignatures = new Set<string>();
  for (const event of transferEvents) {
    for (const transfer of event.tokenTransfers!) {
      allMints.add(transfer.mint);
    }
    allSignatures.add(event.signature);
  }

  const [creators, existingTrades] = await Promise.all([
    prisma.creator.findMany({
      where: { tokenMint: { in: [...allMints] } },
      select: { tokenMint: true, walletAddress: true, status: true, poolStatePda: true, raydiumPoolId: true },
    }),
    prisma.tradeEvent.findMany({
      where: { txSignature: { in: [...allSignatures] } },
      select: { txSignature: true },
    }),
  ]);

  const creatorByMint = new Map(creators.map((c) => [c.tokenMint!, c]));
  const existingSigs = new Set(existingTrades.map((t) => t.txSignature));

  const toCreate: Parameters<typeof prisma.tradeEvent.create>[0]["data"][] = [];
  const priceUpdates: { mint: string; data: string }[] = [];

  for (const event of transferEvents) {
    if (existingSigs.has(event.signature)) continue;

    for (const transfer of event.tokenTransfers!) {
      const creator = creatorByMint.get(transfer.mint);
      if (!creator) continue;

      const internalAddrs = new Set([creator.walletAddress]);
      if (creator.poolStatePda) internalAddrs.add(creator.poolStatePda);
      if (creator.raydiumPoolId) internalAddrs.add(creator.raydiumPoolId);

      const isBuy = !internalAddrs.has(transfer.toUserAccount);
      const traderWallet = isBuy ? transfer.toUserAccount : transfer.fromUserAccount;

      const solTransfer = event.nativeTransfers?.find(
        (nt) =>
          nt.fromUserAccount === traderWallet ||
          nt.toUserAccount === traderWallet
      );

      toCreate.push({
        creatorMint: transfer.mint,
        traderWallet,
        isBuy,
        tokenAmount: BigInt(Math.floor(transfer.tokenAmount)),
        solAmount: BigInt(solTransfer?.amount || 0),
        pricePerToken:
          transfer.tokenAmount > 0
            ? BigInt(Math.floor((solTransfer?.amount || 0) / transfer.tokenAmount))
            : BigInt(0),
        phase: creator.status === "IPO_ACTIVE" ? "PRESALE" : "RAYDIUM",
        txSignature: event.signature,
        slot: BigInt(event.slot),
        timestamp: new Date(event.timestamp * 1000),
      });

      priceUpdates.push({
        mint: transfer.mint,
        data: JSON.stringify({
          mint: transfer.mint,
          pricePerToken:
            transfer.tokenAmount > 0
              ? Math.floor((solTransfer?.amount || 0) / transfer.tokenAmount).toString()
              : "0",
          phase: creator.status === "IPO_ACTIVE" ? "PRESALE" : "RAYDIUM",
          timestamp: new Date(event.timestamp * 1000).toISOString(),
        }),
      });
    }
  }

  if (toCreate.length > 0) {
    await prisma.$transaction(
      toCreate.map((data) =>
        prisma.tradeEvent.upsert({
          where: { txSignature: data.txSignature as string },
          create: data,
          update: {},
        })
      )
    );
  }

  const pipeline = redis.pipeline();
  for (const { mint, data } of priceUpdates) {
    pipeline.set(`price:${mint}`, data, "EX", 60);
  }
  await pipeline.exec();
}
