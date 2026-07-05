// escrowService — backend ↔ brand-escrow program (MARKETPLACE-ESCROW.md §8, T-030/031).
//
// Program: BRAND_ESCROW_PROGRAM_ID (4wk5snim… devnet). All ADMIN-signed paths go
// through sendAndConfirmPolling (CLAUDE.md rule 3 — never .rpc() on the backend)
// and are IDEMPOTENT via account pre-checks (mirror KNOWN-ISSUES #14A): calling
// twice returns an "already-done" sentinel instead of a duplicate tx.
//
// BRAND-/WINNER-signed instructions (create_campaign, claim_quest,
// reclaim_quest_expired) are returned as serialized instructions for the
// frontend wallet to sign — same shape as solanaService.buildClaimInstruction.
//
// The program creates NO token accounts (lean build): every vault/recipient ATA
// is created client-side with an idempotent ATA instruction packed into the
// same transaction.

import {
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { AnchorProvider, Program, BN } from "@coral-xyz/anchor";
import {
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
} from "@solana/spl-token";
import logger from "../config/logger";
import { connection, getAdminKeypair, getProvider } from "../config/solana";
import { sendAndConfirmPolling, getUsdcMint } from "./solanaService";

// ── program / config ─────────────────────────────────────────────────────────

export const BRAND_ESCROW_PROGRAM_ID = new PublicKey(
  process.env.BRAND_ESCROW_PROGRAM_ID ||
    "4wk5snimHXu4XYNWTQTnwX4ktb9Rx4goPpT4iHwsSizG"
);

export function getBrandEscrowProgram(provider: AnchorProvider): Program {
  const idl = require("../idl/brand_escrow.json");
  return new Program(idl, provider);
}

// ── PDA helpers (seeds mirror programs/brand-escrow/src/constants.rs) ────────

export function escrowConfigPda(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("escrow_config")],
    BRAND_ESCROW_PROGRAM_ID
  );
  return pda;
}

export function brandStatePda(brand: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("brand"), brand.toBuffer()],
    BRAND_ESCROW_PROGRAM_ID
  );
  return pda;
}

export function campaignPda(brand: PublicKey, index: bigint): PublicKey {
  const le = Buffer.alloc(8);
  le.writeBigUInt64LE(index);
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("campaign"), brand.toBuffer(), le],
    BRAND_ESCROW_PROGRAM_ID
  );
  return pda;
}

export function dealPda(campaign: PublicKey, creator: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("deal"), campaign.toBuffer(), creator.toBuffer()],
    BRAND_ESCROW_PROGRAM_ID
  );
  return pda;
}

export function milestoneReleasePda(deal: PublicKey, index: number): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("ms_rel"), deal.toBuffer(), Buffer.from([index])],
    BRAND_ESCROW_PROGRAM_ID
  );
  return pda;
}

// Agency commission sidecar PDA ["deal_agency", deal] (AGENCY.md D-6a).
export function dealAgencyPda(deal: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("deal_agency"), deal.toBuffer()],
    BRAND_ESCROW_PROGRAM_ID
  );
  return pda;
}

export function questPda(campaign: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("quest"), campaign.toBuffer()],
    BRAND_ESCROW_PROGRAM_ID
  );
  return pda;
}

export function questClaimPda(quest: PublicKey, claimant: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("quest_claim"), quest.toBuffer(), claimant.toBuffer()],
    BRAND_ESCROW_PROGRAM_ID
  );
  return pda;
}

/** The campaign's escrow vault = the campaign PDA's USDC ATA (pinned on-chain as campaign.vault). */
export function campaignVaultAta(campaign: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(getUsdcMint(), campaign, true, TOKEN_PROGRAM_ID);
}

function usdcAta(owner: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(getUsdcMint(), owner, true, TOKEN_PROGRAM_ID);
}

// ── on-chain reads ───────────────────────────────────────────────────────────

/** brand_state.next_campaign_index — the index create_campaign will use NOW (0 if no state yet). */
export async function getNextCampaignIndex(brandWallet: string): Promise<bigint> {
  const program = getBrandEscrowProgram(getProvider());
  try {
    const bs: any = await (program as any).account.brandState.fetch(
      brandStatePda(new PublicKey(brandWallet))
    );
    return BigInt(bs.nextCampaignIndex.toString());
  } catch {
    return 0n;
  }
}

