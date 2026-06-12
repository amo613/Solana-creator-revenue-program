// campaignMonitorJob — the marketplace heartbeat (EPIC H, ~30s, no external
// API calls; mirrors ipoMonitorJob's setInterval pattern).
//
// 1. AUTO-RELEASE (D1): APPROVED_PENDING_RELEASE milestones whose hold elapsed
//    with NO open dispute AND a confirmed x402-C′ anchor (verifyTx) →
//    release_milestone on-chain → APPROVED + notify.
// 2. NO-SHOW REFUND (od-a): deals past deadline+grace with unreleased funds →
//    refund the UNRELEASED remainder to the brand (paid milestones stay paid);
//    FUNDED campaigns that never got a deal past endAt → full refund.
// 3. QUEST ROLLING (Direktive 4): rollQuestWinners = on-qualify settle (called
//    from verificationService) + per-tick safety net; quests past endAt with
//    ZERO winners → full refund. Winners claim the moment they qualify.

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

    // x402 C′ gate (§21.3): never release without the on-chain verification anchor.
    // verifyDealMilestone only writes verifyTx when the checked values passed, so a
    // missing anchor = "values didn't match" = funds stay withheld.
    if (!(m.verifyVerdict as any)?.verifyTx) {
      logger.warn(`[CampaignMonitor] milestone ${m.id} due but no verifyTx anchor — withholding`);
      continue;
    }

    // release is frozen while a dispute on this deal/index is open
    const openDispute = await prisma.dispute.findFirst({
      where: {
        dealId: deal.id,
        milestoneIndex: m.index,
        status: { in: ["OPEN", "ADMIN_REVIEW"] },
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
      where: { dealId: deal.id, status: { in: ["OPEN", "ADMIN_REVIEW"] } },
    });
    const pendingHold = deal.milestones.some((m) =>
      ["APPROVED_PENDING_RELEASE", "VERIFYING", "TRACKING", "DISPUTED"].includes(m.status)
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

// ── 3. quest ROLLING settlement (Dopamyn model — user directive 2026-06-11) ──
// The moment a participant QUALIFIES, the backend rebuilds the winner merkle
// tree (ALL winners so far), updates root+caps on-chain and refreshes every
// stored proof → the new winner can claim IMMEDIATELY. No waiting for quest
// end. Called on-qualify (verificationService) + every tick as a safety net.

export async function rollQuestWinners(campaignId: string): Promise<void> {
  const c = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: {
      brand: true,
      winners: true,
      participations: { include: { creator: true }, orderBy: { updatedAt: "asc" } },
    },
  });
  if (!c || c.mode !== "QUEST" || !c.escrowCampaignPda || !c.winnerCount) return;
  if (!["FUNDED", "ACTIVE", "COMPLETING"].includes(c.status)) return;

  const perWinner = c.budgetUsdc / BigInt(c.winnerCount);
  const existingIds = new Set(c.winners.map((w) => w.creatorId));
  // FCFS: existing winners keep their slot; fill the rest with new QUALIFIED
  const newcomers = c.participations
    .filter((p) => p.status === "QUALIFIED" && !existingIds.has(p.creatorId))
    .slice(0, Math.max(0, c.winnerCount - existingIds.size));
  if (newcomers.length === 0) return;

  // need wallets for every winner (existing + new)
  const winnerCreators = await prisma.creator.findMany({
    where: { id: { in: [...existingIds, ...newcomers.map((p) => p.creatorId)] } },
    select: { id: true, walletAddress: true },
  });
  const walletById = new Map(winnerCreators.map((x) => [x.id, x.walletAddress]));
  const winnerIds = [...existingIds, ...newcomers.map((p) => p.creatorId)];

  const allocations = winnerIds.map((id) => ({
    wallet: new PublicKey(walletById.get(id)!),
    amount: new BN(perWinner.toString()),
  }));
  const tree = buildMerkleTree(allocations);
  const windowBase = c.endAt && c.endAt.getTime() > Date.now() ? c.endAt.getTime() : Date.now();
  const windowEnd = Math.floor(windowBase / 1000) + CLAIM_WINDOW_DAYS * 86400;

  const res = await setQuestWinnersOnChain({
    campaignPda: c.escrowCampaignPda,
    merkleRootHex: tree.root.toString("hex"),
    maxTotalClaim: perWinner * BigInt(winnerIds.length),
    maxNumNodes: BigInt(winnerIds.length),
    claimWindowEnd: windowEnd,
  });
  if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);

  // refresh proofs for ALL winners (the tree changed) + create rows for new ones
  for (const id of winnerIds) {
    const wallet = walletById.get(id)!;
    const proof = (tree.proofs.get(wallet) ?? []).map((p) => p.toString("hex"));
    await prisma.questWinner.upsert({
      where: { campaignId_creatorId: { campaignId: c.id, creatorId: id } },
      create: { campaignId: c.id, creatorId: id, amountUsdc: perWinner, merkleProof: proof },
      update: { merkleProof: proof },
    });
  }
  await prisma.questParticipation.updateMany({
    where: { campaignId: c.id, creatorId: { in: newcomers.map((p) => p.creatorId) } },
    data: { status: "WON" },
  });

  const full = winnerIds.length >= c.winnerCount;
  await prisma.campaign.update({
    where: { id: c.id },
    data: {
      merkleRoot: tree.root.toString("hex"),
      questClaimWindowEnd: new Date(windowEnd * 1000),
      status: full ? "COMPLETING" : c.status === "FUNDED" ? "ACTIVE" : c.status,
    },
  });

  for (const p of newcomers) {
    notify(p.creator.walletAddress, "MARKET_QUEST_CLAIMABLE", {
      dedupeKey: `mkt-quest-win:${c.id}:${p.creatorId}`,
      payload: {
        subject: `Quest geschafft — ${fmtUsdc(perWinner)} USDC SOFORT claimbar`,
        badge: "GEWONNEN",
        heading: `Du hast "${c.title}" abgeschlossen`,
        body: `Alle Tasks verifiziert. Dein Anteil von ${fmtUsdc(perWinner)} USDC ist on-chain reserviert — claime ihn JETZT in My Deals (kein Warten auf Quest-Ende).`,
        ctaText: "Jetzt claimen →",
        ctaUrl: `${FRONTEND_URL}/marketplace/my-deals`,
      },
    }).catch(() => null);
  }
  logger.info(`[CampaignMonitor] quest ${c.id} rolled: +${newcomers.length} winner(s), ${winnerIds.length}/${c.winnerCount} total (${res.sig ?? "?"})`);
}

