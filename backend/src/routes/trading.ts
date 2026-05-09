import { FastifyInstance } from "fastify";
import logger from "../config/logger";
import prisma from "../config/database";
import redis from "../config/redis";
import { connection, programIds } from "../config/solana";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { syncRecentTradesFromRpc } from "../services/rpcIndexerService";
import { TOKEN_DECIMALS } from "../constants";

// Use the correct Raydium CPMM program ID for the active cluster.
// Mainnet: CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C
// Devnet:  CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW
const RAYDIUM_CPMM_PROGRAM = new PublicKey(
  process.env.SOLANA_CLUSTER === "mainnet-beta"
    ? "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C"
    : "CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW"
);
const RAYDIUM_VAULT_AUTHORITY = PublicKey.findProgramAddressSync(
  [Buffer.from("vault_and_lp_mint_auth_seed")],
  RAYDIUM_CPMM_PROGRAM
)[0];

export async function tradingRoutes(app: FastifyInstance) {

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

      const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [latestTrade, trade24hAgo, creator] = await Promise.all([
        prisma.tradeEvent.findFirst({
          where: { creatorMint: mint },
          orderBy: { timestamp: "desc" },
        }),
        prisma.tradeEvent.findFirst({
          where: { creatorMint: mint, timestamp: { lte: cutoff24h } },
          orderBy: { timestamp: "desc" },
          select: { pricePerToken: true },
        }),
        prisma.creator.findUnique({
          where: { tokenMint: mint },
          select: { ipoPricePerShareLamports: true, status: true, offeredShares: true },
        }),
      ]);

      const isPresale = creator?.status === "IPO_ACTIVE" && !latestTrade;
      const isPresalePhase = latestTrade?.phase === "PRESALE" || isPresale;

      // For presale: compute shares sold so IPO page progress bar can be driven from WS
      let presaleSharesSold: number | null = null;
      if (isPresalePhase && latestTrade?.phase === "PRESALE") {
        const agg = await prisma.tradeEvent.aggregate({
          where: { creatorMint: mint, phase: "PRESALE", isBuy: true },
          _sum: { tokenAmount: true },
        });
        presaleSharesSold = Number(agg._sum.tokenAmount ?? 0n);
      }

      const price: Record<string, unknown> = latestTrade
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

      // Attach presale extras for WS broadcast → IPO page live feed
      if (isPresalePhase) {
        price.presaleSharesSold = presaleSharesSold;
        if (latestTrade) {
          price.lastTrade = {
            wallet: latestTrade.traderWallet,
            amount: latestTrade.tokenAmount.toString(),
            isBuy: latestTrade.isBuy,
            timestamp: latestTrade.timestamp,
          };
        }
      }

      // 24H change
      const currentPriceBn = BigInt(latestTrade?.pricePerToken ?? creator?.ipoPricePerShareLamports ?? 0);
      const price24hBn = trade24hAgo
        ? trade24hAgo.pricePerToken
        : currentPriceBn; // no older trade → 0% change
      let changePct24h = 0;
      if (price24hBn > 0n && currentPriceBn !== price24hBn) {
        changePct24h = Math.round(Number((currentPriceBn - price24hBn) * 10000n / price24hBn)) / 100;
      }
      price.changePct24h = changePct24h;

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
    const roundMin = (d: Date | null | undefined) =>
      d ? new Date(Math.floor(d.getTime() / 60_000) * 60_000) : null;
    const fromDateR = roundMin(fromDate);
    const toDateR = roundMin(toDate);
    if (fromDateR) timestampFilter.gte = fromDateR;
    if (toDateR) timestampFilter.lte = toDateR;
    const hasTimeFilter = Object.keys(timestampFilter).length > 0;
    const cacheKey = `history:${mint}:${limit}:${fromDateR?.toISOString() ?? ""}:${toDateR?.toISOString() ?? ""}`;
    const cached = await redis.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // Corrupt cache entry; fall through to DB
      }
    }

    // Fire-and-forget RPC sync so the response isn't blocked by RPC latency.
    // The 30s throttle inside syncRecentTradesFromRpc prevents duplicate work.
    // Next request (after 3s cache expires) will pick up any new trades.
    syncRecentTradesFromRpc(mint).catch((e) =>
      logger.error({ err: e }, "[History] RPC sync error")
    );

    const trades = await prisma.tradeEvent.findMany({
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

    const decimalsMultiplier = 10n ** BigInt(TOKEN_DECIMALS);
    const normalizedTrades = trades.map((t) => {
      let pricePerTokenLamports = t.pricePerToken;
      if (t.tokenAmount > 0n) {
        // tokenAmount is always stored in raw units (6 decimals) by the indexer.
        // Price per 1 human share = (solAmount * 10^decimals) / tokenAmountRaw
        pricePerTokenLamports =
          (t.solAmount * decimalsMultiplier) / t.tokenAmount;
      }
      return { ...t, pricePerToken: pricePerTokenLamports };
    });

    const result = { mint, trades: normalizedTrades, count: normalizedTrades.length };

    // Short cache (3s) so live-polling picks up new trades quickly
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
        // Resolve pool PDAs so we can label them (bonding curve / Raydium pool)
        const creator = await prisma.creator.findFirst({
          where: { tokenMint: mint },
          select: { poolStatePda: true, raydiumPoolId: true, walletAddress: true },
        });
        const poolStatePdaStr = creator?.poolStatePda ?? null;
        const raydiumPoolIdStr = creator?.raydiumPoolId ?? null;

        // Derive owner keys for Creator Treasury and Vesting Vault labeling.
        // The holder list stores the TOKEN ACCOUNT OWNER, not the ATA address.
        // - Creator Treasury owner  = creator wallet itself
        // - Vesting Vault owner     = vestingAccountPda (the PDA that controls the locked vault)
        let creatorTreasuryOwnerStr: string | null = creator?.walletAddress ?? null;
        let vestingVaultOwnerStr: string | null = null;
        let ammReserveOwnerStr: string | null = null;
        if (creator?.walletAddress) {
          try {
            const creatorWalletPk = new PublicKey(creator.walletAddress);
            const mintPk = new PublicKey(mint);
            const [vestingAccountPda] = PublicKey.findProgramAddressSync(
              [Buffer.from("vesting"), creatorWalletPk.toBuffer(), mintPk.toBuffer()],
              programIds.vesting
            );
            vestingVaultOwnerStr = vestingAccountPda.toBase58();
          } catch {
            // If VESTING_PROGRAM_ID is not set or derivation fails, skip vesting label
          }
          try {
            // AMM Reserve vault owner = TokenFactoryConfig PDA (seeds: ["tf_config"])
            // The 5% reserve is held here and released only during AMM migration
            const [tfConfigPda] = PublicKey.findProgramAddressSync(
              [Buffer.from("tf_config")],
              programIds.tokenFactory
            );
            ammReserveOwnerStr = tfConfigPda.toBase58();
          } catch {
            // Skip if token-factory program ID not configured
          }
        }

        // Many RPC providers (incl. Triton/Alchemy) disable getProgramAccounts
        // for the token programs. Instead, rely on the indexed
        // getTokenLargestAccounts endpoint and then fetch the corresponding
        // token accounts to resolve owners.
        const largest = await connection.getTokenLargestAccounts(mintPubkey);
        const nonZero = largest.value.filter((v) => v.amount !== "0");

        if (nonZero.length === 0) {
          return { mint, holders: [], totalHolders: 0 };
        }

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
            const walletStr = owner.toBase58();
            const isRaydiumVaultAuthority =
              walletStr === RAYDIUM_VAULT_AUTHORITY.toBase58();
            const isPool =
              poolStatePdaStr !== null && walletStr === poolStatePdaStr;
            const isRaydiumPool =
              raydiumPoolIdStr !== null && walletStr === raydiumPoolIdStr;
            const isCreatorTreasury =
              creatorTreasuryOwnerStr !== null && walletStr === creatorTreasuryOwnerStr;
            const isVestingVault =
              vestingVaultOwnerStr !== null && walletStr === vestingVaultOwnerStr;
            const isAmmReserve =
              ammReserveOwnerStr !== null && walletStr === ammReserveOwnerStr;
            const label = isRaydiumVaultAuthority
              ? "Raydium Pool Vault"
              : isPool
                ? "Pool (Bonding Curve)"
                : isRaydiumPool
                  ? "Raydium Pool"
                  : isVestingVault
                    ? "Vesting Vault (Creator Locked)"
                    : isCreatorTreasury
                      ? "Creator Treasury"
                      : isAmmReserve
                        ? "AMM Reserve"
                        : null;

            return {
              wallet: walletStr,
              balanceRaw: amount.toString(),
              label,
            };
          })
          .filter(
            (h): h is { wallet: string; balanceRaw: string; label: string | null } =>
              h !== null
          );

        const sorted = holdersFromLargest.sort((a, b) => {
          const na = BigInt(a.balanceRaw);
          const nb = BigInt(b.balanceRaw);
          return na > nb ? -1 : na < nb ? 1 : 0;
        });
        // RPC getTokenLargestAccounts returns at most 20; totalHolders is this count, not global
        const topHoldersCount = sorted.length;
        return {
          mint,
          holders: sorted.slice(0, 20),
          totalHolders: topHoldersCount,
        };
      } catch (err: any) {
        logger.error({ err }, "[Trading] Holders fetch error");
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
      const presaleSharesSold = Number(presaleSharesSoldRaw / BigInt(10 ** TOKEN_DECIMALS));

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

  // Portfolio stats — aggregated from TradeEvent + DividendClaim
  app.get<{ Querystring: { wallet?: string } }>(
    "/portfolio/stats",
    async (request, reply) => {
      const { wallet } = request.query;
      if (!wallet) return reply.code(400).send({ error: "wallet query param required" });

      // Use groupBy instead of findMany to avoid loading every trade row into memory
      const [buyGroups, sellGroups, actualTradeCount] = await Promise.all([
        prisma.tradeEvent.groupBy({
          by: ["creatorMint"],
          where: { traderWallet: wallet, isBuy: true },
          _sum: { tokenAmount: true, solAmount: true },
        }),
        prisma.tradeEvent.groupBy({
          by: ["creatorMint"],
          where: { traderWallet: wallet, isBuy: false },
          _sum: { tokenAmount: true, solAmount: true },
        }),
        prisma.tradeEvent.count({ where: { traderWallet: wallet } }),
      ]);

      type MintStats = {
        totalBought: bigint; totalSold: bigint;
        totalSpentLamports: bigint; totalReceivedLamports: bigint;
        totalDividendsUsdcClaimed: bigint;
      };
      const perMint = new Map<string, MintStats>();

      for (const row of buyGroups) {
        const s = perMint.get(row.creatorMint) ?? {
          totalBought: 0n, totalSold: 0n,
          totalSpentLamports: 0n, totalReceivedLamports: 0n,
          totalDividendsUsdcClaimed: 0n,
        };
        s.totalBought += row._sum.tokenAmount ?? 0n;
        s.totalSpentLamports += row._sum.solAmount ?? 0n;
        perMint.set(row.creatorMint, s);
      }

      for (const row of sellGroups) {
        const s = perMint.get(row.creatorMint) ?? {
          totalBought: 0n, totalSold: 0n,
          totalSpentLamports: 0n, totalReceivedLamports: 0n,
          totalDividendsUsdcClaimed: 0n,
        };
        s.totalSold += row._sum.tokenAmount ?? 0n;
        s.totalReceivedLamports += row._sum.solAmount ?? 0n;
        perMint.set(row.creatorMint, s);
      }

      // Aggregate claimed dividends, grouped by mint via round join
      const claims = await prisma.dividendClaim.findMany({
        where: { holderWallet: wallet, claimed: true },
        select: { claimAmountUsdc: true, round: { select: { creator: { select: { tokenMint: true } } } } },
      });
      for (const c of claims) {
        const mint = c.round.creator.tokenMint;
        if (!mint) continue;
        const s = perMint.get(mint) ?? {
          totalBought: 0n, totalSold: 0n,
          totalSpentLamports: 0n, totalReceivedLamports: 0n,
          totalDividendsUsdcClaimed: 0n,
        };
        s.totalDividendsUsdcClaimed += c.claimAmountUsdc;
        perMint.set(mint, s);
      }

      // Compute per-mint derived values and summary
      let winsCount = 0; let lossesCount = 0;
      let totalDividendsUsdcClaimed = 0n; let bestDividendMint: string | null = null;
      let bestDividendAmt = 0n;

      const result: Record<string, unknown> = {};
      // Scale factor to convert raw token units → human-readable units.
      // Matches the formula used in the trade history endpoint:
      //   pricePerTokenLamports = (solAmount * decimalsMultiplier) / tokenAmount
      const decimalsMultiplier = 10n ** BigInt(TOKEN_DECIMALS);
      for (const [mint, s] of perMint) {
        // Price per human-readable token: scale numerator to preserve precision
        const avgBuyPriceLamports = s.totalBought > 0n
          ? (s.totalSpentLamports * decimalsMultiplier) / s.totalBought
          : 0n;
        // Realized PnL only on sold portion
        const costOfSold = s.totalBought > 0n
          ? s.totalSpentLamports * s.totalSold / s.totalBought
          : 0n;
        const realizedPnlLamports = s.totalSold > 0n
          ? s.totalReceivedLamports - costOfSold
          : 0n;
        if (s.totalSold > 0n) {
          realizedPnlLamports > 0n ? winsCount++ : lossesCount++;
        }
        totalDividendsUsdcClaimed += s.totalDividendsUsdcClaimed;
        if (s.totalDividendsUsdcClaimed > bestDividendAmt) {
          bestDividendAmt = s.totalDividendsUsdcClaimed;
          bestDividendMint = mint;
        }
        result[mint] = {
          totalBought: s.totalBought.toString(),
          totalSold: s.totalSold.toString(),
          totalSpentLamports: s.totalSpentLamports.toString(),
          totalReceivedLamports: s.totalReceivedLamports.toString(),
          avgBuyPriceLamports: avgBuyPriceLamports.toString(),
          realizedPnlLamports: realizedPnlLamports.toString(),
          totalDividendsUsdcClaimed: s.totalDividendsUsdcClaimed.toString(),
        };
      }

      const totalPositions = perMint.size;
      const winRate = winsCount + lossesCount > 0
        ? Math.round((winsCount / (winsCount + lossesCount)) * 1000) / 10
        : null;

      return {
        perMint: result,
        summary: {
          totalPositions,
          totalTradeCount: actualTradeCount,
          winsCount,
          lossesCount,
          winRate,
          totalDividendsUsdcClaimed: totalDividendsUsdcClaimed.toString(),
          bestDividendMint,
        },
      };
    }
  );

  // Public investor profile — no auth required
  app.get<{ Params: { wallet: string } }>(
    "/portfolio/public/:wallet",
    async (request) => {
      const { wallet } = request.params;

      const [memberSinceRow, recentTrades, tradeCount, creatorProfile] = await Promise.all([
        prisma.tradeEvent.findFirst({
          where: { traderWallet: wallet },
          orderBy: { timestamp: "asc" },
          select: { timestamp: true },
        }),
        prisma.tradeEvent.findMany({
          where: { traderWallet: wallet },
          orderBy: { timestamp: "desc" },
          take: 15,
          select: {
            creatorMint: true,
            isBuy: true,
            tokenAmount: true,
            solAmount: true,
            pricePerToken: true,
            phase: true,
            txSignature: true,
            timestamp: true,
          },
        }),
        prisma.tradeEvent.count({ where: { traderWallet: wallet } }),
        prisma.creator.findUnique({
          where: { walletAddress: wallet },
          select: { handle: true, displayName: true, avatarUrl: true },
        }),
      ]);

      // Reuse portfolio/stats aggregation logic
      const [buyGroups, sellGroups] = await Promise.all([
        prisma.tradeEvent.groupBy({
          by: ["creatorMint"],
          where: { traderWallet: wallet, isBuy: true },
          _sum: { tokenAmount: true, solAmount: true },
        }),
        prisma.tradeEvent.groupBy({
          by: ["creatorMint"],
          where: { traderWallet: wallet, isBuy: false },
          _sum: { tokenAmount: true, solAmount: true },
        }),
      ]);

      type MintStats = {
        totalBought: bigint; totalSold: bigint;
        totalSpentLamports: bigint; totalReceivedLamports: bigint;
        totalDividendsUsdcClaimed: bigint;
      };
      const perMint = new Map<string, MintStats>();

      for (const row of buyGroups) {
        const s = perMint.get(row.creatorMint) ?? { totalBought: 0n, totalSold: 0n, totalSpentLamports: 0n, totalReceivedLamports: 0n, totalDividendsUsdcClaimed: 0n };
        s.totalBought += row._sum.tokenAmount ?? 0n;
        s.totalSpentLamports += row._sum.solAmount ?? 0n;
        perMint.set(row.creatorMint, s);
      }
      for (const row of sellGroups) {
        const s = perMint.get(row.creatorMint) ?? { totalBought: 0n, totalSold: 0n, totalSpentLamports: 0n, totalReceivedLamports: 0n, totalDividendsUsdcClaimed: 0n };
        s.totalSold += row._sum.tokenAmount ?? 0n;
        s.totalReceivedLamports += row._sum.solAmount ?? 0n;
        perMint.set(row.creatorMint, s);
      }

      const claims = await prisma.dividendClaim.findMany({
        where: { holderWallet: wallet, claimed: true },
        select: { claimAmountUsdc: true, round: { select: { creator: { select: { tokenMint: true } } } } },
      });
      for (const c of claims) {
        const mint = c.round.creator.tokenMint;
        if (!mint) continue;
        const s = perMint.get(mint) ?? { totalBought: 0n, totalSold: 0n, totalSpentLamports: 0n, totalReceivedLamports: 0n, totalDividendsUsdcClaimed: 0n };
        s.totalDividendsUsdcClaimed += c.claimAmountUsdc;
        perMint.set(mint, s);
      }

      let winsCount = 0; let lossesCount = 0;
      let totalDividendsUsdcClaimed = 0n;
      let totalVolumeLamports = 0n;
      const decimalsMultiplier = 10n ** BigInt(TOKEN_DECIMALS);

      for (const [, s] of perMint) {
        const costOfSold = s.totalBought > 0n ? s.totalSpentLamports * s.totalSold / s.totalBought : 0n;
        const realizedPnl = s.totalSold > 0n ? s.totalReceivedLamports - costOfSold : 0n;
        if (s.totalSold > 0n) { realizedPnl > 0n ? winsCount++ : lossesCount++; }
        totalDividendsUsdcClaimed += s.totalDividendsUsdcClaimed;
        totalVolumeLamports += s.totalSpentLamports + s.totalReceivedLamports;
      }

      const winRate = winsCount + lossesCount > 0
        ? Math.round((winsCount / (winsCount + lossesCount)) * 1000) / 10
        : null;

      return {
        wallet,
        memberSince: memberSinceRow?.timestamp ?? null,
        creator: creatorProfile ?? null,
        recentTrades: recentTrades.map((t) => ({
          ...t,
          tokenAmount: t.tokenAmount.toString(),
          solAmount: t.solAmount.toString(),
          pricePerToken: t.pricePerToken.toString(),
        })),
        stats: {
          totalPositions: perMint.size,
          totalTradeCount: tradeCount,
          winsCount,
          lossesCount,
          winRate,
          totalDividendsUsdcClaimed: totalDividendsUsdcClaimed.toString(),
          totalVolumeLamports: totalVolumeLamports.toString(),
        },
      };
    }
  );

  // WebSocket: Live price stream
  // Shared per-mint polling: one Redis read per mint, broadcast to all subscribers
  const WS_PING_INTERVAL_MS = 25_000;
  const WS_PONG_TIMEOUT_MS = 60_000;
  const PRICE_POLL_INTERVAL_MS = 2000;

  type WebSocketLike = { readyState: number; send: (data: string) => void; ping: () => void; terminate: () => void; on: (event: string, cb: (...args: any[]) => void) => void };
  const mintSubscribers = new Map<string, { sockets: Set<WebSocketLike>; interval: NodeJS.Timeout }>();

  /** Build price payload for a mint (same logic as GET /:mint/price, used by WS when cache is cold). */
  async function buildAndCachePricePayload(mint: string): Promise<string | null> {
    try {
      const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const [latestTrade, trade24hAgo, creator] = await Promise.all([
        prisma.tradeEvent.findFirst({ where: { creatorMint: mint }, orderBy: { timestamp: "desc" } }),
        prisma.tradeEvent.findFirst({
          where: { creatorMint: mint, timestamp: { lte: cutoff24h } },
          orderBy: { timestamp: "desc" },
          select: { pricePerToken: true },
        }),
        prisma.creator.findUnique({ where: { tokenMint: mint }, select: { ipoPricePerShareLamports: true, status: true } }),
      ]);
      const isPresalePhase = latestTrade?.phase === "PRESALE" || (creator?.status === "IPO_ACTIVE" && !latestTrade);
      let presaleSharesSold: number | null = null;
      if (isPresalePhase && latestTrade?.phase === "PRESALE") {
        const agg = await prisma.tradeEvent.aggregate({
          where: { creatorMint: mint, phase: "PRESALE", isBuy: true }, _sum: { tokenAmount: true },
        });
        presaleSharesSold = Number(agg._sum.tokenAmount ?? 0n);
      }
      const price: Record<string, unknown> = latestTrade
        ? { mint, pricePerToken: latestTrade.pricePerToken.toString(), phase: latestTrade.phase, timestamp: latestTrade.timestamp }
        : creator?.ipoPricePerShareLamports != null
          ? { mint, pricePerToken: creator.ipoPricePerShareLamports.toString(), phase: "PRESALE", timestamp: null }
          : { mint, pricePerToken: "0", phase: null, timestamp: null };
      if (isPresalePhase) {
        price.presaleSharesSold = presaleSharesSold;
        if (latestTrade) {
          price.lastTrade = { wallet: latestTrade.traderWallet, amount: latestTrade.tokenAmount.toString(), isBuy: latestTrade.isBuy, timestamp: latestTrade.timestamp };
        }
      }
      const currentPriceBn = BigInt(latestTrade?.pricePerToken ?? creator?.ipoPricePerShareLamports ?? 0);
      const price24hBn = trade24hAgo ? trade24hAgo.pricePerToken : currentPriceBn;
      let changePct24h = 0;
      if (price24hBn > 0n && currentPriceBn !== price24hBn) {
        changePct24h = Math.round(Number((currentPriceBn - price24hBn) * 10000n / price24hBn)) / 100;
      }
      price.changePct24h = changePct24h;
      const serialized = JSON.stringify(price);
      await redis.set(`price:${mint}`, serialized, "EX", 10);
      return serialized;
    } catch {
      return null;
    }
  }

  function joinMintChannel(mint: string, socket: WebSocketLike) {
    let channel = mintSubscribers.get(mint);
    if (!channel) {
      const sockets = new Set<WebSocketLike>();
      const interval = setInterval(async () => {
        const ch = mintSubscribers.get(mint);
        if (!ch || ch.sockets.size === 0) return;
        try {
          let cached = await redis.get(`price:${mint}`);
          // Cache miss → build fresh payload so WS is self-sufficient without requiring a REST hit first
          if (!cached) cached = await buildAndCachePricePayload(mint);
          if (!cached) return;
          for (const s of ch.sockets) {
            if (s.readyState === 1) s.send(cached);
          }
        } catch {
          // ignore Redis errors
        }
      }, PRICE_POLL_INTERVAL_MS);
      channel = { sockets, interval };
      mintSubscribers.set(mint, channel);
    }
    channel.sockets.add(socket);
  }

  function leaveMintChannel(mint: string, socket: WebSocketLike) {
    const channel = mintSubscribers.get(mint);
    if (!channel) return;
    channel.sockets.delete(socket);
    if (channel.sockets.size === 0) {
      clearInterval(channel.interval);
      mintSubscribers.delete(mint);
    }
  }

  app.get(
    "/ws/:mint",
    { websocket: true },
    (socket, request) => {
      const { mint } = request.params as { mint: string };
      let pingInterval: NodeJS.Timeout;
      let pongTimeout: NodeJS.Timeout | null = null;
      let lastPongAt = Date.now();

      joinMintChannel(mint, socket as any);

      function clearAll() {
        leaveMintChannel(mint, socket as any);
        if (pingInterval) clearInterval(pingInterval);
        if (pongTimeout) clearTimeout(pongTimeout);
      }

      socket.on("message", () => { });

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

  // ── Category Index Prices ────────────────────────────────────────────────
  app.get("/indices", async (_request, reply) => {
    // Return cached if fresh
    const cached = await redis.get("indices:all");
    if (cached) {
      try { return JSON.parse(cached); } catch { /* fall through */ }
    }

    try {
      // 1. All listed creators with category + mint
      const creators = await prisma.creator.findMany({
        where: { status: { in: ["LISTED", "IPO_ACTIVE"] }, tokenMint: { not: null } },
        select: { tokenMint: true, category: true, ipoPricePerShareLamports: true },
      });
      if (creators.length === 0) return reply.send({ indices: [] });

      // 2. Fetch current price per creator (from Redis cache)
      const now = Date.now();
      const cutoff24h = new Date(now - 24 * 60 * 60 * 1000);

      // Group creators by category
      const categoryMap = new Map<string, { mints: string[]; prices: bigint[]; prices24hAgo: bigint[] }>();

      for (const c of creators) {
        if (!c.tokenMint) continue;
        const cat = c.category || "Other";
        if (!categoryMap.has(cat)) categoryMap.set(cat, { mints: [], prices: [], prices24hAgo: [] });
        categoryMap.get(cat)!.mints.push(c.tokenMint);

        // Current price
        let currentPrice = 0n;
        const priceCache = await redis.get(`price:${c.tokenMint}`);
        if (priceCache) {
          try {
            const parsed = JSON.parse(priceCache);
            currentPrice = BigInt(parsed.pricePerToken || "0");
          } catch { /* ignore */ }
        }
        if (currentPrice === 0n && c.ipoPricePerShareLamports) {
          currentPrice = c.ipoPricePerShareLamports;
        }
        categoryMap.get(cat)!.prices.push(currentPrice);

        // 24h ago price: find the trade closest to 24h ago
        const trade24hAgo = await prisma.tradeEvent.findFirst({
          where: { creatorMint: c.tokenMint, timestamp: { lte: cutoff24h } },
          orderBy: { timestamp: "desc" },
          select: { pricePerToken: true },
        });
        const price24h = trade24hAgo ? trade24hAgo.pricePerToken : currentPrice;
        categoryMap.get(cat)!.prices24hAgo.push(price24h);
      }

      // 3. Calculate per-category index
      const TOTAL_SUPPLY = 1_000_000_000n;
      const indices: Array<{
        category: string;
        indexValueLamports: string;
        changePct24h: number;
        creatorCount: number;
      }> = [];

      for (const [category, data] of categoryMap) {
        if (data.prices.length === 0) continue;

        // Market-cap weighted average price
        let totalMarketCap = 0n;
        let totalMarketCap24h = 0n;
        for (let i = 0; i < data.prices.length; i++) {
          totalMarketCap += data.prices[i] * TOTAL_SUPPLY;
          totalMarketCap24h += data.prices24hAgo[i] * TOTAL_SUPPLY;
        }

        const avgMarketCap = totalMarketCap / BigInt(data.prices.length);
        const avgMarketCap24h = totalMarketCap24h / BigInt(data.prices.length);

        // Index value = average price across creators in category
        const indexValue = totalMarketCap / (TOTAL_SUPPLY * BigInt(data.prices.length));

        // 24h change percentage
        let changePct = 0;
        if (avgMarketCap24h > 0n) {
          changePct = Number((avgMarketCap - avgMarketCap24h) * 10000n / avgMarketCap24h) / 100;
        }

        indices.push({
          category,
          indexValueLamports: indexValue.toString(),
          changePct24h: Math.round(changePct * 10) / 10,
          creatorCount: data.prices.length,
        });
      }

      // Sort by creator count desc (most populated categories first)
      indices.sort((a, b) => b.creatorCount - a.creatorCount);

      const result = { indices };
      await redis.set("indices:all", JSON.stringify(result), "EX", 60);
      return result;
    } catch (err) {
      logger.error({ err }, "[Indices] Failed to compute category indices");
      return reply.code(500).send({ error: "Failed to compute indices" });
    }
  });
}