export async function fetchCampaignOnChain(campaign: string): Promise<{
  brand: string;
  index: bigint;
  vault: string;
  mode: number;
  totalAmount: bigint;
  releasedAmount: bigint;
  feePaid: bigint;
  dealOpened: boolean;
} | null> {
  const program = getBrandEscrowProgram(getProvider());
  try {
    const c: any = await (program as any).account.campaign.fetch(new PublicKey(campaign));
    return {
      brand: c.brand.toBase58(),
      index: BigInt(c.index.toString()),
      vault: c.vault.toBase58(),
      mode: c.mode,
      totalAmount: BigInt(c.totalAmount.toString()),
      releasedAmount: BigInt(c.releasedAmount.toString()),
      feePaid: BigInt(c.feePaid.toString()),
      dealOpened: c.dealOpened,
    };
  } catch {
    return null;
  }
}

export async function fetchQuestDistributorOnChain(campaign: string): Promise<{
  merkleRootHex: string;
  maxTotalClaim: bigint;
  maxNumNodes: bigint;
  totalAmountClaimed: bigint;
  numNodesClaimed: bigint;
  claimWindowEnd: number;
} | null> {
  const program = getBrandEscrowProgram(getProvider());
  try {
    const q: any = await (program as any).account.questDistributor.fetch(
      questPda(new PublicKey(campaign))
    );
    return {
      merkleRootHex: Buffer.from(q.merkleRoot).toString("hex"),
      maxTotalClaim: BigInt(q.maxTotalClaim.toString()),
      maxNumNodes: BigInt(q.maxNumNodes.toString()),
      totalAmountClaimed: BigInt(q.totalAmountClaimed.toString()),
      numNodesClaimed: BigInt(q.numNodesClaimed.toString()),
      claimWindowEnd: Number(q.claimWindowEnd.toString()),
    };
  } catch {
    return null;
  }
}

async function accountExists(pda: PublicKey): Promise<boolean> {
  const info = await connection.getAccountInfo(pda, "confirmed");
  return info !== null;
}

// The fee destination is the treasury PINNED IN THE ON-CHAIN CONFIG — not an
// assumption that treasury == admin (P6). The fetched value is cached; a
// TRANSIENT fetch error falls back to admin WITHOUT caching, so the next call
// re-fetches (CodeRabbit: don't permanently cache the fallback).
let _treasuryOwner: PublicKey | null = null;
export async function getTreasuryOwner(): Promise<PublicKey> {
  if (_treasuryOwner) return _treasuryOwner;
  try {
    const program = getBrandEscrowProgram(getProvider());
    const cfg: any = await (program as any).account.escrowConfig.fetch(escrowConfigPda());
    _treasuryOwner = new PublicKey(cfg.platformTreasury); // cache only the real value
    return _treasuryOwner;
  } catch {
    return getAdminKeypair().publicKey; // transient fallback, NOT cached → retried next call
  }
}

export type EscrowSendResult = { sig: string | null; alreadyDone: boolean };

// ── ADMIN-signed instructions (backend keypair, polling, idempotent) ─────────

/**
 * open_deal — binds ONE creator + persists the milestone split on-chain (1:1,
 * amounts state-bound). Idempotent: existing deal PDA → alreadyDone.
 */
