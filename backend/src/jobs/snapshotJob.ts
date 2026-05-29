import { Queue, Worker } from "bullmq";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import logger from "../config/logger";
import { redisConnectionOpts } from "../config/redis";
import redis from "../config/redis";
import prisma from "../config/database";
import { takeHolderSnapshot } from "../services/snapshotService";
import { notify } from "../services/notificationService";
import {
  buildMerkleTree,
  calculateAllocations,
} from "../services/merkleService";
import { createDividendDistributor } from "../services/solanaService";
import axios from "axios";

const QUEUE_NAME = "dividend-snapshot";

export const snapshotQueue = new Queue(QUEUE_NAME, { connection: redisConnectionOpts });

export const snapshotWorker = new Worker(
  QUEUE_NAME,
  async (job) => {
    const { roundId, autoCreate } = job.data;

    if (autoCreate && !roundId) {
      logger.info("[SnapshotJob] Quarterly auto-create: checking for LISTED creators needing rounds");
      const now = new Date();
      const quarter = Math.ceil((now.getMonth() + 1) / 3);
      const year = now.getFullYear();
      const periodStart = new Date(year, (quarter - 1) * 3, 1);
      const periodEnd = new Date(year, quarter * 3, 0, 23, 59, 59);

      const creators = await prisma.creator.findMany({
        where: { status: "LISTED", tokenMint: { not: null } },
        select: { id: true, handle: true, walletAddress: true, displayName: true },
      });

      for (const c of creators) {
        const existing = await prisma.dividendRound.findFirst({
          where: { creatorId: c.id, quarter, year },
        });
        if (existing) {
          logger.info("[SnapshotJob] Round already exists for %s Q%d %d, skipping", c.handle, quarter, year);
          continue;
        }
        const round = await prisma.dividendRound.create({
          data: {
            creatorId: c.id,
            quarter,
            year,
            periodStart,
            periodEnd,
            status: "PENDING",
          },
        });
        logger.info("[SnapshotJob] Created round %s for %s Q%d %d — needs admin to set revenue + payout before prepare", round.id, c.handle, quarter, year);

        // Heads-up to creator: new quarterly round was auto-created. NOT "now payable" —
        // revenue + payout still need to be set before /prepare (see plan §4.4 #6).
        notify(c.walletAddress, "CREATOR_DIVIDEND_DUE", {
          dedupeKey: `divdue:${round.id}`,
          payload: { handle: c.handle, displayName: c.displayName, quarter, year },
        }).catch(() => {});
      }
      return;
    }

    const lockKey = `snapshot_lock:${roundId}`;

    logger.info(`[SnapshotJob] Processing round ${roundId}`);

    try {
      const round = await prisma.dividendRound.findUnique({
        where: { id: roundId },
        include: { creator: true },
      });

      if (!round?.creator?.tokenMint) {
        throw new Error("Round or creator token not found");
      }

      if (round.status !== "PENDING") {
        logger.info(`[SnapshotJob] Round ${roundId} is already ${round.status}, skipping`);
        return;
      }

      if (!round.totalPayoutUsdc || round.totalPayoutUsdc <= 0n) {
        throw new Error("Payout amount not set or invalid");
      }
      if (round.verifiedRevenueUsdc == null || round.verifiedRevenueUsdc < 0n) {
        throw new Error("Verified revenue not set for this round");
      }
      const payoutPct = round.payoutPct;
      if (payoutPct == null || payoutPct < 0 || payoutPct > 100) {
        throw new Error("Invalid payoutPct for this round");
      }
      if (round.quarter < 1 || round.quarter > 4) {
        throw new Error("Invalid quarter (must be 1-4)");
      }

      const creatorMint = new PublicKey(round.creator.tokenMint);

      // Raydium CPMM vault authority PDA — owns all pool token vaults
      const RAYDIUM_CPMM_DEVNET = new PublicKey("CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW");
      const raydiumVaultAuthority = PublicKey.findProgramAddressSync(
        [Buffer.from("vault_and_lp_mint_auth_seed")],
        RAYDIUM_CPMM_DEVNET
      )[0];

      const excludeWallets: PublicKey[] = [
        new PublicKey(round.creator.walletAddress), // creator treasury
        raydiumVaultAuthority,                       // Raydium pool vault (V1)
      ];

      // Exclude V2 own-AMM pool vault (owner = poolStatePda)
      if (round.creator.poolStatePda) {
        excludeWallets.push(new PublicKey(round.creator.poolStatePda));
      }

      // Also exclude vesting vault PDA if creator has vesting
      if (round.creator.vestingAccountPda) {
        excludeWallets.push(new PublicKey(round.creator.vestingAccountPda));
      }

      logger.info(
        `[SnapshotJob] Taking holder snapshot for ${round.creator.handle} (excluding ${excludeWallets.length} system accounts)...`
      );
      const holders = await takeHolderSnapshot(creatorMint, excludeWallets);

      logger.info(
        `[SnapshotJob] Found ${holders.length} holders for ${round.creator.handle}`
      );

      if (holders.length === 0) {
        throw new Error("No token holders found — cannot create dividend distribution");
      }

      const totalPayoutUsdc = new BN(round.totalPayoutUsdc.toString());
      const allocations = calculateAllocations(
        holders,
        totalPayoutUsdc,
        new Set(excludeWallets.map((w) => w.toBase58()))
      );

      logger.info(
        `[SnapshotJob] Excluded system accounts: ${excludeWallets.map((w) => w.toBase58().slice(0, 8)).join(", ")}`
      );

      if (allocations.length === 0) {
        throw new Error("No eligible allocations after excluding creator wallet");
      }

      logger.info(`[SnapshotJob] ${allocations.length} allocations calculated, building Merkle tree...`);
      const { root, proofs } = buildMerkleTree(allocations);

      for (const alloc of allocations) {
        const walletStr = alloc.wallet.toBase58();
        const proof = proofs.get(walletStr) || [];
        const holder = holders.find(
          (h) => h.wallet.toBase58() === walletStr
        );

        await prisma.dividendClaim.upsert({
          where: {
            roundId_holderWallet: {
              roundId,
              holderWallet: walletStr,
            },
          },
          update: {
            sharesHeld: BigInt(holder?.balance.toString() || "0"),
            claimAmountUsdc: BigInt(alloc.amount.toString()),
            merkleProof: proof.map((p) => p.toString("hex")),
          },
          create: {
            roundId,
            holderWallet: walletStr,
            sharesHeld: BigInt(holder?.balance.toString() || "0"),
            claimAmountUsdc: BigInt(alloc.amount.toString()),
            merkleProof: proof.map((p) => p.toString("hex")),
          },
        });
      }

      let ipfsCid: string | null = null;
      const pinataKey = process.env.PINATA_API_KEY;
      const pinataSecret = process.env.PINATA_API_SECRET;

      if (pinataKey && pinataSecret && pinataKey !== "your-pinata-api-key") {
        try {
          const treeData = {
            root: root.toString("hex"),
            allocations: allocations.map((a) => ({
              wallet: a.wallet.toBase58(),
              amount: a.amount.toString(),
            })),
          };

          const res = await axios.post(
            "https://api.pinata.cloud/pinning/pinJSONToIPFS",
            {
              pinataContent: treeData,
              pinataMetadata: {
                name: `dividend-${round.creator.handle}-Q${round.quarter}-${round.year}`,
              },
            },
            {
              headers: {
                pinata_api_key: pinataKey,
                pinata_secret_api_key: pinataSecret,
              },
            }
          );

          ipfsCid = res.data.IpfsHash;
          logger.info(`[SnapshotJob] Uploaded to IPFS: ${ipfsCid}`);
        } catch (err: any) {
          logger.error({ err }, "[SnapshotJob] IPFS upload failed (non-fatal)");
        }
      }

      logger.info(`[SnapshotJob] Creating on-chain distributor for Q${round.quarter} ${round.year}...`);
      const distributorResult = await createDividendDistributor({
        creatorMint: round.creator.tokenMint,
        creatorWallet: round.creator.walletAddress,
        round: round.quarter,
        year: round.year,
        periodStart: round.periodStart,
        periodEnd: round.periodEnd,
        verifiedRevenueUsdc: round.verifiedRevenueUsdc,
        payoutPct,
        totalPayoutUsdc: round.totalPayoutUsdc,
        maxNumNodes: allocations.length,
        merkleRootHex: root.toString("hex"),
      });

      await prisma.dividendRound.update({
        where: { id: roundId },
        data: {
          merkleRoot: root.toString("hex"),
          merkleTreeIpfsCid: ipfsCid,
          snapshotAt: new Date(),
          distributorPda: distributorResult.distributorPda,
          status: "SNAPSHOT_DONE",
        },
      });

      logger.info(
        `[SnapshotJob] Done. ${allocations.length} allocations, root: ${root.toString("hex").slice(0, 16)}..., PDA: ${distributorResult.distributorPda}`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`[SnapshotJob] FAILED for round ${roundId}: ${msg}`);

      // Release the lock so user can retry
      try {
        await redis.del(lockKey);
      } catch {
        // ignore Redis cleanup errors
      }

      throw err;
    } finally {
      // Always release the lock when the job finishes (success or failure)
      try {
        await redis.del(lockKey);
      } catch {
        // ignore
      }
    }
  },
  {
    connection: redisConnectionOpts,
    concurrency: 1,
  }
);

// Quarterly: 1st of Jan, Apr, Jul, Oct at 09:00 UTC
export async function scheduleSnapshotJob() {
  await snapshotQueue.add("quarterly-snapshot", { autoCreate: true }, {
    repeat: { pattern: "0 9 1 1,4,7,10 *" },
  });
  logger.info("[SnapshotJob] Scheduled quarterly");
}

// Manual trigger for a specific round
export async function triggerSnapshot(roundId: string) {
  await snapshotQueue.add("manual-snapshot", { roundId });
}
