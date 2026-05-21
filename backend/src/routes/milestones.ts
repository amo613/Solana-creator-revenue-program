import { FastifyInstance } from "fastify";
import { PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import prisma from "../config/database";
import { requireWalletAuth, AuthenticatedRequest } from "../middleware/auth";
import { connection } from "../config/solana";
import { releaseMilestoneTranche } from "../services/solanaService";

const TOTAL_SUPPLY = 1_000_000_000n;
// Use the correct Raydium CPMM program ID for the active cluster.
// Mainnet: CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C
// Devnet:  CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW
const RAYDIUM_CPMM_PROGRAM = new PublicKey(
  process.env.SOLANA_CLUSTER === "mainnet-beta"
    ? "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C"
    : "CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW"
);
const raydiumVaultAuthority = PublicKey.findProgramAddressSync(
  [Buffer.from("vault_and_lp_mint_auth_seed")],
  RAYDIUM_CPMM_PROGRAM
)[0];

/** Fetch a wallet's balance for a given SPL Token-2022 mint. Returns 0n if no account. */
async function getOnChainBalance(wallet: string, mint: string): Promise<bigint> {
  try {
    const walletPk = new PublicKey(wallet);
    const mintPk = new PublicKey(mint);
    const ata = getAssociatedTokenAddressSync(mintPk, walletPk, false, TOKEN_2022_PROGRAM_ID);
    const info = await connection.getTokenAccountBalance(ata);
    return BigInt(info.value.amount);
  } catch {
    return 0n;
  }
}

/** Fetch system-account balances and compute circulating supply + 51% threshold.
 *
 * Uses the same approach as trading.ts holders endpoint:
 * getTokenLargestAccounts → getMultipleAccountsInfo → read raw owner field (bytes 32-64).
 * A token account is excluded if its OWNER matches any known system address:
 *   - creatorWallet       → Creator Treasury
 *   - vestingPda          → Vesting Vault (locked shares)
 *   - poolStatePda        → Bonding Curve pool vault (V2 AMM)
 *   - raydiumVaultAuthority → Raydium pool vault
 */
async function getCirculatingThreshold(
  mint: string,
  creatorWallet: string,
  vestingPda: string | null,
  poolStatePda: string | null = null
): Promise<{ circulatingSupply: bigint; threshold: bigint; excludedWallets: string[] }> {
  const mintPk = new PublicKey(mint);

  // Owner addresses whose token accounts are excluded from circulating supply
  const excludedOwners = new Set<string>([
    creatorWallet,
    raydiumVaultAuthority.toBase58(),
  ]);
  if (vestingPda) excludedOwners.add(vestingPda);
  if (poolStatePda) excludedOwners.add(poolStatePda);

  const excludedWalletSet = new Set<string>(excludedOwners);
  let excludedShares = 0n;
  let circulatingShares = 0n;

  try {
    // Get largest token accounts (top 20) — same as trading.ts
    const largest = await connection.getTokenLargestAccounts(mintPk);
    const nonZero = largest.value.filter((v) => v.amount !== "0");

    if (nonZero.length > 0) {
      const pubkeys = nonZero.map((v) => new PublicKey(v.address));
      const infos = await connection.getMultipleAccountsInfo(pubkeys);

      for (let i = 0; i < nonZero.length; i++) {
        const info = infos[i];
        if (!info?.data) continue;
        const data = Buffer.isBuffer(info.data) ? info.data : Buffer.from(info.data as Uint8Array);
        if (data.length < 72) continue;

        // Token account layout: mint (32 bytes) | owner (32 bytes) | amount (8 bytes LE)
        const owner = new PublicKey(data.slice(32, 64)).toBase58();
        const amount = data.readBigUInt64LE(64);

        if (excludedOwners.has(owner)) {
          excludedWalletSet.add(owner);
          excludedWalletSet.add((nonZero[i].address as any).toBase58?.() ?? String(nonZero[i].address));
          excludedShares += amount;
        } else {
          // Sum of tokens actually held by real voters (excludes withheld fees / dust)
          circulatingShares += amount;
        }
      }
    }
  } catch { /* RPC error — fall back to no exclusions, threshold stays high */ }

  // Base threshold on tokens actually in real holder hands, not total-minus-excluded.
  // Using total-minus-excluded inflates circulating supply by withheld transfer fees
  // and dust accounts outside top-20, making the threshold unreachable.
  const circulatingSupply = circulatingShares > 0n ? circulatingShares : 1n;
  const threshold = (circulatingSupply * 51n) / 100n;

  return {
    circulatingSupply,
    threshold,
    excludedWallets: Array.from(excludedWalletSet),
  };
}

/** Auto-fail milestones past deadline+1h that are ACCEPTED but not completed. */
async function autoFailExpired(milestoneIds: string[]) {
  if (milestoneIds.length === 0) return;
  const cutoff = new Date(Date.now() - 60 * 60 * 1000); // deadline + 1h
  await prisma.creatorMilestone.updateMany({
    where: {
      id: { in: milestoneIds },
      status: "ACCEPTED",
      completedAt: null,
      deadline: { lt: cutoff },
    },
    data: { status: "FAILED" },
  });
}

/** Tally YES/NO share votes for a milestone. */
async function tallyVotes(milestoneId: string) {
  const votes = await prisma.milestoneVote.findMany({ where: { milestoneId } });
  let yesShares = 0n;
  let noShares = 0n;
  for (const v of votes) {
    if (v.vote) yesShares += v.sharesAtVote;
    else noShares += v.sharesAtVote;
  }
  return { yesShares, noShares, totalVotes: votes.length };
}

export async function milestoneRoutes(app: FastifyInstance) {
  // POST /api/milestones — creator creates a milestone
  app.post(
    "/",
    { preHandler: requireWalletAuth },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { title, description, metricType, targetValue, deadline } = request.body as {
        title: string;
        description?: string;
        metricType: string;
        targetValue: number;
        deadline: string;
      };

      if (!title || !metricType || !targetValue || !deadline) {
        return reply.code(400).send({ error: "title, metricType, targetValue, deadline are required" });
      }

      const targetNum = Number(targetValue);
      if (!Number.isFinite(targetNum) || targetNum <= 0 || !Number.isInteger(targetNum)) {
        return reply.code(400).send({ error: "targetValue must be a positive integer" });
      }

      const validMetrics = ["SUBSCRIBERS", "AVG_VIEWS", "WATCH_TIME_HOURS", "REVENUE_USD"];
      if (!validMetrics.includes(metricType)) {
        return reply.code(400).send({ error: "Invalid metricType" });
      }

      const creator = await prisma.creator.findUnique({ where: { walletAddress: req.wallet } });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });

      const deadlineDate = new Date(deadline);
      if (isNaN(deadlineDate.getTime()) || deadlineDate <= new Date()) {
        return reply.code(400).send({ error: "deadline must be a future date" });
      }

      const milestone = await prisma.creatorMilestone.create({
        data: {
          creatorId: creator.id,
          title,
          description: description ?? null,
          metricType: metricType as any,
          targetValue: BigInt(Math.round(targetValue)),
          deadline: deadlineDate,
        },
      });

      return { success: true, milestone: serializeMilestone(milestone, 0n, 0n, 0, null) };
    }
  );

  // GET /api/milestones/:creatorHandle — public, list all milestones
  app.get<{ Params: { creatorHandle: string }; Querystring: { wallet?: string } }>(
    "/:creatorHandle",
    async (request, reply) => {
      const { creatorHandle } = request.params;
      const viewerWallet = request.query.wallet ?? null;

      const creator = await prisma.creator.findUnique({
        where: { handle: creatorHandle },
        select: { id: true, walletAddress: true, tokenMint: true, vestingAccountPda: true, poolStatePda: true },
      });
      if (!creator) return reply.code(404).send({ error: "Creator not found" });

      const milestones = await prisma.creatorMilestone.findMany({
        where: { creatorId: creator.id },
        include: { votes: true },
        orderBy: { createdAt: "desc" },
      });

      // Auto-fail expired accepted milestones
      await autoFailExpired(
        milestones
          .filter((m) => m.status === "ACCEPTED" && !m.completedAt)
          .map((m) => m.id)
      );

      // Re-evaluate VOTING milestones that may have hit the threshold with correct exclusion logic
      // (catches milestones that got stuck due to old threshold bug)
      const votingMilestones = milestones.filter((m) => m.status === "VOTING");
      if (votingMilestones.length > 0 && creator.tokenMint) {
        try {
          const { threshold } = await getCirculatingThreshold(
            creator.tokenMint, creator.walletAddress, creator.vestingAccountPda, creator.poolStatePda
          );
          for (const m of votingMilestones) {
            let yes = 0n; let no = 0n;
            for (const v of m.votes) { if (v.vote) yes += v.sharesAtVote; else no += v.sharesAtVote; }
            if (yes >= threshold) {
              await prisma.creatorMilestone.update({ where: { id: m.id }, data: { status: "ACCEPTED", acceptedAt: new Date() } });
            } else if (no >= threshold) {
              await prisma.creatorMilestone.update({ where: { id: m.id }, data: { status: "REJECTED" } });
            }
          }
        } catch { /* RPC error — skip re-evaluation */ }
      }

      // Re-fetch after potential updates
      const refreshed = await prisma.creatorMilestone.findMany({
        where: { creatorId: creator.id },
        include: { votes: true },
        orderBy: { createdAt: "desc" },
      });

      const result = refreshed.map((m) => {
        let yesShares = 0n;
        let noShares = 0n;
        let userVote: boolean | null = null;
        for (const v of m.votes) {
          if (v.vote) yesShares += v.sharesAtVote;
          else noShares += v.sharesAtVote;
          if (viewerWallet && v.walletAddress === viewerWallet) {
            userVote = v.vote;
          }
        }
        return serializeMilestone(m, yesShares, noShares, m.votes.length, userVote);
      });

      // Also return circulating supply so frontend can render an accurate progress bar
      let circulatingSupply = 0n;
      if (creator.tokenMint) {
        try {
          const { circulatingSupply: cs } = await getCirculatingThreshold(
            creator.tokenMint, creator.walletAddress, creator.vestingAccountPda, creator.poolStatePda
          );
          circulatingSupply = cs;
        } catch { /* use 0 — frontend will fall back */ }
      }

      return { milestones: result, circulatingSupply: circulatingSupply.toString() };
    }
  );

  // POST /api/milestones/:id/vote
  app.post<{ Params: { id: string } }>(
    "/:id/vote",
    { preHandler: requireWalletAuth },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const voterWallet: string = req.wallet!;
      const { id } = request.params;
      const { vote } = request.body as { vote: boolean };

      if (typeof vote !== "boolean") {
        return reply.code(400).send({ error: "vote must be true (YES) or false (NO)" });
      }

      const milestone = await prisma.creatorMilestone.findUnique({
        where: { id },
        include: { creator: true },
      });
      if (!milestone) return reply.code(404).send({ error: "Milestone not found" });
      if (milestone.status !== "VOTING") {
        return reply.code(409).send({ error: "Milestone is no longer open for voting" });
      }
      if (new Date() > milestone.deadline) {
        return reply.code(409).send({ error: "Voting deadline has passed" });
      }
      if (!milestone.creator.tokenMint) {
        return reply.code(400).send({ error: "Creator has no token" });
      }

      const tokenMint: string = milestone.creator.tokenMint;
      const creatorWallet: string = milestone.creator.walletAddress;

      // Get voter's on-chain balance
      const sharesAtVote = await getOnChainBalance(voterWallet, tokenMint);
      if (sharesAtVote === 0n) {
        return reply.code(403).send({ error: "You must hold shares to vote" });
      }

      // Reject votes from system accounts
      const { excludedWallets, threshold } = await getCirculatingThreshold(
        tokenMint,
        creatorWallet,
        milestone.creator.vestingAccountPda,
        milestone.creator.poolStatePda
      );
      if (excludedWallets.includes(voterWallet)) {
        return reply.code(403).send({ error: "System accounts cannot vote" });
      }

      // Atomically: upsert vote + tally + conditional status update in one transaction
      const { yesShares, noShares, newStatus } = await prisma.$transaction(async (tx) => {
        await tx.milestoneVote.upsert({
          where: { milestoneId_walletAddress: { milestoneId: id, walletAddress: voterWallet } },
          create: { milestoneId: id, walletAddress: voterWallet, vote, sharesAtVote },
          update: { vote, sharesAtVote },
        });

        const [yesAgg, noAgg] = await Promise.all([
          tx.milestoneVote.aggregate({
            where: { milestoneId: id, vote: true },
            _sum: { sharesAtVote: true },
          }),
          tx.milestoneVote.aggregate({
            where: { milestoneId: id, vote: false },
            _sum: { sharesAtVote: true },
          }),
        ]);
        const yes = yesAgg._sum.sharesAtVote ?? 0n;
        const no = noAgg._sum.sharesAtVote ?? 0n;
        let status = milestone.status;

        if (yes >= threshold) {
          const r = await tx.creatorMilestone.updateMany({
            where: { id, status: "VOTING" },
            data: { status: "ACCEPTED", acceptedAt: new Date() },
          });
          if (r.count > 0) status = "ACCEPTED";
        } else if (no >= threshold) {
          const r = await tx.creatorMilestone.updateMany({
            where: { id, status: "VOTING" },
            data: { status: "REJECTED" },
          });
          if (r.count > 0) status = "REJECTED";
        }
        return { yesShares: yes, noShares: no, newStatus: status };
      });

      const totalVotes = await prisma.milestoneVote.count({ where: { milestoneId: id } });
      const updated = await prisma.creatorMilestone.findUnique({ where: { id } });
      return {
        success: true,
        milestone: serializeMilestone(updated!, yesShares, noShares, totalVotes, vote),
        newStatus,
      };
    }
  );
}