export async function openDealOnChain(params: {
  campaignPda: string;
  creatorWallet: string;
  milestoneAmounts: bigint[];
}): Promise<EscrowSendResult> {
  const admin = getAdminKeypair();
  const provider = getProvider();
  const program = getBrandEscrowProgram(provider);
  const campaign = new PublicKey(params.campaignPda);
  const creator = new PublicKey(params.creatorWallet);
  const deal = dealPda(campaign, creator);

  if (await accountExists(deal)) {
    logger.info(`[Escrow] open_deal already done for ${deal.toBase58()}`);
    return { sig: null, alreadyDone: true };
  }

  const ix: TransactionInstruction = await (program as any).methods
    .openDeal(params.milestoneAmounts.map((a) => new BN(a.toString())))
    .accountsPartial({
      admin: admin.publicKey,
      escrowConfig: escrowConfigPda(),
      campaign,
      creator,
      deal,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const sig = await sendAndConfirmPolling(
    connection,
    new Transaction().add(ix),
    [admin],
    `escrow open_deal ${deal.toBase58().slice(0, 8)}`
  );
  return { sig, alreadyDone: false };
}

/** Anchor `PayoutsAlreadyStarted` (code 6027 / 0x178b): the deal already ran a payout on the
 *  legacy path, so its sidecar can NEVER be pinned. Matches ONLY context-bound shapes of the
 *  error (Anchor log line, preflight custom-code, polling InstructionError JSON) — never a bare
 *  "6027" substring, which could appear inside a tx signature/slot in a TRANSIENT message and
 *  wrongly flag the deal permanently (agencyPinFailed has no auto-recovery). */
const PAYOUTS_STARTED_RE = /payoutsalreadystarted|custom program error:\s*(0x178b|6027)\b|error (?:code|number):\s*6027\b|"custom":\s*6027\b/;
export function isPayoutsAlreadyStartedError(e: unknown): boolean {
  const s = String((e as any)?.message ?? e ?? "").toLowerCase();
  return PAYOUTS_STARTED_RE.test(s);
}

/**
 * set_deal_agency — pins the agency + commission for an already-opened deal (AGENCY.md
 * D-6b). Admin-signed, one-shot. Idempotent: existing sidecar PDA → alreadyDone. Call
 * AFTER a successful openDealOnChain when the creator has an ACTIVE agency link.
 */
export async function setDealAgencyOnChain(params: {
  campaignPda: string; creatorWallet: string; agencyWallet: string; commissionBps: number;
}): Promise<EscrowSendResult> {
  const admin = getAdminKeypair();
  const program = getBrandEscrowProgram(getProvider());
  const campaign = new PublicKey(params.campaignPda);
  const creator = new PublicKey(params.creatorWallet);
  const deal = dealPda(campaign, creator);
  const sidecar = dealAgencyPda(deal);
  if (await accountExists(sidecar)) {
    // Verify the EXISTING sidecar actually matches what we'd pin (review fix): the PDA is
    // one-shot/immutable, so a mismatch means a prior call wrote different terms — surface it
    // loudly rather than silently reporting alreadyDone with the wrong agency/commission.
    try {
      const sc: any = await (program as any).account.dealAgency.fetch(sidecar);
      const onAgency = new PublicKey(sc.agency).toBase58();
      const onBps = Number(sc.commissionBps);
      if (onAgency !== params.agencyWallet || onBps !== params.commissionBps) {
        logger.error(
          { deal: deal.toBase58(), onChain: { agency: onAgency, bps: onBps }, requested: { agency: params.agencyWallet, bps: params.commissionBps } },
          "[Escrow] set_deal_agency sidecar MISMATCH — existing on-chain terms differ from requested"
        );
      }
    } catch (e: any) {
      logger.warn({ err: e?.message, deal: deal.toBase58() }, "[Escrow] could not read existing deal_agency sidecar");
    }
    return { sig: null, alreadyDone: true };
  }
  const ix: TransactionInstruction = await (program as any).methods
    .setDealAgency(params.commissionBps)
    .accountsPartial({
      admin: admin.publicKey,
      escrowConfig: escrowConfigPda(),
      deal,
      agency: new PublicKey(params.agencyWallet),
      dealAgency: sidecar,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  const sig = await sendAndConfirmPolling(
    connection,
    new Transaction().add(ix),
    [admin],
    `escrow set_deal_agency ${deal.toBase58().slice(0, 8)}`
  );
  return { sig, alreadyDone: false };
}

/**
 * release_milestone — admin-signed; amount comes from on-chain deal state.
 * Packs an idempotent creator-ATA create into the same tx (program inits no ATAs).
 * Idempotent: existing milestone_release receipt PDA → alreadyDone (covers both
 * a prior release AND a prior dispute-resolution of the same index).
 */
export async function releaseMilestoneOnChain(params: {
  campaignPda: string;
  creatorWallet: string;
  milestoneIndex: number;
}): Promise<EscrowSendResult> {
  const admin = getAdminKeypair();
  const provider = getProvider();
  const program = getBrandEscrowProgram(provider);
  const campaign = new PublicKey(params.campaignPda);
  const creator = new PublicKey(params.creatorWallet);
  const deal = dealPda(campaign, creator);
  const receipt = milestoneReleasePda(deal, params.milestoneIndex);

  if (await accountExists(receipt)) {
    logger.info(`[Escrow] milestone ${params.milestoneIndex} already settled for ${deal.toBase58()}`);
    return { sig: null, alreadyDone: true };
  }

  const creatorUsdc = usdcAta(creator);
  const ataIxs: TransactionInstruction[] = [
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, creatorUsdc, creator, getUsdcMint()),
  ];
  // Sidecar PDA is now a REQUIRED account (on-chain hardening): ALWAYS pass it so the program
  // checks it and a caller can't bypass the commission by omitting it. agency_usdc is passed
  // only when the sidecar is initialized; uninitialized PDA ⇒ program runs the legacy path.
  const sidecar = dealAgencyPda(deal);
  let agencyUsdc: PublicKey | null = null;
  if (await accountExists(sidecar)) {
    const sc: any = await (program as any).account.dealAgency.fetch(sidecar);
    const agency = new PublicKey(sc.agency);
    agencyUsdc = usdcAta(agency);
    ataIxs.push(createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, agencyUsdc, agency, getUsdcMint()));
  }
  const ix: TransactionInstruction = await (program as any).methods
    .releaseMilestone(params.milestoneIndex)
    .accountsPartial({
      admin: admin.publicKey,
      escrowConfig: escrowConfigPda(),
      campaign,
      deal,
      milestoneRelease: receipt,
      campaignVault: campaignVaultAta(campaign),
      creatorUsdc,
      dealAgency: sidecar, // ALWAYS the canonical PDA; agency_usdc null ⇒ legacy path
      agencyUsdc,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const sig = await sendAndConfirmPolling(
    connection,
    new Transaction().add(...ataIxs, ix),
    [admin],
    `escrow release_milestone[${params.milestoneIndex}] ${campaign.toBase58().slice(0, 8)}`
  );
  return { sig, alreadyDone: false };
}

/**
 * refund — admin-signed return of UNRELEASED funds to the brand (no-show /
 * unfilled; off-chain deadline gate lives in campaignMonitorJob, AD-6).
 * NOT PDA-idempotent by design (partial refunds are legal) — the CALLER must
 * gate on DB state. amount ≤ total − released is enforced on-chain.
 */
export async function refundOnChain(params: {
  campaignPda: string;
  brandWallet: string;
  amount: bigint;
}): Promise<EscrowSendResult> {
  const admin = getAdminKeypair();
  const provider = getProvider();
  const program = getBrandEscrowProgram(provider);
  const campaign = new PublicKey(params.campaignPda);
  const brand = new PublicKey(params.brandWallet);

  const brandUsdc = usdcAta(brand);
  const ataIx = createAssociatedTokenAccountIdempotentInstruction(
    admin.publicKey,
    brandUsdc,
    brand,
    getUsdcMint()
  );
  const ix: TransactionInstruction = await (program as any).methods
    .refund(new BN(params.amount.toString()))
    .accountsPartial({
      admin: admin.publicKey,
      escrowConfig: escrowConfigPda(),
      campaign,
      questDistributor: questPda(campaign),
      campaignVault: campaignVaultAta(campaign),
      brandUsdc,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();

  const sig = await sendAndConfirmPolling(
    connection,
    new Transaction().add(ataIx, ix),
    [admin],
    `escrow refund ${campaign.toBase58().slice(0, 8)}`
  );
  return { sig, alreadyDone: false };
}

/**
 * set_quest_winners — admin sets/UPDATES merkle root + dual caps + claim window.
 * ROLLING (user directive 2026-06-11): called every time a participant
 * qualifies so winners can claim immediately; on-chain enforces that caps
 * never drop below what was already claimed.
 */
export async function setQuestWinnersOnChain(params: {
  campaignPda: string;
  merkleRootHex: string;
  maxTotalClaim: bigint;
  maxNumNodes: bigint;
  claimWindowEnd: number; // unix seconds
}): Promise<EscrowSendResult> {
  const admin = getAdminKeypair();
  const provider = getProvider();
  const program = getBrandEscrowProgram(provider);
  const campaign = new PublicKey(params.campaignPda);
  const quest = questPda(campaign);

  const root = Buffer.from(params.merkleRootHex, "hex");
  if (root.length !== 32) throw new Error("merkle root must be 32 bytes hex");

  const ix: TransactionInstruction = await (program as any).methods
    .setQuestWinners(
      Array.from(root),
      new BN(params.maxTotalClaim.toString()),
      new BN(params.maxNumNodes.toString()),
      new BN(params.claimWindowEnd)
    )
    .accountsPartial({
      admin: admin.publicKey,
      escrowConfig: escrowConfigPda(),
      campaign,
      questDistributor: quest,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const sig = await sendAndConfirmPolling(
    connection,
    new Transaction().add(ix),
    [admin],
    `escrow set_quest_winners ${campaign.toBase58().slice(0, 8)}`
  );
  return { sig, alreadyDone: false };
}

/**
 * resolve_dispute — admin splits ONE milestone's pot creator/brand by split_bps.
 * Shares the milestone_release receipt PDA with release_milestone → mutual
 * exclusion + replay-safety. Idempotent: existing receipt → alreadyDone.
 */
export async function resolveDisputeOnChain(params: {
  campaignPda: string;
  creatorWallet: string;
  brandWallet: string;
  milestoneIndex: number;
  splitBps: number; // 0..10000, creator share
}): Promise<EscrowSendResult> {
  const admin = getAdminKeypair();
  const provider = getProvider();
  const program = getBrandEscrowProgram(provider);
  const campaign = new PublicKey(params.campaignPda);
  const creator = new PublicKey(params.creatorWallet);
  const brand = new PublicKey(params.brandWallet);
  const deal = dealPda(campaign, creator);
  const receipt = milestoneReleasePda(deal, params.milestoneIndex);

  if (await accountExists(receipt)) {
    logger.info(`[Escrow] milestone ${params.milestoneIndex} already settled (release or dispute) for ${deal.toBase58()}`);
    return { sig: null, alreadyDone: true };
  }

  const creatorUsdc = usdcAta(creator);
  const brandUsdc = usdcAta(brand);
  const mint = getUsdcMint();
  const ataIxs: TransactionInstruction[] = [
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, creatorUsdc, creator, mint),
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, brandUsdc, brand, mint),
  ];
  // Sidecar PDA is REQUIRED (on-chain hardening): ALWAYS pass it so an existing sidecar can't
  // be omitted to skip the cut on the creator share. agency_usdc only when initialized.
  const sidecar = dealAgencyPda(deal);
  let agencyUsdc: PublicKey | null = null;
  if (await accountExists(sidecar)) {
    const sc: any = await (program as any).account.dealAgency.fetch(sidecar);
    const agency = new PublicKey(sc.agency);
    agencyUsdc = usdcAta(agency);
    ataIxs.push(createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, agencyUsdc, agency, mint));
  }
  const ix: TransactionInstruction = await (program as any).methods
    .resolveDispute(params.milestoneIndex, params.splitBps)
    .accountsPartial({
      admin: admin.publicKey,
      escrowConfig: escrowConfigPda(),
      campaign,
      deal,
      milestoneRelease: receipt,
      campaignVault: campaignVaultAta(campaign),
      creatorUsdc,
      brandUsdc,
      dealAgency: sidecar, // ALWAYS the canonical PDA; agency_usdc null ⇒ legacy path
      agencyUsdc,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const sig = await sendAndConfirmPolling(
    connection,
    new Transaction().add(...ataIxs, ix),
    [admin],
    `escrow resolve_dispute[${params.milestoneIndex}] ${campaign.toBase58().slice(0, 8)}`
  );
  return { sig, alreadyDone: false };
}

/** set_paused — emergency brake (blocks NEW business only; money-out stays open, 28A). */
export async function setEscrowPaused(paused: boolean): Promise<string> {
  const admin = getAdminKeypair();
  const program = getBrandEscrowProgram(getProvider());
  const ix: TransactionInstruction = await (program as any).methods
    .setPaused(paused)
    .accountsPartial({ admin: admin.publicKey, escrowConfig: escrowConfigPda() })
    .instruction();
  return sendAndConfirmPolling(connection, new Transaction().add(ix), [admin], `escrow set_paused(${paused})`);
}

// ── FRONTEND-signed instruction builders (brand / winner wallets) ────────────

type SerializedIx = {
  programId: string;
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string; // base64
};

function serializeIx(ix: TransactionInstruction): SerializedIx {
  return {
    programId: ix.programId.toBase58(),
    keys: ix.keys.map((k) => ({
      pubkey: k.pubkey.toBase58(),
      isSigner: k.isSigner,
      isWritable: k.isWritable,
    })),
    data: Buffer.from(ix.data).toString("base64"),
  };
}

/**
 * create_campaign — BRAND-signed. Returns the campaign index/PDAs plus the
 * serialized instructions (idempotent vault-ATA create + create_campaign);
 * the brand wallet signs in the frontend. Brand pays pool + 5% fee on top.
 */
export async function buildCreateCampaignInstructions(params: {
  brandWallet: string;
  mode: "DEAL" | "QUEST";
  totalAmount: bigint;
}): Promise<{
  campaignIndex: string;
  campaignPda: string;
  vaultAta: string;
  instructions: SerializedIx[];
}> {
  const provider = getProvider();
  const program = getBrandEscrowProgram(provider);
  const brand = new PublicKey(params.brandWallet);
  const index = await getNextCampaignIndex(params.brandWallet);
  const campaign = campaignPda(brand, index);
  const vault = campaignVaultAta(campaign);
  const mint = getUsdcMint();
  const treasury = await getTreasuryOwner(); // fee destination from on-chain config (P6)

  const ataIx = createAssociatedTokenAccountIdempotentInstruction(brand, vault, campaign, mint);
  const ix: TransactionInstruction = await (program as any).methods
    .createCampaign(params.mode === "DEAL" ? 0 : 1, new BN(params.totalAmount.toString()))
    .accountsPartial({
      brand,
      escrowConfig: escrowConfigPda(),
      brandState: brandStatePda(brand),
      campaign,
      campaignVault: vault,
      brandUsdc: usdcAta(brand),
      treasuryUsdc: usdcAta(treasury),
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  return {
    campaignIndex: index.toString(),
    campaignPda: campaign.toBase58(),
    vaultAta: vault.toBase58(),
    instructions: [serializeIx(ataIx), serializeIx(ix)],
  };
}

/**
 * Multi-creator bundle (§22.1): build N create_campaign instructions with
 * SEQUENTIAL indices in ONE list → the brand signs ONCE. Each on-chain
 * instruction reads brand_state fresh and sees the prior increment, so indices
 * n, n+1, … resolve correctly within a single transaction. Caller is responsible
 * for keeping the count within one tx's size budget (≈4 DEAL legs; larger → split).
 */
export async function buildCampaignBundleInstructions(params: {
  brandWallet: string;
  legs: { campaignId: string; totalAmount: bigint }[];
}): Promise<{
  legs: { campaignId: string; campaignIndex: string; campaignPda: string; vaultAta: string }[];
  instructions: SerializedIx[];
}> {
  const provider = getProvider();
  const program = getBrandEscrowProgram(provider);
  const brand = new PublicKey(params.brandWallet);
  const mint = getUsdcMint();
  const treasury = await getTreasuryOwner(); // fee destination from on-chain config (P6)
  const start = await getNextCampaignIndex(params.brandWallet);

  const instructions: SerializedIx[] = [];
  const outLegs: { campaignId: string; campaignIndex: string; campaignPda: string; vaultAta: string }[] = [];
  let idx = start;
  for (const leg of params.legs) {
    const campaign = campaignPda(brand, idx);
    const vault = campaignVaultAta(campaign);
    const ataIx = createAssociatedTokenAccountIdempotentInstruction(brand, vault, campaign, mint);
    const ix: TransactionInstruction = await (program as any).methods
      .createCampaign(0, new BN(leg.totalAmount.toString())) // bundle = DEAL only (1:1)
      .accountsPartial({
        brand,
        escrowConfig: escrowConfigPda(),
        brandState: brandStatePda(brand),
        campaign,
        campaignVault: vault,
        brandUsdc: usdcAta(brand),
        treasuryUsdc: usdcAta(treasury),
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    instructions.push(serializeIx(ataIx), serializeIx(ix));
    outLegs.push({ campaignId: leg.campaignId, campaignIndex: idx.toString(), campaignPda: campaign.toBase58(), vaultAta: vault.toBase58() });
    idx = idx + 1n;
  }
  return { legs: outLegs, instructions };
}

// ── x402 C′ — on-chain VERIFICATION ANCHOR (§21.3 C′) ────────────────────────
// The deterministic verdict + its checked VALUES are written on-chain as a memo
// BEFORE a deal milestone may release. The release gate requires this anchor tx,
// so "values match → release, values don't → withheld" is enforced by its
// presence/absence. Memo program: MemoSq4… (data = UTF-8, optional signer key).
const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

/**
 * Anchor a milestone's verification result on-chain. Returns the signature; the
 * caller persists it as `verifyTx`. memo = `klout-vrfy:v1:<msId>:<pass>:<amount>:<hash16>`
 * — carries the checked VALUES (pass flag + amount) plus a keccak anchor of the
 * full verdict JSON (tamper-evident). Admin-signed via polling (never .rpc()).
 */
export async function anchorVerificationOnChain(params: {
  milestoneId: string;
  pass: boolean;
  amountUsdc: bigint;
  verdictHash16: string; // first 16 hex chars of keccak256(verdict JSON)
}): Promise<{ sig: string }> {
  const admin = getAdminKeypair();
  const memo = `klout-vrfy:v1:${params.milestoneId}:${params.pass ? 1 : 0}:${params.amountUsdc.toString()}:${params.verdictHash16}`;
  const ix = new TransactionInstruction({
    programId: MEMO_PROGRAM_ID,
    keys: [{ pubkey: admin.publicKey, isSigner: true, isWritable: false }], // signer attribution
    data: Buffer.from(memo, "utf8"),
  });
  const sig = await sendAndConfirmPolling(connection, new Transaction().add(ix), [admin], `verify-anchor ${params.milestoneId}`);
  return { sig };
}

/** claim_quest — WINNER-signed pull (they pay their own ATA rent, §19.1). */
export async function buildClaimQuestInstructions(params: {
  campaignPda: string;
  claimantWallet: string;
  amount: bigint;
  proofHex: string[];
}): Promise<{ instructions: SerializedIx[] }> {
  const provider = getProvider();
  const program = getBrandEscrowProgram(provider);
  const campaign = new PublicKey(params.campaignPda);
  const claimant = new PublicKey(params.claimantWallet);
  const quest = questPda(campaign);
  const mint = getUsdcMint();
  const claimantUsdc = usdcAta(claimant);

  const proof = params.proofHex.map((hex) => {
    const buf = Buffer.from(hex, "hex");
    if (buf.length !== 32) throw new Error("invalid merkle proof node");
    return Array.from(buf);
  });

  const ataIx = createAssociatedTokenAccountIdempotentInstruction(claimant, claimantUsdc, claimant, mint);
  const ix: TransactionInstruction = await (program as any).methods
    .claimQuest(new BN(params.amount.toString()), proof)
    .accountsPartial({
      claimant,
      escrowConfig: escrowConfigPda(),
      campaign,
      questDistributor: quest,
      questClaimStatus: questClaimPda(quest, claimant),
      campaignVault: campaignVaultAta(campaign),
      claimantUsdc,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  return { instructions: [serializeIx(ataIx), serializeIx(ix)] };
}

/** reclaim_quest_expired — BRAND-signed: unclaimed remainder back to the brand after the window (L12). */
export async function buildReclaimQuestInstructions(params: {
  campaignPda: string;
  brandWallet: string;
}): Promise<{ instructions: SerializedIx[] }> {
  const provider = getProvider();
  const program = getBrandEscrowProgram(provider);
  const campaign = new PublicKey(params.campaignPda);
  const brand = new PublicKey(params.brandWallet);
  const mint = getUsdcMint();
  const brandUsdc = usdcAta(brand);

  const ataIx = createAssociatedTokenAccountIdempotentInstruction(brand, brandUsdc, brand, mint);
  const ix: TransactionInstruction = await (program as any).methods
    .reclaimQuestExpired()
    .accountsPartial({
      brand,
      escrowConfig: escrowConfigPda(),
      campaign,
      questDistributor: questPda(campaign),
      campaignVault: campaignVaultAta(campaign),
      brandUsdc,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();

  return { instructions: [serializeIx(ataIx), serializeIx(ix)] };
}
