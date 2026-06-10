// campaignMonitorJob — the marketplace heartbeat (EPIC H, ~30s, no external
// API calls; mirrors ipoMonitorJob's setInterval pattern).
//
// 1. AUTO-RELEASE (D1): APPROVED_PENDING_RELEASE milestones whose hold elapsed
//    with NO open dispute → release_milestone on-chain → APPROVED + notify.
// 2. NO-SHOW REFUND (od-a): deals past deadline+grace with unreleased funds →
//    refund the UNRELEASED remainder to the brand (paid milestones stay paid);
//    FUNDED campaigns that never got a deal past endAt → full refund.
// 3. QUEST SETTLEMENT (§6.4): ACTIVE quests past endAt → qualified winners →
//    pool ÷ winnerCount → merkle tree (leaf identical to on-chain) →
//    set_quest_winners → QuestWinner rows + claim notifications.

import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import logger from "../config/logger";
import prisma from "../config/database";
import { notify } from "../services/notificationService";
import { buildMerkleTree } from "../services/merkleService";
import {
  releaseMilestoneOnChain,
  refundOnChain,
  setQuestWinnersOnChain,
  fetchCampaignOnChain,
} from "../services/escrowService";
import { indexEscrowTransaction } from "../services/escrowIndexerService";

const INTERVAL_MS = 30_000;
const NO_SHOW_GRACE_MS = Number(process.env.NO_SHOW_GRACE_HOURS || "24") * 3600_000;
const CLAIM_WINDOW_DAYS = Number(process.env.QUEST_CLAIM_WINDOW_DAYS || "14");
const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

let timer: NodeJS.Timeout | null = null;
let running = false;

const fmtUsdc = (v: bigint) => (Number(v) / 1e6).toLocaleString();

// ── 1. auto-release after the challenge window ───────────────────────────────

async function processAutoReleases() {
  const due = await prisma.dealMilestone.findMany({
    where: { status: "APPROVED_PENDING_RELEASE", releaseEligibleAt: { lte: new Date() } },
    include: { deal: { include: { creator: true, campaign: { include: { brand: true } } } } },
    take: 10,
  });
  for (const m of due) {
    const { deal } = m;
    const campaign = deal.campaign;
    if (!campaign.escrowCampaignPda) continue;

    // release is frozen while a dispute on this deal/index is open
    const openDispute = await prisma.dispute.findFirst({
      where: {
        dealId: deal.id,
        milestoneIndex: m.index,
        status: { in: ["OPEN", "AI_REEVAL", "ADMIN_REVIEW"] },
      },
    });
    if (openDispute) continue;

    try {
      const res = await releaseMilestoneOnChain({
        campaignPda: campaign.escrowCampaignPda,
        creatorWallet: deal.creator.walletAddress,
        milestoneIndex: m.index,
      });
      if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);

      await prisma.dealMilestone.update({
        where: { id: m.id },
        data: { status: "APPROVED", releaseTx: res.sig ?? m.releaseTx },
      });

      // settle the deal when every milestone is finished
      const left = await prisma.dealMilestone.count({
        where: { dealId: deal.id, status: { notIn: ["APPROVED", "REFUNDED"] } },
      });
      if (left === 0) {
        await prisma.deal.update({ where: { id: deal.id }, data: { status: "SETTLED" } });
        await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "SETTLED" } });
        await prisma.creator.update({
          where: { id: deal.creatorId },
          data: { dealsCompleted: { increment: 1 } },
        });
      } else {
        await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "COMPLETING" } }).catch(() => null);
      }

      notify(deal.creator.walletAddress, "MARKET_MILESTONE_RELEASED", {
        dedupeKey: `mkt-rel:${m.id}`,
        payload: {
          subject: `Milestone freigegeben — ${fmtUsdc(m.amountUsdc)} USDC ausgezahlt`,
          badge: "AUSGEZAHLT",
          heading: `${fmtUsdc(m.amountUsdc)} USDC sind in deinem Wallet`,
          body: `"${m.title}" (${campaign.title}) hat das Challenge-Window ohne Einspruch passiert — der Escrow hat automatisch an dein Wallet ausgezahlt.`,
          ctaText: "Zu My Deals →",
          ctaUrl: `${FRONTEND_URL}/marketplace/my-deals`,
        },
      }).catch(() => null);

      logger.info(`[CampaignMonitor] released milestone ${m.index} of deal ${deal.id} (${res.sig ?? "already"})`);
    } catch (err) {
      logger.error({ err, milestoneId: m.id }, "[CampaignMonitor] auto-release failed");
    }
  }
}