async function processQuestEndings() {
  // safety-net roll for anything missed on-qualify
  const rolling = await prisma.campaign.findMany({
    where: { mode: "QUEST", status: { in: ["ACTIVE", "COMPLETING"] }, participations: { some: { status: "QUALIFIED" } } },
    select: { id: true },
    take: 5,
  });
  for (const r of rolling) {
    await rollQuestWinners(r.id).catch((err) => logger.error({ err, campaignId: r.id }, "[CampaignMonitor] roll failed"));
  }

  // past endAt with ZERO winners → full refund to the brand
  const ended = await prisma.campaign.findMany({
    where: { mode: "QUEST", status: { in: ["FUNDED", "ACTIVE"] }, endAt: { lte: new Date() } },
    include: { brand: true, winners: true },
    take: 5,
  });
  for (const c of ended) {
    if (!c.escrowCampaignPda) continue;
    if (c.winners.length > 0) {
      await prisma.campaign.update({ where: { id: c.id }, data: { status: "COMPLETING" } });
      continue;
    }
    try {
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
      logger.info(`[CampaignMonitor] quest ${c.id}: 0 winners past end → refunded`);
    } catch (err) {
      logger.error({ err, campaignId: c.id }, "[CampaignMonitor] quest end-refund failed");
    }
  }
}

// ──────────────────────────────────────────────────────────────────────────────

export async function runCampaignMonitorTick() {
  await processAutoReleases();
  await processNoShowRefunds();
  await processQuestEndings();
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
