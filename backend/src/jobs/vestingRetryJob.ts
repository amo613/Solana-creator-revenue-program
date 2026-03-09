import { Queue, Worker } from "bullmq";
import { redisConnectionOpts } from "../config/redis";
import prisma from "../config/database";
import { releaseVestingTranche } from "../services/solanaService";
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
      where: { vestingReleaseFailed: true, hasVesting: true },
      include: {
        dividendRounds: {
          where: { status: "FUNDED" },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    if (creators.length === 0) return;

    logger.info(`[VestingRetry] Retrying vesting release for ${creators.length} creator(s)`);

    for (const creator of creators) {
      const lastRound = creator.dividendRounds[0];
      if (!lastRound || !creator.vestingAccountPda || !creator.tokenMint) {
        logger.warn({ creatorId: creator.id }, "[VestingRetry] Missing vesting data, skipping");
        continue;
      }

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