// ── 2. no-show refunds (deadline + grace, off-chain gate per AD-6) ──────────

async function processNoShowRefunds() {
  const cutoff = new Date(Date.now() - NO_SHOW_GRACE_MS);

  // 2a. deals past deadline with unreleased milestones
  const deals = await prisma.deal.findMany({
    where: { status: "ACTIVE", deadline: { lte: cutoff } },
    include: { creator: true, milestones: true, campaign: { include: { brand: true } } },
    take: 5,
  });
  for (const deal of deals) {
    const campaign = deal.campaign;
    if (!campaign.escrowCampaignPda) continue;
    // anything not yet paid out on-chain is refundable; verify against chain truth
    const onChain = await fetchCampaignOnChain(campaign.escrowCampaignPda);
    if (!onChain) continue;
    const unreleased = onChain.totalAmount - onChain.releasedAmount;
    if (unreleased <= 0n) continue;
    // never refund while a dispute is open or a hold is pending (money may still be owed)
    const blocked = await prisma.dispute.count({
      where: { dealId: deal.id, status: { in: ["OPEN", "AI_REEVAL", "ADMIN_REVIEW"] } },
    });
    const pendingHold = deal.milestones.some((m) =>
      ["APPROVED_PENDING_RELEASE", "NEEDS_REVIEW", "VERIFYING", "TRACKING", "DISPUTED"].includes(m.status)
    );
    if (blocked > 0 || pendingHold) continue;

    try {
      const res = await refundOnChain({
        campaignPda: campaign.escrowCampaignPda,
        brandWallet: campaign.brand.walletAddress,
        amount: unreleased,
      });
      if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);
      await prisma.dealMilestone.updateMany({
        where: { dealId: deal.id, status: "PENDING" },
        data: { status: "REFUNDED" },
      });
      await prisma.deal.update({ where: { id: deal.id }, data: { status: "REFUNDED" } });
      await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "REFUNDED" } });
      await prisma.creator.update({ where: { id: deal.creatorId }, data: { dealsNoShow: { increment: 1 } } });
      logger.info(`[CampaignMonitor] no-show refund ${fmtUsdc(unreleased)} USDC → brand (deal ${deal.id})`);
    } catch (err) {
      logger.error({ err, dealId: deal.id }, "[CampaignMonitor] no-show refund failed");
    }
  }

  // 2b. FUNDED campaigns that never got a deal/participants past endAt
  const unfilled = await prisma.campaign.findMany({
    where: { status: "FUNDED", endAt: { lte: cutoff } },
    include: { brand: true, deal: true },
    take: 5,
  });
  for (const c of unfilled) {
    if (!c.escrowCampaignPda || c.deal) continue;
    const onChain = await fetchCampaignOnChain(c.escrowCampaignPda);
    if (!onChain) continue;
    const unreleased = onChain.totalAmount - onChain.releasedAmount;
    if (unreleased <= 0n) continue;
    try {
      const res = await refundOnChain({
        campaignPda: c.escrowCampaignPda,
        brandWallet: c.brand.walletAddress,
        amount: unreleased,
      });
      if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);
      await prisma.campaign.update({ where: { id: c.id }, data: { status: "REFUNDED" } });
      await prisma.application.updateMany({
        where: { campaignId: c.id, status: { in: ["SUBMITTED", "INVITED"] } },
        data: { status: "EXPIRED" },
      });
      logger.info(`[CampaignMonitor] unfilled campaign ${c.id} refunded ${fmtUsdc(unreleased)} USDC`);
    } catch (err) {
      logger.error({ err, campaignId: c.id }, "[CampaignMonitor] unfilled refund failed");
    }
  }
}

// ── 3. quest settlement ──────────────────────────────────────────────────────

