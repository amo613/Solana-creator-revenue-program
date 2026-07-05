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
  setDealAgencyOnChain,
  isPayoutsAlreadyStartedError,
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
    include: { deal: { include: { creator: true, agency: { select: { walletAddress: true } }, campaign: { include: { brand: true } } } } },
    take: 10,
  });
  for (const m of due) {
    const { deal } = m;
    const campaign = deal.campaign;
    if (!campaign.escrowCampaignPda) continue;

    // Reconcile the agency sidecar (review fix): if the deal was snapshotted with an agency
    // but set_deal_agency failed at open (transient RPC), the sidecar PDA is missing and the
    // release would run the legacy 100%-to-creator path, silently shorting the agency.
    // setDealAgencyOnChain is idempotent (alreadyDone if the PDA exists), so re-issue it here
    // BEFORE the release. CRITICAL: if it can't be pinned, WITHHOLD the release (continue) and
    // retry next tick — never pay out on the legacy path when the deal owes an agency a cut.
    if (deal.agencyId && deal.agencyCommissionBps != null && deal.agency) {
      if (deal.agencyPinFailed) {
        // Sidecar PERMANENTLY unpinnable (a payout already ran legacy). Do NOT auto-release on the
        // legacy path — leave it flagged for manual admin review (agency compensation), no loop.
        continue;
      }
      try {
        const r = await setDealAgencyOnChain({
          campaignPda: campaign.escrowCampaignPda,
          creatorWallet: deal.creator.walletAddress,
          agencyWallet: deal.agency.walletAddress,
          commissionBps: deal.agencyCommissionBps,
        });
        if (r.sig) await indexEscrowTransaction(r.sig).catch(() => 0);
      } catch (e: any) {
        if (isPayoutsAlreadyStartedError(e)) {
          // PERMANENT: the sidecar can never be pinned. Flag once + stop looping; a human decides
          // between a legacy release and manual agency compensation (queryable: Deal.agencyPinFailed).
          await prisma.deal.update({ where: { id: deal.id }, data: { agencyPinFailed: true } }).catch(() => null);
          logger.error({ dealId: deal.id, agencyId: deal.agencyId }, "[CampaignMonitor] set_deal_agency PERMANENTLY failed (PayoutsAlreadyStarted) — deal FLAGGED for manual review, withholding");
          continue;
        }
        logger.error({ err: e?.message, dealId: deal.id }, "[CampaignMonitor] set_deal_agency reconcile failed — WITHHOLDING release until pinned");
        continue;
      }
    }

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
          subject: `Milestone released — ${fmtUsdc(m.amountUsdc)} USDC paid out`,
          badge: "PAID OUT",
          heading: `${fmtUsdc(m.amountUsdc)} USDC landed in your wallet`,
          body: `"${m.title}" (${campaign.title}) cleared the challenge window with no dispute — the escrow paid out to your wallet automatically.`,
          ctaText: "Go to My Deals →",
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

/**
 * Phase C double-leaf allocation math (PURE — unit-tested). Splits each winner's
 * per-win amount into a creator NET leaf + (when represented) the agency's cut, which
 * is AGGREGATED per distinct agency wallet (one leaf/agency) to respect the on-chain
 * per-(quest, claimant) replay guard. INVARIANT: Σcreator_net + Σagency_cut == perWinner
 * × winnerCount — no USDC is created or lost, the cut just moves from creator to agency.
 * Collisions (agency wallet == a winner wallet) skip the split (creator stays whole).
 */
export function computeQuestAllocations(params: {
  winnerIds: string[];
  walletById: Map<string, string>;
  linkByCreator: Map<string, { commissionBps: number; agencyId: string; agency: { walletAddress: string } }>;
  perWinner: bigint;
}): {
  creatorNet: Map<string, bigint>;
  agencyAgg: Map<string, { agencyId: string; wallet: string; amount: bigint }>;
  collisions: string[];
} {
  const { winnerIds, walletById, linkByCreator, perWinner } = params;
  const winnerWallets = new Set(winnerIds.map((id) => walletById.get(id)!));
  const creatorNet = new Map<string, bigint>();
  const agencyAgg = new Map<string, { agencyId: string; wallet: string; amount: bigint }>();
  const collisions: string[] = [];
  for (const id of winnerIds) {
    const link = linkByCreator.get(id);
    let net = perWinner;
    if (link && link.commissionBps > 0) {
      const cut = (perWinner * BigInt(link.commissionBps)) / 10000n;
      const aw = link.agency.walletAddress;
      if (cut > 0n && !winnerWallets.has(aw)) {
        net = perWinner - cut;
        const cur = agencyAgg.get(aw);
        agencyAgg.set(aw, { agencyId: link.agencyId, wallet: aw, amount: (cur?.amount ?? 0n) + cut });
      } else if (cut > 0n) {
        collisions.push(id); // agency wallet is also a winner here — keep funds whole, no split
      }
    }
    creatorNet.set(id, net);
  }
  return { creatorNet, agencyAgg, collisions };
}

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

  // ── Agency double-leaf (Phase C / D-5): the agency cut comes OUT of the creator's
  // share (no extra USDC), as a SEPARATE merkle leaf the agency claims with its own
  // signature. Aggregate per-agency (one leaf per distinct agency) because the on-chain
  // claim_quest replay-guard is per (quest, claimant) — several cuts → one combined leaf.
  //
  // SNAPSHOT per winner at first qualification (review fix): re-resolving live agency links on
  // EVERY roll corrupts already-claimed leaves when a winner joins/leaves an agency mid-quest.
  // Existing winners keep their FROZEN stored snapshot; newcomers capture their current ACTIVE link.
  const snapById = new Map<string, { agencyId: string; commissionBps: number }>();
  for (const w of c.winners) {
    if (w.agencyId && w.agencyCommissionBps != null) snapById.set(w.creatorId, { agencyId: w.agencyId, commissionBps: w.agencyCommissionBps });
  }
  const newcomerActive = await prisma.agencyCreator.findMany({
    where: { creatorId: { in: newcomers.map((p) => p.creatorId) }, status: "ACTIVE" },
    select: { creatorId: true, commissionBps: true, agencyId: true },
  });
  for (const l of newcomerActive) snapById.set(l.creatorId, { agencyId: l.agencyId, commissionBps: l.commissionBps });

  const agencyIds = [...new Set([...snapById.values()].map((s) => s.agencyId))];
  const agencyWallets = agencyIds.length
    ? await prisma.agency.findMany({ where: { id: { in: agencyIds } }, select: { id: true, walletAddress: true } })
    : [];
  const walletByAgencyId = new Map(agencyWallets.map((a) => [a.id, a.walletAddress]));
  const linkByCreator = new Map<string, { commissionBps: number; agencyId: string; agency: { walletAddress: string } }>();
  for (const [creatorId, s] of snapById) {
    const wal = walletByAgencyId.get(s.agencyId);
    if (wal) linkByCreator.set(creatorId, { commissionBps: s.commissionBps, agencyId: s.agencyId, agency: { walletAddress: wal } });
  }
  const { creatorNet, agencyAgg, collisions } = computeQuestAllocations({ winnerIds, walletById, linkByCreator, perWinner });
  for (const id of collisions) {
    logger.warn(`[CampaignMonitor] quest ${c.id}: agency wallet collides with a winner — skipping split for creator ${id}`);
  }

  const allocations = [
    ...winnerIds.map((id) => ({ wallet: new PublicKey(walletById.get(id)!), amount: new BN(creatorNet.get(id)!.toString()) })),
    ...[...agencyAgg.values()].map((a) => ({ wallet: new PublicKey(a.wallet), amount: new BN(a.amount.toString()) })),
  ];
  const tree = buildMerkleTree(allocations);
  const windowBase = c.endAt && c.endAt.getTime() > Date.now() ? c.endAt.getTime() : Date.now();
  const windowEnd = Math.floor(windowBase / 1000) + CLAIM_WINDOW_DAYS * 86400;

  const res = await setQuestWinnersOnChain({
    campaignPda: c.escrowCampaignPda,
    // maxTotalClaim is unchanged: Σ(creator_net) + Σ(agency_cut) == perWinner × winnerCount.
    maxTotalClaim: perWinner * BigInt(winnerIds.length),
    maxNumNodes: BigInt(allocations.length), // winners + distinct agencies
    merkleRootHex: tree.root.toString("hex"),
    claimWindowEnd: windowEnd,
  });
  if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);

  // refresh proofs for ALL winners (the tree changed) + create rows for new ones; store NET.
  for (const id of winnerIds) {
    const wallet = walletById.get(id)!;
    const proof = (tree.proofs.get(wallet) ?? []).map((p) => p.toString("hex"));
    const snap = snapById.get(id);
    await prisma.questWinner.upsert({
      where: { campaignId_creatorId: { campaignId: c.id, creatorId: id } },
      // create stores the FROZEN agency snapshot; update NEVER touches it (kept consistent with claimed leaves).
      create: { campaignId: c.id, creatorId: id, amountUsdc: creatorNet.get(id)!, merkleProof: proof, agencyId: snap?.agencyId ?? null, agencyCommissionBps: snap?.commissionBps ?? null },
      update: { amountUsdc: creatorNet.get(id)!, merkleProof: proof },
    });
  }
  // agency leaves: one aggregated QuestAgencyClaim per distinct agency (with its proof).
  // CRITICAL (review fix): the aggregated agency leaf GROWS as more of its roster creators
  // win across incremental rolls, but the on-chain claim_quest replay-guard is per
  // (quest, claimant) — once an agency claims an INTERIM leaf it can never claim the grown
  // one, stranding the later cuts. So: (1) never overwrite an already-claimed leaf, and
  // (2) only tell the agency to claim once the winner set is FINAL (quest full) — the
  // claim-init route is likewise gated to a COMPLETING quest so the leaf can't grow after.
  const isFull = winnerIds.length >= c.winnerCount;
  for (const a of agencyAgg.values()) {
    const existing = await prisma.questAgencyClaim.findUnique({
      where: { campaignId_agencyId: { campaignId: c.id, agencyId: a.agencyId } },
      select: { claimed: true },
    });
    if (existing?.claimed) continue; // frozen once claimed — must not re-aggregate
    const proof = (tree.proofs.get(a.wallet) ?? []).map((p) => p.toString("hex"));
    await prisma.questAgencyClaim.upsert({
      where: { campaignId_agencyId: { campaignId: c.id, agencyId: a.agencyId } },
      create: { campaignId: c.id, agencyId: a.agencyId, agencyWallet: a.wallet, amountUsdc: a.amount, merkleProof: proof },
      update: { amountUsdc: a.amount, merkleProof: proof },
    });
    if (isFull) {
      notify(a.wallet, "AGENCY_COMMISSION_ACCRUED", {
        dedupeKey: `agency-quest-cut:${c.id}:${a.agencyId}`,
        payload: {
          subject: `Quest commission ready to claim — ${fmtUsdc(a.amount)} USDC`,
          badge: "AGENCY CUT",
          heading: `Your ${fmtUsdc(a.amount)} USDC quest commission is claimable`,
          body: `Your roster creators won "${c.title}". Your aggregated commission is reserved on-chain — claim it from your agency dashboard.`,
          ctaText: "Open agency dashboard →",
          ctaUrl: `${FRONTEND_URL}/marketplace/agency`,
        },
      }).catch(() => null);
    }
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
    const net = creatorNet.get(p.creatorId) ?? perWinner;
    const hasAgency = net !== perWinner;
    notify(p.creator.walletAddress, "MARKET_QUEST_CLAIMABLE", {
      dedupeKey: `mkt-quest-win:${c.id}:${p.creatorId}`,
      payload: {
        subject: `Quest complete — ${fmtUsdc(net)} USDC claimable NOW`,
        badge: "WON",
        heading: `You completed "${c.title}"`,
        body: `All tasks verified. Your ${fmtUsdc(net)} USDC share${hasAgency ? " (after your agency's commission)" : ""} is reserved on-chain — claim it NOW in My Deals (no waiting for the quest to end).`,
        ctaText: "Claim now →",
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
