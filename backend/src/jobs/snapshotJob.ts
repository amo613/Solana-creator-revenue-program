import { Queue, Worker } from "bullmq";
import redis from "../config/redis";

// Quarterly: January 1, April 1, July 1, October 1, 09:00 UTC
// Cron: "0 9 1 1,4,7,10 *"

export const snapshotQueue = new Queue("snapshot", { connection: redis });

export const snapshotWorker = new Worker(
  "snapshot",
  async (job) => {
    console.log("Running quarterly snapshot job...");
    // TODO: For each creator with status LISTED:
    // 1. Take token holder snapshot via RPC
    // 2. Calculate dividend allocations
    // 3. Build Merkle tree
    // 4. Upload to IPFS (Pinata)
    // 5. Create DividendRound in DB with status SNAPSHOT_DONE
    // 6. Notify admin
  },
  { connection: redis }
);

export async function scheduleSnapshotJob() {
  await snapshotQueue.upsertJobScheduler(
    "quarterly-snapshot",
    { pattern: "0 9 1 1,4,7,10 *" },
    { name: "dividend-snapshot" }
  );
}
