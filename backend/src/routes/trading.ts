import { FastifyInstance } from "fastify";
import websocket from "@fastify/websocket";
import prisma from "../config/database";
import redis from "../config/redis";
import { connection } from "../config/solana";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { syncRecentTradesFromRpc } from "../services/rpcIndexerService";
import { TOKEN_DECIMALS } from "../constants";

export async function tradingRoutes(app: FastifyInstance) {
  await app.register(websocket);

  app.get<{ Params: { mint: string } }>(
    "/:mint/price",
    async (request, reply) => {
      const { mint } = request.params;
      try {
        new PublicKey(mint);
      } catch {
        return reply.code(400).send({ error: "Invalid mint address" });
      }

      const cached = await redis.get(`price:${mint}`);
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch {
          // Corrupt cache; fall through
        }
      }

      const [latestTrade, creator] = await Promise.all([
        prisma.tradeEvent.findFirst({
          where: { creatorMint: mint },
          orderBy: { timestamp: "desc" },
        }),
        prisma.creator.findUnique({
          where: { tokenMint: mint },
          select: { ipoPricePerShareLamports: true, status: true },
        }),
      ]);

      const price = latestTrade
        ? {
            mint,
            pricePerToken: latestTrade.pricePerToken.toString(),
            phase: latestTrade.phase,
            timestamp: latestTrade.timestamp,
          }
        : creator?.ipoPricePerShareLamports != null
          ? {
              mint,
              pricePerToken: creator.ipoPricePerShareLamports.toString(),
              phase: "PRESALE",
              timestamp: null,
            }
          : { mint, pricePerToken: "0", phase: null, timestamp: null };

      await redis.set(`price:${mint}`, JSON.stringify(price), "EX", 10);

      return price;
    }
  );

  app.get<{
    Params: { mint: string };
    Querystring: {
      interval?: string;
      from?: string;
      to?: string;
      limit?: string;
    };
  }>("/:mint/history", async (request, reply) => {
    const { mint } = request.params;

    try {
      new PublicKey(mint);
    } catch {
      return reply.code(400).send({ error: "Invalid mint address" });
    }

    const limitRaw = parseInt(request.query.limit ?? "200", 10);
    const limit = Number.isNaN(limitRaw) || limitRaw <= 0
      ? 200
      : Math.min(limitRaw, 1000);

    const fromStr = request.query.from;
    const toStr = request.query.to;

    const parseTimestamp = (value?: string): Date | null => {
      if (!value) return null;
      // Support both ISO strings and unix timestamps (seconds or milliseconds)
      if (/^\d+(\.\d+)?$/.test(value)) {
        const num = Number(value);
        if (!Number.isFinite(num)) return null;
        const ms = num > 1e12 ? num : num * 1000;
        const d = new Date(ms);
        return Number.isFinite(d.getTime()) ? d : null;
      }
      const d = new Date(value);
      return Number.isFinite(d.getTime()) ? d : null;
    };

    const timestampFilter: { gte?: Date; lte?: Date } = {};
    const fromDate = parseTimestamp(fromStr);
    const toDate = parseTimestamp(toStr);
    if (fromStr && !fromDate) {
      return reply.code(400).send({ error: "Invalid 'from' timestamp" });
    }
    if (toStr && !toDate) {
      return reply.code(400).send({ error: "Invalid 'to' timestamp" });
    }
    if (fromDate && toDate && fromDate > toDate) {
      return reply.code(400).send({ error: "'from' must not be after 'to'" });
    }
    if (fromDate) timestampFilter.gte = fromDate;
    if (toDate) timestampFilter.lte = toDate;
    const hasTimeFilter = Object.keys(timestampFilter).length > 0;
    const cacheKey = `history:${mint}:${limit}:${fromDate?.toISOString() ?? ""}:${toDate?.toISOString() ?? ""}`;
    const cached = await redis.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // Corrupt cache entry; fall through to DB
      }
    }

    let trades = await prisma.tradeEvent.findMany({
      where: {
        creatorMint: mint,
        ...(hasTimeFilter ? { timestamp: timestampFilter } : {}),
      },
      orderBy: { timestamp: "asc" },
      take: limit,
      select: {
        pricePerToken: true,
        tokenAmount: true,
        solAmount: true,
        isBuy: true,
        timestamp: true,
        phase: true,
        txSignature: true,
      },
    });

    // If we have no trades yet, sync once from RPC and re-read
    if (trades.length === 0) {
      await syncRecentTradesFromRpc(mint).catch((e) =>
        console.error("[History] RPC sync error:", e)
      );

      trades = await prisma.tradeEvent.findMany({
        where: {
          creatorMint: mint,
          ...(hasTimeFilter ? { timestamp: timestampFilter } : {}),
        },
        orderBy: { timestamp: "asc" },
        take: limit,
        select: {
          pricePerToken: true,
          tokenAmount: true,
          solAmount: true,
          isBuy: true,
          timestamp: true,
          phase: true,
          txSignature: true,
        },
      });
    }

    // Always output price in lamports per 1 share (for chart and recent transactions).
    // tokenAmount may be raw (6 decimals) or human (shares); handle both.
    const decimalsMultiplier = 10n ** BigInt(TOKEN_DECIMALS);
    const RAW_THRESHOLD = 10n ** 9n; // ab ~1000 Shares raw
    const normalizedTrades = trades.map((t) => {
      let pricePerTokenLamports = t.pricePerToken;
      if (t.tokenAmount > 0n) {
        if (t.tokenAmount >= RAW_THRESHOLD) {
          // tokenAmount in Raw-Einheiten (6 Decimals): Lamports/Share = (solAmount * 1e6) / tokenAmount
          pricePerTokenLamports =
            (t.solAmount * decimalsMultiplier) / t.tokenAmount;
        } else {
          // tokenAmount in Human (Shares): Lamports/Share = solAmount / tokenAmount
          pricePerTokenLamports = t.solAmount / t.tokenAmount;
        }
      }
      return { ...t, pricePerToken: pricePerTokenLamports };
    });

    const result = { mint, trades: normalizedTrades, count: normalizedTrades.length };
    
    // Kurzer Cache (3s) damit Live-Polling schnell neue Trades sieht
    const cachePayload = JSON.stringify(
      result,
      (_key, value) => (typeof value === "bigint" ? value.toString() : value)
    );
    await redis.set(cacheKey, cachePayload, "EX", 3);

    return result;
  });

  app.get<{ Params: { mint: string } }>(
    "/:mint/holders",
    async (request, reply) => {
      const { mint } = request.params;
      const TOKEN_ACCOUNT_LAYOUT = { mint: 0, owner: 32, amount: 64 };

      try {
        const mintPubkey = new PublicKey(mint);
        const memcmp = { offset: 0, bytes: mintPubkey.toBase58() };

        let accounts = await connection.getProgramAccounts(
          TOKEN_2022_PROGRAM_ID,
          { filters: [{ memcmp }] }
        );
        if (accounts.length === 0) {
          accounts = await connection.getProgramAccounts(
            TOKEN_PROGRAM_ID,
            { filters: [{ memcmp }] }
          );
        }

        // If we didn't find any accounts via getProgramAccounts, fall back to
        // getTokenLargestAccounts which many RPC providers (e.g. Helius) index
        // efficiently by mint. This improves reliability on devnet/mainnet.
        if (accounts.length === 0) {
          const largest = await connection.getTokenLargestAccounts(mintPubkey);
          const nonZero = largest.value.filter((v) => v.amount !== "0");

          if (nonZero.length > 0) {
            const accountPubkeys = nonZero.map(
              (v) => new PublicKey(v.address)
            );
            const infos = await connection.getMultipleAccountsInfo(
              accountPubkeys
            );

            const holdersFromLargest = nonZero
              .map((entry, idx) => {
                const info = infos[idx];
                if (!info || !info.data) return null;
                let data = info.data as Buffer | Uint8Array;
                if (data instanceof Uint8Array && !(data instanceof Buffer)) {
                  data = Buffer.from(data);
                }
                if (!Buffer.isBuffer(data) || data.length < 72) return null;

                const owner = new PublicKey(
                  data.slice(
                    TOKEN_ACCOUNT_LAYOUT.owner,
                    TOKEN_ACCOUNT_LAYOUT.owner + 32
                  )
                );
                const amount = BigInt(entry.amount);

                return {
                  wallet: owner.toBase58(),
                  balanceRaw: amount.toString(),
                };
              })
              .filter((h): h is { wallet: string; balanceRaw: string } => h !== null);

            const sorted = holdersFromLargest.sort((a, b) => {
              const na = BigInt(a.balanceRaw);
              const nb = BigInt(b.balanceRaw);
              return na > nb ? -1 : na < nb ? 1 : 0;
            });
            const totalHolders = sorted.length;
            return {
              mint,
              holders: sorted.slice(0, 20),
              totalHolders,
            };
          }
        }

        const holders = accounts
          .map((acc) => {
            let data = acc.account.data;
            if (typeof data === "string") data = Buffer.from(data, "base64");
            else if (data instanceof Uint8Array) data = Buffer.from(data);
            if (!Buffer.isBuffer(data) || data.length < 72) return null;
            const owner = new PublicKey(
              data.slice(
                TOKEN_ACCOUNT_LAYOUT.owner,
                TOKEN_ACCOUNT_LAYOUT.owner + 32
              )
            );
            const amount = data.readBigUInt64LE(TOKEN_ACCOUNT_LAYOUT.amount);
            if (amount === 0n) return null;
            const amountStr = amount.toString();
            return {
              wallet: owner.toBase58(),
              balanceRaw: amountStr,
            };
          })
          .filter(
            (h): h is { wallet: string; balanceRaw: string } => h !== null
          )
          .sort((a, b) => {
            const na = BigInt(a.balanceRaw);
            const nb = BigInt(b.balanceRaw);
            return na > nb ? -1 : na < nb ? 1 : 0;
          });

        const totalHolders = holders.length;
        const topHolders = holders.slice(0, 20);
        return { mint, holders: topHolders, totalHolders };
      } catch (err: any) {
        console.error("[Trading] Holders fetch error:", err?.message || err);
        return { mint, holders: [], totalHolders: 0 };
      }
    }
  );

  app.get<{ Params: { mint: string } }>(
    "/:mint/stats",
    async (request, reply) => {
      const { mint } = request.params;
      try {
        new PublicKey(mint);
      } catch {
        return reply.code(400).send({ error: "Invalid mint address" });
      }

      const [totalTrades, recentTrades, presaleAgg] = await Promise.all([
        prisma.tradeEvent.count({ where: { creatorMint: mint } }),
        prisma.tradeEvent.findMany({
          where: { creatorMint: mint },
          orderBy: { timestamp: "desc" },
          take: 100,
        }),
        prisma.tradeEvent.aggregate({
          where: {
            creatorMint: mint,
            phase: "PRESALE",
            isBuy: true,
          },
          _sum: { tokenAmount: true },
        }),
      ]);

      const volume24h = recentTrades
        .filter(
          (t) =>
            t.timestamp > new Date(Date.now() - 24 * 60 * 60 * 1000)
        )
        .reduce((sum, t) => sum + Number(t.solAmount), 0);

      const buys = recentTrades.filter((t) => t.isBuy).length;
      const sells = recentTrades.filter((t) => !t.isBuy).length;
      const presaleSharesSoldRaw = presaleAgg._sum.tokenAmount ?? 0n;
      // tokenAmount can be raw (6 decimals) or human; treat >= 1e9 as raw
      const presaleSharesSold =
        presaleSharesSoldRaw >= 1_000_000_000n
          ? Number(presaleSharesSoldRaw / 1_000_000n)
          : Number(presaleSharesSoldRaw);

      return {
        mint,
        totalTrades,
        volume24hLamports: volume24h.toString(),
        recentBuys: buys,
        recentSells: sells,
        presaleSharesSold,
      };
    }
  );

  // WebSocket: Live price stream (with ping/pong and clean teardown)
  const WS_PING_INTERVAL_MS = 25_000;
  const WS_PONG_TIMEOUT_MS = 60_000;

  app.get(
    "/ws/:mint",
    { websocket: true },
    (socket, request) => {
      const { mint } = request.params as { mint: string };
      let priceInterval: NodeJS.Timeout;
      let pingInterval: NodeJS.Timeout;
      let pongTimeout: NodeJS.Timeout | null = null;
      let lastPongAt = Date.now();

      function clearAll() {
        if (priceInterval) clearInterval(priceInterval);
        if (pingInterval) clearInterval(pingInterval);
        if (pongTimeout) clearTimeout(pongTimeout);
      }

      socket.on("message", () => {
        // Application-level messages are currently ignored; ping/pong is handled by ws frames
      });

      // Price broadcast every 2s
      priceInterval = setInterval(async () => {
        if (socket.readyState !== 1) return;
        try {
          const cached = await redis.get(`price:${mint}`);
          if (cached && socket.readyState === 1) socket.send(cached);
        } catch {
          // ignore Redis errors in WS
        }
      }, 2000);

      // Ping to keep connection alive and detect dead clients
      pingInterval = setInterval(() => {
        if (socket.readyState !== 1) return;
        socket.ping();
        if (pongTimeout) clearTimeout(pongTimeout);
        pongTimeout = setTimeout(() => {
          if (socket.readyState === 1 && Date.now() - lastPongAt > WS_PONG_TIMEOUT_MS) {
            socket.terminate();
          }
          pongTimeout = null;
        }, WS_PONG_TIMEOUT_MS);
      }, WS_PING_INTERVAL_MS);

      socket.on("pong", () => {
        lastPongAt = Date.now();
        if (pongTimeout) {
          clearTimeout(pongTimeout);
          pongTimeout = null;
        }
      });

      socket.on("close", clearAll);
      socket.on("error", clearAll);
    }
  );
}
