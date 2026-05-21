import { Queue, Worker } from "bullmq";
import { redisConnectionOpts } from "../config/redis";
import prisma from "../config/database";
import { releaseVestingTranche, releaseCreatorFunds } from "../services/solanaService";
import logger from "../config/logger";

const QUEUE_NAME = "vesting-retry";

const queue = new Queue(QUEUE_NAME, {
  connection: redisConnectionOpts,
  defaultJobOptions: { removeOnComplete: 10, removeOnFail: 20 },
});

export const vestingRetryWorker = new Worker(
  QUEUE_NAME,
  async () => {
    const creators = await prisma.creator.findMany({
      where: {
        hasVesting: true,
        OR: [{ vestingReleaseFailed: true }, { creatorFundsReleaseFailed: true }],
      },
      include: {
        dividendRounds: {
          where: { status: "FUNDED" },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    if (creators.length === 0) return;

    logger.info(`[VestingRetry] Retrying release for ${creators.length} creator(s)`);

    for (const creator of creators) {
      const lastRound = creator.dividendRounds[0];
      if (!lastRound || !creator.vestingAccountPda || !creator.tokenMint) {
        logger.warn({ creatorId: creator.id }, "[VestingRetry] Missing vesting data, skipping");
        continue;
      }

      if (creator.vestingReleaseFailed) {
        try {
          await releaseVestingTranche({
            creatorWallet: creator.walletAddress,
            creatorMint: creator.tokenMint,
            vestingAccountPda: creator.vestingAccountPda,
            round: lastRound.quarter,
            year: lastRound.year,
          });
          await prisma.creator.update({
            where: { id: creator.id },
            data: { vestingReleaseFailed: false },
          });
          logger.info({ creatorId: creator.id }, "[VestingRetry] Vesting release succeeded");
        } catch (err) {
          logger.error({ err, creatorId: creator.id }, "[VestingRetry] Vesting release still failing");
        }
      }

      if (creator.creatorFundsReleaseFailed) {
        try {
          const trancheLamports = (creator.retainedIpoTotalLamports ?? 0n) / 4n;
          await releaseCreatorFunds({
            creatorWallet: creator.walletAddress,
            creatorMint: creator.tokenMint,
            round: lastRound.quarter,
            year: lastRound.year,
            trancheLamports,
          });
          await prisma.creator.update({
            where: { id: creator.id },
            data: { creatorFundsReleaseFailed: false },
          });
          logger.info({ creatorId: creator.id }, "[VestingRetry] Creator funds release succeeded");
        } catch (err) {
          logger.error({ err, creatorId: creator.id }, "[VestingRetry] Creator funds release still failing");
        }
      }
    }
  },
  { connection: redisConnectionOpts, concurrency: 1 }
);

export async function startVestingRetryJob(): Promise<void> {
  await queue.add(
    "retry",
    {},
    {
      repeat: { pattern: "*/30 * * * *" },
    }
  );
  logger.info("[VestingRetry] Job scheduled (every 30 min)");
}
