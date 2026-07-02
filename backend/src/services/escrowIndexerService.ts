// escrowIndexerService — parses brand-escrow #[event]s from transactions into
// EscrowEvent rows (+ light DB sync). Fed by the DEDICATED escrow webhook
// (T-032; third webhook, separate from token + LP-NFT — see
// heliusWebhookService.ensureEscrowWebhook): every tx touching the program
// lands on ESCROW_WEBHOOK_PATH, we load the tx and decode the Anchor events
// from the logs. txSignature is @unique → idempotent across webhook retries.

import { PublicKey } from "@solana/web3.js";
import { BorshCoder, EventParser } from "@coral-xyz/anchor";
import prisma from "../config/database";
import logger from "../config/logger";
import { connection } from "../config/solana";
import { BRAND_ESCROW_PROGRAM_ID } from "./escrowService";

const idl = require("../idl/brand_escrow.json");
const coder = new BorshCoder(idl);
const parser = new EventParser(BRAND_ESCROW_PROGRAM_ID, coder);

type ParsedEvent = { name: string; data: any };

function eventAmount(name: string, data: any): bigint | null {
  switch (name) {
    case "CampaignCreatedEvent":
      return BigInt(data.totalAmount?.toString?.() ?? 0);
    case "MilestoneReleasedEvent":
      return BigInt(data.amount?.toString?.() ?? 0);
    case "DisputeResolvedEvent": {
      const c = BigInt(data.amountToCreator?.toString?.() ?? 0);
      const b = BigInt(data.amountToBrand?.toString?.() ?? 0);
      return c + b;
    }
    case "RefundEvent":
    case "QuestClaimEvent":
    case "QuestReclaimEvent":
      return BigInt(data.amount?.toString?.() ?? 0);
    case "QuestWinnersSetEvent":
      return BigInt(data.maxTotalClaim?.toString?.() ?? 0);
    default:
      return null;
  }
}

function eventCampaignPda(data: any): string | null {
  const c = data?.campaign;
  if (!c) return null;
  try {
    return new PublicKey(c).toBase58();
  } catch {
    return null;
  }
}

/**
 * Load a tx, decode brand-escrow events, persist EscrowEvent rows and apply
 * light status sync (claim → QuestWinner.claimed). Safe to call repeatedly.
 */
export async function indexEscrowTransaction(signature: string): Promise<number> {
  const existing = await prisma.escrowEvent.findUnique({ where: { txSignature: signature } });
  if (existing) return 0;

  const tx = await connection.getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!tx || tx.meta?.err) return 0;
  const logs = tx.meta?.logMessages ?? [];
  if (logs.length === 0) return 0;

  const events: ParsedEvent[] = [];
  for (const ev of parser.parseLogs(logs)) {
    events.push({ name: ev.name, data: ev.data });
  }
  if (events.length === 0) return 0;

  const slot = BigInt(tx.slot);
  const timestamp = new Date((tx.blockTime ?? Math.floor(Date.now() / 1000)) * 1000);
  let written = 0;

  for (const ev of events) {
    const pda = eventCampaignPda(ev.data);
    const campaign = pda
      ? await prisma.campaign.findFirst({ where: { escrowCampaignPda: pda }, select: { id: true, title: true } })
      : null;

    try {
      await prisma.escrowEvent.create({
        data: {
          campaignId: campaign?.id ?? null,
          kind: ev.name,
          amountUsdc: eventAmount(ev.name, ev.data),
          // one row per signature; multi-event txs are rare here (one ix per tx)
          txSignature: written === 0 ? signature : `${signature}#${written}`,
          slot,
          timestamp,
          raw: JSON.parse(
            JSON.stringify(ev.data, (_k, v) => (typeof v === "bigint" ? v.toString() : v?.toString?.() ?? v))
          ),
        },
      });
      written++;
    } catch (err: any) {
      // unique violation = already indexed (webhook retry) — fine
      if (err?.code !== "P2002") throw err;
    }

    // light DB sync from chain truth
    if (ev.name === "QuestClaimEvent" && campaign) {
      const claimant = (() => {
        try { return new PublicKey(ev.data.claimant).toBase58(); } catch { return null; }
      })();
      if (claimant) {
        const creator = await prisma.creator.findFirst({ where: { walletAddress: claimant }, select: { id: true } });
        if (creator) {
          await prisma.questWinner.updateMany({
            where: { campaignId: campaign.id, creatorId: creator.id, claimed: false },
            data: { claimed: true, claimTx: signature },
          });
          await prisma.questParticipation.updateMany({
            where: { campaignId: campaign.id, creatorId: creator.id },
            data: { status: "CLAIMED" },
          });
        }
        // Phase C double-leaf: the claimant may instead be an AGENCY claiming its aggregated cut.
        await prisma.questAgencyClaim.updateMany({
          where: { campaignId: campaign.id, agencyWallet: claimant, claimed: false },
          data: { claimed: true, claimTx: signature },
        }).catch((err) => logger.error({ err, campaignId: campaign.id, claimant, signature }, "[EscrowIndexer] agency quest-claim sync failed"));
      }
    }

    // marketplace live activity is served from EscrowEvent rows directly
    // (the equity FeedItem type is domain-specific — deliberately not reused)
  }

  if (written > 0) {
    logger.info(`[EscrowIndexer] ${signature.slice(0, 12)}… → ${written} event(s): ${events.map(e => e.name).join(", ")}`);
  }
  return written;
}
