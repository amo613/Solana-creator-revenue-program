import { FastifyInstance } from "fastify";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import prisma from "../config/database";
import redis from "../config/redis";
import { connection } from "../config/solana";

const LP_VAULT_SEED = Buffer.from("lp_vault_v2");
const LP_NFT_POSITION_SEED = Buffer.from("lp_pos_v2");
const POOL_STATE_SEED = Buffer.from("pool_state_v2");

function getCreatorMarketV2ProgramId(): PublicKey {
  const id = process.env.CREATOR_MARKET_V2_PROGRAM_ID;
  if (!id) throw new Error("CREATOR_MARKET_V2_PROGRAM_ID not configured");
  return new PublicKey(id);
}

function poolStatePda(mint: PublicKey, programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [POOL_STATE_SEED, mint.toBuffer()],
    programId
  )[0];
}

function lpVaultPda(poolState: PublicKey, programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [LP_VAULT_SEED, poolState.toBuffer()],
    programId
  )[0];
}

function lpNftPositionPda(nftMint: PublicKey, programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [LP_NFT_POSITION_SEED, nftMint.toBuffer()],
    programId
  )[0];
}

// Read u64 from on-chain account data at given byte offset (little-endian)
function readU64(data: Buffer, offset: number): bigint {
  if (data.length < offset + 8) return 0n;
  return data.readBigUInt64LE(offset);
}

// Read u128 from on-chain account data at given byte offset (little-endian)
function readU128(data: Buffer, offset: number): bigint {
  if (data.length < offset + 16) return 0n;
  const lo = data.readBigUInt64LE(offset);
  const hi = data.readBigUInt64LE(offset + 8);
  return lo | (hi << 64n);
}