// Admin handler registered separately in admin.ts
// Returns { vestingTx?: string; vestingError?: string }
export async function adminCompleteMilestone(
  milestoneId: string
): Promise<{ vestingTx?: string; vestingError?: string }> {
  const milestone = await prisma.creatorMilestone.findUnique({
    where: { id: milestoneId },
    include: { creator: { select: { walletAddress: true, tokenMint: true, vestingAccountPda: true } } },
  });
  if (!milestone) throw new Error("Milestone not found");
  if (milestone.status !== "ACCEPTED") throw new Error("Milestone must be ACCEPTED first");

  // Expires 1h after deadline — before that the admin can always complete
  const now = Date.now();
  const windowEnd = milestone.deadline.getTime() + 60 * 60 * 1000;
  if (now > windowEnd) throw new Error("Verification window has expired (1h after deadline)");

  // Attempt vesting BEFORE marking as COMPLETED so a vesting failure does not
  // result in a milestone that appears completed without the tranche being released.
  const creator = milestone.creator;
  if (creator.tokenMint && creator.vestingAccountPda) {
    // Milestone releases use year=0 as a dedicated namespace so they never collide
    // with dividend-funded tranches (which use the real calendar year).
    // round = total COMPLETED milestones for this creator (1-based, excludes this one until success).
    const completedCount = await prisma.creatorMilestone.count({
      where: { creatorId: milestone.creatorId, status: "COMPLETED" },
    });
    const round = completedCount + 1; // will be 1 for first, 2 for second, etc.
    const year = 0;
    try {
      const vestingTx = await releaseMilestoneTranche({
        creatorWallet: creator.walletAddress,
        creatorMint: creator.tokenMint,
        vestingAccountPda: creator.vestingAccountPda,
        round,
        year,
      });
      // Vesting succeeded — now mark as COMPLETED
      await prisma.creatorMilestone.update({
        where: { id: milestoneId },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
      return { vestingTx };
    } catch (err: any) {
      const msg: string = err?.logs?.join("\n") || err?.message || String(err);
      console.error("[Milestone] Vesting tranche release failed:", msg);
      // Status stays ACCEPTED — admin can retry
      return { vestingError: msg };
    }
  }

  // No vesting configured — mark COMPLETED directly
  await prisma.creatorMilestone.update({
    where: { id: milestoneId },
    data: { status: "COMPLETED", completedAt: new Date() },
  });
  return {};
}

function serializeMilestone(
  m: {
    id: string;
    creatorId: string;
    title: string;
    description: string | null;
    metricType: string;
    targetValue: bigint;
    deadline: Date;
    status: string;
    acceptedAt: Date | null;
    completedAt: Date | null;
    createdAt: Date;
  },
  yesShares: bigint,
  noShares: bigint,
  totalVotes: number,
  userVote: boolean | null
) {
  return {
    id: m.id,
    creatorId: m.creatorId,
    title: m.title,
    description: m.description,
    metricType: m.metricType,
    targetValue: m.targetValue.toString(),
    deadline: m.deadline.toISOString(),
    status: m.status,
    acceptedAt: m.acceptedAt?.toISOString() ?? null,
    completedAt: m.completedAt?.toISOString() ?? null,
    createdAt: m.createdAt.toISOString(),
    yesShares: yesShares.toString(),
    noShares: noShares.toString(),
    totalVotes,
    userVote,
  };
}
