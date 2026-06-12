import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import redis from "../config/redis";
import { publishActivity, publishWhaleActivity, publishFeedItem, makeFeedId, WHALE_THRESHOLD_LAMPORTS } from "../services/activityFeed";
import { checkPriceAlerts } from "../services/alertService";
import { timingSafeEqual } from "crypto";

const HELIUS_AUTH_TOKEN = process.env.HELIUS_WEBHOOK_AUTH_TOKEN;

interface HeliusWebhookEvent {
  type: string;
  description: string;
  signature: string;
  slot: number;
  timestamp: number;
  fee?: number;
  feePayer?: string;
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
  accountData?: Array<{
    account: string;
    nativeBalanceChange: number;
  }>;
}

// Known burn / null destinations — NFT sent here means the position is closed
const BURN_ADDRESSES = new Set([
  "11111111111111111111111111111111",
]);

async function processLpNftEvents(events: HeliusWebhookEvent[]) {
  const transferEvents = events.filter((e) => e.tokenTransfers?.length);
  if (transferEvents.length === 0) return;

  const nftMints = new Set<string>();
  for (const event of transferEvents) {
    for (const transfer of event.tokenTransfers!) {
      nftMints.add(transfer.mint);
    }
  }

  const positions = await prisma.liquidityPosition.findMany({
    where: { nftMint: { in: [...nftMints] } },
    select: { nftMint: true, walletAddress: true },
  });
  const positionByMint = new Map(positions.map((p) => [p.nftMint, p]));

  for (const event of transferEvents) {
    for (const transfer of event.tokenTransfers!) {
      const position = positionByMint.get(transfer.mint);
      if (!position) continue;

      const to = transfer.toUserAccount;
      const isBurned = !to || BURN_ADDRESSES.has(to) || transfer.tokenAmount === 0;

      if (isBurned) {
        await prisma.liquidityPosition.deleteMany({ where: { nftMint: transfer.mint } });
      } else if (to !== position.walletAddress) {
        await prisma.liquidityPosition.update({
          where: { nftMint: transfer.mint },
          data: { walletAddress: to, updatedAt: new Date() },
        });
      }
    }
  }
}