async function processQuestSettlements() {
  const due = await prisma.campaign.findMany({
    where: { mode: "QUEST", status: "ACTIVE", endAt: { lte: new Date() }, merkleRoot: null },
    include: { brand: true, participations: { include: { creator: true } } },
    take: 3,
  });
  for (const c of due) {
    if (!c.escrowCampaignPda || !c.winnerCount) continue;
    try {
      // settlement re-check hook: only QUALIFIED participants count (submissions
      // were re-verified on submit; the full §6.4 re-check lands with EPIC F)
      const qualified = c.participations.filter((p) => p.status === "QUALIFIED");

      if (qualified.length === 0) {
        // nobody qualified → full pool back to the brand
        const onChain = await fetchCampaignOnChain(c.escrowCampaignPda);
        const unreleased = onChain ? onChain.totalAmount - onChain.releasedAmount : 0n;
        if (unreleased > 0n) {
          const res = await refundOnChain({
            campaignPda: c.escrowCampaignPda,
            brandWallet: c.brand.walletAddress,
            amount: unreleased,
          });
          if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);
        }
        await prisma.campaign.update({ where: { id: c.id }, data: { status: "REFUNDED" } });
        logger.info(`[CampaignMonitor] quest ${c.id}: 0 qualified → refunded`);
        continue;
      }

      // FCFS: first qualified up to winnerCount; each gets pool ÷ winnerCount
      // (fix #6: remainder for valid < winnerCount reclaims to the brand later)
      const winners = qualified
        .sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime())
        .slice(0, c.winnerCount);
      const perWinner = c.budgetUsdc / BigInt(c.winnerCount);
      const allocations = winners.map((w) => ({
        wallet: new PublicKey(w.creator.walletAddress),
        amount: new BN(perWinner.toString()),
      }));
      const tree = buildMerkleTree(allocations);
      const windowEnd = Math.floor(Date.now() / 1000) + CLAIM_WINDOW_DAYS * 86400;

      const res = await setQuestWinnersOnChain({
        campaignPda: c.escrowCampaignPda,
        merkleRootHex: tree.root.toString("hex"),
        maxTotalClaim: perWinner * BigInt(winners.length),
        maxNumNodes: BigInt(winners.length),
        claimWindowEnd: windowEnd,
      });
      if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);

      for (const w of winners) {
        const proof = tree.proofs.get(w.creator.walletAddress) ?? [];
        await prisma.questWinner.upsert({
          where: { campaignId_creatorId: { campaignId: c.id, creatorId: w.creatorId } },
          create: {
            campaignId: c.id,
            creatorId: w.creatorId,
            amountUsdc: perWinner,
            merkleProof: proof.map((p) => p.toString("hex")),
          },
          update: {},
        });
        await prisma.questParticipation.update({ where: { id: w.id }, data: { status: "WON" } });
        notify(w.creator.walletAddress, "MARKET_QUEST_CLAIMABLE", {
          dedupeKey: `mkt-quest-win:${c.id}:${w.creatorId}`,
          payload: {
            subject: `Quest gewonnen — ${fmtUsdc(perWinner)} USDC claimen`,
            badge: "GEWONNEN",
            heading: `Du hast "${c.title}" gewonnen`,
            body: `Dein Anteil von ${fmtUsdc(perWinner)} USDC ist on-chain reserviert (Merkle-Proof bereit). Claime ihn innerhalb von ${CLAIM_WINDOW_DAYS} Tagen.`,
            ctaText: "Jetzt claimen →",
            ctaUrl: `${FRONTEND_URL}/marketplace/my-deals`,
          },
        }).catch(() => null);
      }

      await prisma.campaign.update({
        where: { id: c.id },
        data: {
          status: "COMPLETING",
          merkleRoot: tree.root.toString("hex"),
          questClaimWindowEnd: new Date(windowEnd * 1000),
        },
      });
      logger.info(`[CampaignMonitor] quest ${c.id} settled: ${winners.length} winners × ${fmtUsdc(perWinner)} USDC (${res.sig ?? "already"})`);
    } catch (err) {
      logger.error({ err, campaignId: c.id }, "[CampaignMonitor] quest settlement failed");
    }
  }
}

// ──────────────────────────────────────────────────────────────────────────────

export async function runCampaignMonitorTick() {
  await processAutoReleases();
  await processNoShowRefunds();
  await processQuestSettlements();
}

export function startCampaignMonitorJob() {
  if (timer) return;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runCampaignMonitorTick();
    } catch (err) {
      logger.error({ err }, "[CampaignMonitor] tick failed");
    } finally {
      running = false;
    }
  }, INTERVAL_MS);
  logger.info(`[CampaignMonitor] started (every ${INTERVAL_MS / 1000}s)`);
}