export async function liquidityRoutes(app: FastifyInstance) {
  // GET /api/liquidity/positions?wallet=...
  // Returns all LP positions for a wallet across all creator mints
  app.get<{ Querystring: { wallet?: string; limit?: string; offset?: string } }>(
    "/positions",
    async (request, reply) => {
      const { wallet, limit = "50", offset = "0" } = request.query;
      if (!wallet) return reply.code(400).send({ error: "wallet is required" });

      const take = Math.min(parseInt(limit, 10) || 50, 100);
      const skip = parseInt(offset, 10) || 0;

      const [positions, total] = await Promise.all([
        prisma.liquidityPosition.findMany({
          where: { walletAddress: wallet },
          orderBy: { depositedAt: "desc" },
          take,
          skip,
        }),
        prisma.liquidityPosition.count({ where: { walletAddress: wallet } }),
      ]);

      // Enrich with creator handle + poolStatePda
      const mints = [...new Set(positions.map((p) => p.creatorMint))];
      const creators = await prisma.creator.findMany({
        where: { tokenMint: { in: mints } },
        select: { tokenMint: true, handle: true, poolStatePda: true },
      });
      const creatorByMint = new Map(creators.map((c) => [c.tokenMint!, c]));

      return {
        positions: positions.map((p) => {
          const c = creatorByMint.get(p.creatorMint);
          return {
            nftMint: p.nftMint,
            creatorMint: p.creatorMint,
            creatorHandle: c?.handle ?? p.creatorMint.slice(0, 8),
            poolStateAddress: c?.poolStatePda ?? null,
            solDeposited: p.solDeposited.toString(),
            lValue: p.lValue.toString(),
            fixedWeight: p.fixedWeight.toString(),
            feesClaimed: p.totalFeesClaimed.toString(),
            pendingFees: null,
            lockedUntil: p.lockedUntil?.toISOString() ?? null,
            isLocked: p.lockedUntil ? p.lockedUntil > new Date() : false,
            depositedAt: p.depositedAt.toISOString(),
          };
        }),
        total,
        limit: take,
        offset: skip,
      };
    }
  );

  // GET /api/liquidity/:mint/vault
  // Returns LP vault state for a given creator mint
  app.get<{ Params: { mint: string } }>(
    "/:mint/vault",
    async (request, reply) => {
      const { mint } = request.params;
      let mintKey: PublicKey;
      try {
        mintKey = new PublicKey(mint);
      } catch {
        return reply.code(400).send({ error: "Invalid mint address" });
      }

      const cacheKey = `lp_vault:${mint}`;
      const cached = await redis.get(cacheKey);
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch {}
      }

      try {
        const programId = getCreatorMarketV2ProgramId();
        const poolState = poolStatePda(mintKey, programId);
        const vaultPda = lpVaultPda(poolState, programId);

        const accountInfo = await connection.getAccountInfo(vaultPda);
        if (!accountInfo) {
          return reply.code(404).send({ error: "LP vault not found" });
        }

        // LpVaultState layout (after 8-byte discriminator):
        // pool_state: [u8;32] @ 8
        // next_l_value: u64  @ 40
        // total_lp_sol_deposited: u64 @ 48
        // total_lp_fees_ever: u64 @ 56
        // total_weight_in_pool: u128 @ 64
        // lp_fee_bps: u16 @ 80
        // lp_count: u32 @ 82
        // bump: u8 @ 86
        // lp_threshold_lam: u64 @ 87  (0 = default 40 SOL curve)
        const data = accountInfo.data as Buffer;
        // 0 sentinel → on-chain calc_weight falls back to the 40 SOL default.
        const DEFAULT_THRESHOLD_LAM = 40_000_000_000n;
        const rawThreshold = readU64(data, 87);
        const effectiveThreshold = rawThreshold === 0n ? DEFAULT_THRESHOLD_LAM : rawThreshold;
        const result = {
          vaultPda: vaultPda.toString(),
          poolState: poolState.toString(),
          nextLValue: readU64(data, 40).toString(),
          totalLpSolDeposited: readU64(data, 48).toString(),
          totalLpFeesEver: readU64(data, 56).toString(),
          totalWeightInPool: readU128(data, 64).toString(),
          lpFeeBps: data.length >= 82 ? data.readUInt16LE(80) : 3500,
          lpCount: data.length >= 86 ? data.readUInt32LE(82) : 0,
          lpThresholdLam: effectiveThreshold.toString(),
          lpThresholdIsDefault: rawThreshold === 0n,
        };

        await redis.set(cacheKey, JSON.stringify(result), "EX", 10);
        return result;
      } catch (err: any) {
        app.log.error(err);
        return reply.code(500).send({ error: "Failed to fetch vault data" });
      }
    }
  );

  // GET /api/liquidity/:mint/position/:nft_mint
  // Returns a single LP position by NFT mint
  app.get<{ Params: { mint: string; nft_mint: string } }>(
    "/:mint/position/:nft_mint",
    async (request, reply) => {
      const { nft_mint } = request.params;
      let nftMintKey: PublicKey;
      try {
        nftMintKey = new PublicKey(nft_mint);
      } catch {
        return reply.code(400).send({ error: "Invalid NFT mint address" });
      }

      try {
        const programId = getCreatorMarketV2ProgramId();
        const positionPda = lpNftPositionPda(nftMintKey, programId);

        // Try DB first for enriched data
        const dbRecord = await prisma.liquidityPosition.findUnique({
          where: { nftMint: nft_mint },
        });

        const accountInfo = await connection.getAccountInfo(positionPda);
        if (!accountInfo) {
          if (dbRecord) {
            // Position closed on-chain, return DB record as historical
            return { ...dbRecord, status: "closed" };
          }
          return reply.code(404).send({ error: "LP position not found" });
        }

        // LpNftPosition layout (after 8-byte discriminator):
        // nft_mint: [u8;32] @ 8
        // pool_state: [u8;32] @ 40
        // sol_amount: u64 @ 72
        // l_value: u64 @ 80
        // fixed_weight: u128 @ 88
        // reward_checkpoint: u128 @ 104
        // fees_claimed: u64 @ 120
        // locked_until: i64 @ 128
        // bump: u8 @ 136
        const data = accountInfo.data as Buffer;
        const lockedUntilTs = Number(data.readBigInt64LE(128));

        const result = {
          positionPda: positionPda.toString(),
          nftMint: nft_mint,
          solDeposited: readU64(data, 72).toString(),
          lValue: readU64(data, 80).toString(),
          fixedWeight: readU128(data, 88).toString(),
          rewardCheckpoint: readU128(data, 104).toString(),
          feesClaimed: readU64(data, 120).toString(),
          lockedUntil: new Date(lockedUntilTs * 1000).toISOString(),
          isLocked: Date.now() / 1000 < lockedUntilTs,
          status: "active",
          walletAddress: dbRecord?.walletAddress ?? null,
          depositedAt: dbRecord?.depositedAt ?? null,
        };

        return result;
      } catch (err: any) {
        app.log.error(err);
        return reply.code(500).send({ error: "Failed to fetch position" });
      }
    }
  );

  // GET /api/liquidity/:mint/positions
  // Returns all LP positions for a creator mint (from DB, optionally filtered by wallet)
  app.get<{
    Params: { mint: string };
    Querystring: { wallet?: string; limit?: string; offset?: string };
  }>("/:mint/positions", async (request, reply) => {
    const { mint } = request.params;
    const { wallet, limit = "20", offset = "0" } = request.query;

    const take = Math.min(parseInt(limit, 10) || 20, 100);
    const skip = parseInt(offset, 10) || 0;

    const where: any = { creatorMint: mint };
    if (wallet) where.walletAddress = wallet;

    const [positions, total] = await Promise.all([
      prisma.liquidityPosition.findMany({
        where,
        orderBy: { depositedAt: "desc" },
        take,
        skip,
      }),
      prisma.liquidityPosition.count({ where }),
    ]);

    return {
      positions: positions.map((p) => ({
        positionPda: p.positionPda,
        nftMint: p.nftMint,
        solDeposited: p.solDeposited.toString(),
        lValue: p.lValue.toString(),
        fixedWeight: p.fixedWeight.toString(),
        rewardCheckpoint: "0",
        feesClaimed: p.totalFeesClaimed.toString(),
        lockedUntil: p.lockedUntil?.toISOString() ?? new Date(0).toISOString(),
        isLocked: p.lockedUntil ? p.lockedUntil > new Date() : false,
        pendingFees: undefined,
        status: "active" as const,
        walletAddress: p.walletAddress,
        depositedAt: p.depositedAt.toISOString(),
      })),
      total,
      limit: take,
      offset: skip,
    };
  });

  // GET /api/liquidity/:mint/apy
  // Returns estimated LP APY based on recent fee accrual
  app.get<{ Params: { mint: string } }>(
    "/:mint/apy",
    async (request, reply) => {
      const { mint } = request.params;

      const cacheKey = `lp_apy:${mint}`;
      const cached = await redis.get(cacheKey);
      if (cached) {
        try {
          return JSON.parse(cached);
        } catch {}
      }

      // Use last 7 days of trade volume to estimate APY
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const [weeklyTrades, vault] = await Promise.all([
        prisma.tradeEvent.findMany({
          where: { creatorMint: mint, timestamp: { gte: since } },
          select: { solAmount: true },
        }),
        prisma.liquidityPosition.findFirst({
          where: { creatorMint: mint },
          select: { vaultPda: true },
        }),
      ]);

      const weeklyVolumeLamports = weeklyTrades.reduce(
        (sum, t) => sum + t.solAmount,
        0n
      );

      // LP gets 35% of fees; fee rate is from global config (default 1%)
      const feeRateBps = 100n; // 1% default
      const lpShareBps = 3500n; // 35%
      const weeklyLpFees =
        (weeklyVolumeLamports * feeRateBps * lpShareBps) / 100_000_000n;

      // Annualize
      const annualLpFees = (weeklyLpFees * 52n);

      // Get total deposited SOL from DB positions
      const deposited = await prisma.liquidityPosition.aggregate({
        where: { creatorMint: mint },
        _sum: { solDeposited: true },
      });
      const totalDeposited = deposited._sum.solDeposited ?? 0n;

      let estimatedApy = 0;
      if (totalDeposited > 0n) {
        estimatedApy = Number((annualLpFees * 10000n) / totalDeposited) / 100;
      }

      const result = {
        estimatedApyPct: estimatedApy,
        weeklyVolumeLamports: weeklyVolumeLamports.toString(),
        weeklyLpFees: weeklyLpFees.toString(),
        totalDepositedLamports: totalDeposited.toString(),
        basedOnDays: 7,
      };

      await redis.set(cacheKey, JSON.stringify(result), "EX", 60);
      return result;
    }
  );

  // POST /api/liquidity/:mint/sync
  // Sync a position from chain to DB (called after deposit/withdraw/claim on-chain)
  app.post<{
    Params: { mint: string };
    Body: { nftMint: string; walletAddress: string; action: "deposit" | "withdraw" | "claim" };
  }>("/:mint/sync", async (request, reply) => {
    const { mint } = request.params;
    const { nftMint, walletAddress, action } = request.body;

    if (!nftMint || !walletAddress || !action) {
      return reply.code(400).send({ error: "nftMint, walletAddress, and action are required" });
    }

    let nftMintKey: PublicKey;
    let mintKey: PublicKey;
    try {
      nftMintKey = new PublicKey(nftMint);
      mintKey = new PublicKey(mint);
    } catch {
      return reply.code(400).send({ error: "Invalid public key" });
    }

    try {
      const programId = getCreatorMarketV2ProgramId();
      const poolState = poolStatePda(mintKey, programId);
      const vaultPda = lpVaultPda(poolState, programId);
      const positionPda = lpNftPositionPda(nftMintKey, programId);

      if (action === "withdraw") {
        // Verify position is actually closed on-chain before removing from DB
        const stillExists = await connection.getAccountInfo(positionPda);
        if (stillExists) {
          return reply.code(400).send({ error: "Position still exists on-chain; withdraw transaction not yet confirmed" });
        }
        await prisma.liquidityPosition.deleteMany({ where: { nftMint } });
        await redis.del(`lp_vault:${mint}`, `lp_apy:${mint}`);
        return { success: true, action: "deleted" };
      }

      // Verify walletAddress actually holds the LP NFT before upsert
      let walletKey: PublicKey;
      try {
        walletKey = new PublicKey(walletAddress);
      } catch {
        return reply.code(400).send({ error: "Invalid walletAddress" });
      }
      const nftAta = getAssociatedTokenAddressSync(nftMintKey, walletKey, false, TOKEN_2022_PROGRAM_ID);
      const ataInfo = await connection.getAccountInfo(nftAta);
      if (!ataInfo || ataInfo.data.length < 72) {
        return reply.code(403).send({ error: "Wallet does not hold LP NFT" });
      }
      const nftBalance = (ataInfo.data as Buffer).readBigUInt64LE(64);
      if (nftBalance === 0n) {
        return reply.code(403).send({ error: "Wallet does not hold LP NFT" });
      }

      const accountInfo = await connection.getAccountInfo(positionPda);
      if (!accountInfo) {
        return reply.code(404).send({ error: "Position account not found on-chain" });
      }

      const data = accountInfo.data as Buffer;
      const solDeposited = readU64(data, 72);
      const lValue = readU64(data, 80);
      const fixedWeight = readU128(data, 88);
      const feesClaimed = readU64(data, 120);
      const lockedUntilTs = Number(data.readBigInt64LE(128));

      await prisma.liquidityPosition.upsert({
        where: { nftMint },
        create: {
          nftMint,
          walletAddress,
          creatorMint: mint,
          vaultPda: vaultPda.toString(),
          positionPda: positionPda.toString(),
          solDeposited,
          lValue,
          fixedWeight,
          totalFeesClaimed: feesClaimed,
          lockedUntil: new Date(lockedUntilTs * 1000),
        },
        update: {
          solDeposited,
          lValue,
          fixedWeight,
          totalFeesClaimed: feesClaimed,
          lockedUntil: new Date(lockedUntilTs * 1000),
          updatedAt: new Date(),
        },
      });

      // Bust cache
      await redis.del(`lp_vault:${mint}`, `lp_apy:${mint}`);

      // Register new LP NFT with the dedicated Helius LP webhook (fire-and-forget)
      if (action === "deposit") {
        import("../services/heliusWebhookService")
          .then(({ addLpNftToWebhook }) => addLpNftToWebhook(nftMint))
          .catch(() => {});
      }

      return { success: true, action };
    } catch (err: any) {
      app.log.error(err);
      return reply.code(500).send({ error: "Failed to sync position" });
    }
  });
}
