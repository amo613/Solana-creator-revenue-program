import { Queue, Worker } from "bullmq";
import { redisConnectionOpts } from "../config/redis";
import prisma from "../config/database";
import { releaseVestingTranche, releaseCreatorFunds } from "../services/solanaService";
import { notify } from "../services/notificationService";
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
          // Date-bucket dedupeKey → max 1 mail/day per creator (NOTIFICATIONS-PRIVY-PLAN.md §4.4)
          const day = new Date().toISOString().slice(0, 10);
          notify(creator.walletAddress, "CREATOR_VESTING_FAILED", {
            dedupeKey: `vestfail:${creator.id}:${day}`,
            payload: { handle: creator.handle, displayName: creator.displayName },
          }).catch(() => {});
        }
      }

      if (creator.creatorFundsReleaseFailed) {
        const retained = creator.retainedIpoTotalLamports ?? 0n;
        // #14C: retentionTier=none → nothing was ever escrowed, so the flag is a false
        // positive (some earlier path mis-set it). Clear it without an on-chain attempt;
        // otherwise the retry would re-allocate a PDA that already exists from a prior
        // round and spam 0x0 forever.
        if (retained === 0n) {
          await prisma.creator.update({
            where: { id: creator.id },
            data: { creatorFundsReleaseFailed: false },
          });
          logger.info(
            { creatorId: creator.id },
            "[VestingRetry] Flag cleared — retainedIpoTotalLamports=0, nothing to release"
          );
        } else {
          try {
            const trancheLamports = retained / 4n;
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
