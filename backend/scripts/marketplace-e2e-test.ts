// Marketplace backend E2E (devnet, REAL API + REAL on-chain escrow).
// Frugal by design: ONE deal campaign at the $50 minimum. The 2.50 USDC fee
// goes to OUR OWN platform treasury, the pool flows between our own test
// wallets and is swept back — net USDC loss ≈ 0 (only tx fees in SOL).
//
// Verifies the user's核心 requirement: every transfer lands in the RIGHT wallet
// (treasury fee → admin ATA, pool → vault, release → creator ATA, refund →
// brand ATA), against live on-chain balances at every step.
//
// Run: MARKETPLACE_ENABLED=true API=http://localhost:3001 npx tsx scripts/marketplace-e2e-test.ts

import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction,
  TransactionInstruction, LAMPORTS_PER_SOL, sendAndConfirmTransaction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync, getAccount, transfer as splTransfer, createAssociatedTokenAccountIdempotentInstruction, closeAccount } from "@solana/spl-token";
import nacl from "tweetnacl";
import { PrismaClient } from "@prisma/client";
import * as fs from "fs";

const API = process.env.API || "http://localhost:3001";
const RPC = process.env.HELIUS_RPC_URL || process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const USDC = new PublicKey(process.env.USDC_MINT || "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
const prisma = new PrismaClient();
const connection = new Connection(RPC, "confirmed");

const admin = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(
  process.env.PLATFORM_ADMIN_KEYPAIR || fs.readFileSync(`${process.env.HOME}/.config/solana/id.json`, "utf8")
)));