export async function webhookRoutes(app: FastifyInstance) {
  app.post<{ Body: HeliusWebhookEvent[] }>(
    "/helius-lp",
    async (request, reply) => {
      if (HELIUS_AUTH_TOKEN) {
        const authHeader = request.headers.authorization ?? "";
        const expected = `Bearer ${HELIUS_AUTH_TOKEN}`;
        const maxLen = Math.max(authHeader.length, expected.length);
        const a = Buffer.alloc(maxLen);
        const b = Buffer.alloc(maxLen);
        Buffer.from(authHeader).copy(a);
        Buffer.from(expected).copy(b);
        const match = authHeader.length === expected.length && timingSafeEqual(a, b);
        if (!match) {
          return reply.code(401).send({ error: "Unauthorized webhook request" });
        }
      }

      const events = request.body;
      if (!Array.isArray(events)) {
        return reply.code(400).send({ error: "Expected array of events" });
      }

      try {
        await processLpNftEvents(events);
      } catch (err: any) {
        request.log.error({ err }, "Failed to process LP NFT events batch");
      }

      return { received: events.length };
    }
  );

  // Brand-escrow marketplace — DEDICATED third webhook (separate from token +
  // LP-NFT by design). One watched address: the brand-escrow program. Each tx
  // is loaded and its Anchor events are decoded into EscrowEvent rows.
  app.post<{ Body: HeliusWebhookEvent[] }>(
    "/helius-escrow",
    async (request, reply) => {
      if (HELIUS_AUTH_TOKEN) {
        const authHeader = request.headers.authorization ?? "";
        const expected = `Bearer ${HELIUS_AUTH_TOKEN}`;
        const maxLen = Math.max(authHeader.length, expected.length);
        const a = Buffer.alloc(maxLen);
        const b = Buffer.alloc(maxLen);
        Buffer.from(authHeader).copy(a);
        Buffer.from(expected).copy(b);
        const match = authHeader.length === expected.length && timingSafeEqual(a, b);
        if (!match) {
          return reply.code(401).send({ error: "Unauthorized webhook request" });
        }
      }

      const events = request.body;
      if (!Array.isArray(events)) {
        return reply.code(400).send({ error: "Expected array of events" });
      }

      try {
        const { indexEscrowTransaction } = await import("../services/escrowIndexerService");
        for (const e of events) {
          if (!e?.signature) continue;
          await indexEscrowTransaction(e.signature).catch((err) => {
            request.log.error({ err, signature: e.signature }, "Failed to index escrow tx");
          });
        }
      } catch (err: any) {
        request.log.error({ err }, "Failed to process escrow events batch");
      }

      return { received: events.length };
    }
  );

  // Telegram bot webhook (marketplace TELEGRAM_JOIN linking) — secret derived
  // from the bot token (X-Telegram-Bot-Api-Secret-Token header).
  app.post("/telegram", async (request, reply) => {
    const { telegramWebhookSecret, handleTelegramUpdate } = await import("../services/telegramService");
    const got = (request.headers["x-telegram-bot-api-secret-token"] as string) ?? "";
    if (got !== telegramWebhookSecret()) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
    try {
      await handleTelegramUpdate(request.body as any);
    } catch (err) {
      request.log.error({ err }, "telegram update failed");
    }
    return { ok: true };
  });

  app.post<{ Body: HeliusWebhookEvent[] }>(
    "/helius",
    async (request, reply) => {
      if (HELIUS_AUTH_TOKEN) {
        const authHeader = request.headers.authorization ?? "";
        const expected = `Bearer ${HELIUS_AUTH_TOKEN}`;
        // Pad both to the same max length so timingSafeEqual always runs
        // (prevents timing side-channel when attacker sends a longer header).
        const maxLen = Math.max(authHeader.length, expected.length);
        const a = Buffer.alloc(maxLen);
        const b = Buffer.alloc(maxLen);
        Buffer.from(authHeader).copy(a);
        Buffer.from(expected).copy(b);
        const match = authHeader.length === expected.length && timingSafeEqual(a, b);
        if (!match) {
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
      select: { tokenMint: true, handle: true, walletAddress: true, avatarUrl: true, offeredShares: true, status: true, poolStatePda: true, raydiumPoolId: true },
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

      // 1) Try nativeTransfers (works for system_program::transfer, i.e. buys)
      const solTransfer = event.nativeTransfers?.find(
        (nt) =>
          nt.fromUserAccount === traderWallet ||
          nt.toUserAccount === traderWallet
      );
      let solAmountRaw = solTransfer?.amount || 0;

      // 2) Fallback: accountData.nativeBalanceChange (captures direct lamport
      //    manipulation used by the AMM sell instruction)
      if (solAmountRaw === 0 && event.accountData) {
        const traderData = event.accountData.find(
          (ad) => ad.account === traderWallet
        );
        if (traderData && traderData.nativeBalanceChange !== 0) {
          const change = Math.abs(traderData.nativeBalanceChange);
          const fee = event.feePayer === traderWallet ? (event.fee || 0) : 0;
          // For buys: balanceChange = -(solSpent + fee), so |change| - fee = solSpent
          // For sells: balanceChange = +(solReceived - fee), so |change| + fee = solReceived
          solAmountRaw = isBuy ? Math.max(0, change - fee) : change + fee;
        }
      }

      toCreate.push({
        creatorMint: transfer.mint,
        traderWallet,
        isBuy,
        tokenAmount: BigInt(Math.floor(transfer.tokenAmount)),
        solAmount: BigInt(solAmountRaw),
        pricePerToken:
          transfer.tokenAmount > 0
            ? BigInt(Math.floor(solAmountRaw / transfer.tokenAmount))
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
              ? Math.floor(solAmountRaw / transfer.tokenAmount).toString()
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

    // Publish to live activity feed + whale watch
    for (const data of toCreate) {
      const creator = creatorByMint.get(data.creatorMint as string);
      const handle = creator?.handle ?? (data.creatorMint as string).slice(0, 8) + "…";
      const solAmt = Number(data.solAmount as bigint) / 1e9;
      const tokens = Number(data.tokenAmount as bigint);
      publishActivity({
        type: data.isBuy
          ? (data.phase === "PRESALE" ? "PRESALE_BUY" : "BUY")
          : "SELL",
        handle,
        label: `@${handle}`,
        detail: data.isBuy
          ? `+${tokens.toLocaleString()} shares · ${solAmt.toFixed(3)} SOL`
          : `-${tokens.toLocaleString()} shares · ${solAmt.toFixed(3)} SOL`,
        timestamp: Date.now(),
      }).catch(() => { });

      // Whale detection
      const solAmountBig = data.solAmount as bigint;
      if (solAmountBig >= WHALE_THRESHOLD_LAMPORTS) {
        const offeredShares = Number(creator?.offeredShares ?? 1_000_000_000);
        const tokenAmountBig = data.tokenAmount as bigint;
        const holdingPct = offeredShares > 0
          ? (Number(tokenAmountBig) / offeredShares) * 100
          : 0;
        const whaleTimestamp = Date.now();
        publishWhaleActivity({
          type: "WHALE_TRADE",
          traderWallet: data.traderWallet as string,
          creatorHandle: handle,
          creatorAvatarUrl: creator?.avatarUrl ?? null,
          creatorMint: data.creatorMint as string,
          isBuy: data.isBuy as boolean,
          tokenAmount: tokenAmountBig.toString(),
          solAmount: solAmountBig.toString(),
          pricePerToken: (data.pricePerToken as bigint).toString(),
          holdingPct: Math.round(holdingPct * 100) / 100,
          timestamp: whaleTimestamp,
          txSignature: data.txSignature as string,
        }).catch(() => { });

        publishFeedItem({
          id: makeFeedId(),
          type: "WHALE_TRADE",
          timestamp: whaleTimestamp,
          creatorHandle: handle,
          creatorAvatarUrl: creator?.avatarUrl ?? null,
          creatorMint: data.creatorMint as string,
          payload: {
            traderWallet: data.traderWallet as string,
            isBuy: data.isBuy as boolean,
            tokenAmount: tokenAmountBig.toString(),
            solAmount: solAmountBig.toString(),
            pricePerToken: (data.pricePerToken as bigint).toString(),
            holdingPct: Math.round(holdingPct * 100) / 100,
            txSignature: data.txSignature as string,
          },
        }).catch(() => { });
      }
    }
  }

  const pipeline = redis.pipeline();
  for (const { mint, data } of priceUpdates) {
    pipeline.set(`price:${mint}`, data, "EX", 60);
  }
  await pipeline.exec();

  // Event-based price alert check — zero latency, no polling needed
  for (const { mint, data } of priceUpdates) {
    try {
      const parsed = JSON.parse(data);
      const price = BigInt(parsed.pricePerToken ?? "0");
      if (price > 0n) {
        checkPriceAlerts(mint, price).catch(() => {});
      }
    } catch { /* ignore parse errors */ }
  }
}