const ata = (owner: PublicKey) => getAssociatedTokenAddressSync(USDC, owner, true);
const bal = async (a: PublicKey): Promise<bigint> => { try { return (await getAccount(connection, a)).amount; } catch { return 0n; } };
const fmt = (v: bigint) => (Number(v) / 1e6).toFixed(2);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(label: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  ✓ ${label}${detail ? ` — ${detail}` : ""}`); }
  else { fail++; console.log(`  ✗ FAIL: ${label}${detail ? ` — ${detail}` : ""}`); }
}

async function authToken(kp: Keypair): Promise<{ token: string; csrf: string }> {
  const ch = await (await fetch(`${API}/api/auth/challenge/${kp.publicKey.toBase58()}`)).json();
  const sig = nacl.sign.detached(Buffer.from(ch.message), kp.secretKey);
  const res = await (await fetch(`${API}/api/auth/verify`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: kp.publicKey.toBase58(), signature: Array.from(sig) }),
  })).json();
  if (!res.token) throw new Error(`auth failed: ${JSON.stringify(res)}`);
  return { token: res.token, csrf: res.csrfToken };
}

function api(auth: { token: string; csrf: string }) {
  return async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${API}/api/marketplace${path}`, {
      method,
      headers: {
        ...(body ? { "content-type": "application/json" } : {}),
        authorization: `Bearer ${auth.token}`,
        "x-csrf-token": auth.csrf,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };
}

async function signAndSend(ixs: any[], signer: Keypair, label: string): Promise<string> {
  const tx = new Transaction();
  for (const i of ixs) {
    tx.add(new TransactionInstruction({
      programId: new PublicKey(i.programId),
      keys: i.keys.map((k: any) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
      data: Buffer.from(i.data, "base64"),
    }));
  }
  const sig = await sendAndConfirmTransaction(connection, tx, [signer], { commitment: "confirmed" });
  console.log(`  ↳ ${label}: ${sig.slice(0, 16)}…`);
  return sig;
}

async function main() {
  console.log("═══ Marketplace Backend E2E (devnet, real USDC) ═══");
  const brand = Keypair.generate();
  const creator = Keypair.generate();
  fs.writeFileSync("/tmp/mkt-e2e-keys.json", JSON.stringify({
    brand: Array.from(brand.secretKey), creator: Array.from(creator.secretKey),
  }));
  const treasuryAta = ata(admin.publicKey);

  // ── fund test wallets (SOL for fees+rent, 53 USDC to the brand) ────────────
  console.log("\n[setup] funding test wallets from admin…");
  await sendAndConfirmTransaction(connection, new Transaction().add(
    SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: brand.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL }),
    SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: creator.publicKey, lamports: 0.02 * LAMPORTS_PER_SOL }),
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata(brand.publicKey), brand.publicKey, USDC),
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata(creator.publicKey), creator.publicKey, USDC),
  ), [admin], { commitment: "confirmed" });
  await splTransfer(connection, admin, treasuryAta, ata(brand.publicKey), admin, 53_000_000);

  // test creator row (cleaned up at the end)
  const dbCreator = await prisma.creator.create({
    data: {
      handle: `e2e-test-${Date.now()}`, walletAddress: creator.publicKey.toBase58(),
      displayName: "[TEST] E2E Creator", status: "PENDING_VERIFICATION", canAcceptDeals: true,
      kloutScore: 500,
    },
  });

  const brandAuth = await authToken(brand);
  const creatorAuth = await authToken(creator);
  const adminAuth = await authToken(admin);
  const B = api(brandAuth), C = api(creatorAuth), A = api(adminAuth);
  console.log("[setup] auth ok (brand, creator, admin)");

  const treasury0 = await bal(treasuryAta);
  const brand0 = await bal(ata(brand.publicKey));

  try {
    // ── TEST 1: full deal lifecycle with wallet-routing checks ───────────────
    console.log("\n[1] brand profile + campaign draft");
    const bp = await B("POST", "/brands", { name: "[TEST] E2E Brand", category: "Tech" });
    check("brand profile created", bp.status === 200, `id=${bp.json.id}`);

    const draft = await B("POST", "/campaigns", {
      mode: "DEAL", title: "[TEST] E2E Deal", description: "End-to-end backend test deal.",
      category: "Tech", platforms: ["X"],
      milestones: [
        { title: "Milestone A", amountUsdc: "30000000" },
        { title: "Milestone B", amountUsdc: "20000000" },
      ],
      eligibilityMinScore: 100,
    });
    check("campaign draft created", draft.status === 200, `id=${draft.json.id}`);
    const campaignId = draft.json.id;

    console.log("\n[2] fund-init → brand signs → fund-confirm");
    const init = await B("POST", `/campaigns/${campaignId}/fund-init`);
    check("fund-init returns instructions", init.status === 200 && init.json.instructions?.length === 2,
      `pool=${fmt(BigInt(init.json.poolUsdc))} fee=${fmt(BigInt(init.json.feeUsdc))} total=${fmt(BigInt(init.json.totalToFundUsdc))}`);
    check("fee is exactly 5% on top", init.json.feeUsdc === "2500000" && init.json.totalToFundUsdc === "52500000");

    const fundSig = await signAndSend(init.json.instructions, brand, "create_campaign (brand-signed)");
    await sleep(3000);
    const confirm = await B("POST", `/campaigns/${campaignId}/fund-confirm`, { signature: fundSig });
    check("fund-confirm verified on-chain → FUNDED", confirm.status === 200 && confirm.json.status === "FUNDED");

    const vaultAta = new PublicKey(init.json.vaultAta);
    const vaultBal = await bal(vaultAta);
    check("WALLET-ROUTING: vault holds exactly the pool", vaultBal === 50_000_000n, `vault=${fmt(vaultBal)} USDC`);
    // per-tx deltas (exact, immune to concurrent live-platform treasury flows)
    const ftx = await connection.getParsedTransaction(fundSig, { maxSupportedTransactionVersion: 0 });
    const delta = (owner: string) => {
      let d = 0n;
      for (const post of ftx?.meta?.postTokenBalances ?? []) {
        if (post.owner !== owner) continue;
        const pre = ftx?.meta?.preTokenBalances?.find((x: any) => x.accountIndex === post.accountIndex);
        d += BigInt(post.uiTokenAmount.amount) - BigInt(pre?.uiTokenAmount.amount ?? 0);
      }
      return d;
    };
    const treasuryDelta = delta(admin.publicKey.toBase58());
    const brandDelta = delta(brand.publicKey.toBase58());
    check("WALLET-ROUTING: treasury (admin wallet) got exactly the 5% fee", treasuryDelta === 2_500_000n, `treasuryΔ=+${fmt(treasuryDelta)} USDC (in fund tx)`);
    check("WALLET-ROUTING: brand paid exactly pool+fee", brandDelta === -52_500_000n, `brandΔ=${fmt(brandDelta)} USDC (in fund tx)`);

    console.log("\n[3] creator applies → brand accepts → on-chain open_deal");
    const apply = await C("POST", `/campaigns/${campaignId}/apply`, { pitch: "[TEST] pitch", proposedRateUsdc: "50000000" });
    check("creator application accepted by API", apply.status === 200);

    const detail1 = await (await fetch(`${API}/api/marketplace/campaigns/${campaignId}`)).json();
    const appId = detail1.applications?.[0]?.id;
    const accept = await B("POST", `/campaigns/${campaignId}/applications/${appId}/accept`);
    check("accept → open_deal on-chain → ACTIVE", accept.status === 200 && !!accept.json.dealId, `openTx=${(accept.json.openTx ?? "").slice(0, 12)}…`);

    const detail2 = await (await fetch(`${API}/api/marketplace/campaigns/${campaignId}`)).json();
    check("deal + 2 milestones in DB, on-chain dealOpened", detail2.deal?.milestones?.length === 2 && detail2.escrowOnChain?.dealOpened === true);
    check("campaign status ACTIVE", detail2.status === "ACTIVE");

    console.log("\n[4] submit deliverable → verification skeleton routes to admin (no auto-pass)");
    const msId = detail2.deal.milestones[0].id;
    const submit = await C("POST", `/milestones/${msId}/submit`, { url: "https://x.com/test/status/123456789" });
    check("submit accepted → VERIFYING", submit.status === 200);
    await sleep(2500);
    const detail3 = await (await fetch(`${API}/api/marketplace/campaigns/${campaignId}`)).json();
    const m0 = detail3.deal.milestones.find((m: any) => m.index === 0);
    check("skeleton verdict: NEEDS_REVIEW (never auto-pays)", m0.status === "NEEDS_REVIEW", `status=${m0.status} conf=${m0.verifyVerdict?.confidence}`);

    console.log("\n[5] dispute → admin resolves 100% to creator → on-chain payout");
    const disp = await C("POST", "/disputes", { dealId: accept.json.dealId, milestoneIndex: 0, reason: "[TEST] deliverable is valid, AI confidence too low" });
    check("dispute opened with SLA", disp.status === 200 && !!disp.json.slaAt);

    const queue = await A("GET", "/admin/disputes");
    const myDispute = (queue.json as any[]).find((d) => d.id === disp.json.disputeId);
    check("dispute visible in admin queue", !!myDispute, `amount=${myDispute ? fmt(BigInt(myDispute.amountUsdc)) : "?"} USDC`);

    const creator0 = await bal(ata(creator.publicKey));
    const resolve = await A("POST", `/admin/disputes/${disp.json.disputeId}/resolve`, { splitBps: 10000 });
    check("admin resolve → on-chain resolve_dispute", resolve.status === 200 && !!resolve.json.resolveTx, `tx=${(resolve.json.resolveTx ?? "").slice(0, 12)}…`);
    await sleep(3000);
    const creatorGot = (await bal(ata(creator.publicKey))) - creator0;
    const vaultAfter = await bal(vaultAta);
    check("WALLET-ROUTING: creator received exactly milestone A", creatorGot === 30_000_000n, `creator +${fmt(creatorGot)} USDC`);
    check("WALLET-ROUTING: vault reduced to remaining milestone", vaultAfter === 20_000_000n, `vault=${fmt(vaultAfter)} USDC`);

    console.log("\n[6] admin refund of the unreleased remainder → brand wallet");
    const { refundOnChain } = await import("../src/services/escrowService");
    const brandBefore = await bal(ata(brand.publicKey));
    const refund = await refundOnChain({ campaignPda: detail2.escrowCampaignPda, brandWallet: brand.publicKey.toBase58(), amount: 20_000_000n });
    await sleep(3000);
    const brandGot = (await bal(ata(brand.publicKey))) - brandBefore;
    check("WALLET-ROUTING: refund landed in brand wallet", brandGot === 20_000_000n, `brand +${fmt(brandGot)} USDC · tx=${(refund.sig ?? "").slice(0, 12)}…`);
    check("vault fully drained (INV-escrow)", (await bal(vaultAta)) === 0n);

    // ── TEST 2: guards — eligibility + 1:1 + replay ─────────────────────────
    console.log("\n[7] guards");
    const apply2 = await C("POST", `/campaigns/${campaignId}/apply`, { pitch: "should fail" });
    check("apply on non-FUNDED campaign rejected", apply2.status === 400);
    const accept2 = await B("POST", `/campaigns/${campaignId}/applications/${appId}/accept`);
    check("second accept rejected (1:1 deal guard)", accept2.status === 400);
    const resolve2 = await A("POST", `/admin/disputes/${disp.json.disputeId}/resolve`, { splitBps: 0 });
    check("re-resolve rejected (already resolved)", resolve2.status === 400);

    // events from the indexer (webhook can't fire locally — index manually)
    const { indexEscrowTransaction } = await import("../src/services/escrowIndexerService");
    await indexEscrowTransaction(fundSig).catch(() => 0);
    if (accept.json.openTx) await indexEscrowTransaction(accept.json.openTx).catch(() => 0);
    if (resolve.json.resolveTx) await indexEscrowTransaction(resolve.json.resolveTx).catch(() => 0);
    if (refund.sig) await indexEscrowTransaction(refund.sig).catch(() => 0);
    const events = await (await fetch(`${API}/api/marketplace/campaigns/${campaignId}/events`)).json();
    check("indexer wrote EscrowEvent rows", Array.isArray(events) && events.length >= 3,
      (events as any[]).map((e) => e.kind).join(", "));
  } finally {
    // ── sweep + cleanup ──────────────────────────────────────────────────────
    console.log("\n[cleanup] sweeping USDC/SOL back + deleting test rows…");
    for (const kp of [brand, creator]) {
      try {
        const a = ata(kp.publicKey);
        const b = await bal(a);
        if (b > 0n) await splTransfer(connection, kp, a, treasuryAta, kp, b);
        try { await closeAccount(connection, kp, a, admin.publicKey, kp); } catch {}
        const sol = await connection.getBalance(kp.publicKey);
        if (sol > 6000) {
          await sendAndConfirmTransaction(connection, new Transaction().add(
            SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: admin.publicKey, lamports: sol - 6000 })
          ), [kp], { commitment: "confirmed" });
        }
      } catch (e: any) { console.log(`  (sweep ${kp.publicKey.toBase58().slice(0, 6)}… skipped: ${e.message?.slice(0, 60)})`); }
    }
    await prisma.campaign.deleteMany({ where: { title: { startsWith: "[TEST]" } } });
    await prisma.brand.deleteMany({ where: { name: { startsWith: "[TEST]" } } });
    await prisma.creator.deleteMany({ where: { handle: { startsWith: "e2e-test-" } } });
    await prisma.$disconnect();
  }

  const treasuryFinal = await bal(treasuryAta);
  console.log(`\n═══ RESULT: ${pass} passed, ${fail} failed ═══`);
  console.log(`USDC balance check — treasury start ${fmt(treasury0)} → end ${fmt(treasuryFinal)} (fee +2.50 stayed in OUR wallet; pool swept back)`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
