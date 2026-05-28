import { randomInt } from "crypto";
import prisma from "../config/database";
import logger from "../config/logger";
import {
  REFERRAL_DEFAULT_BPS,
  REFERRAL_MAX_BPS,
  REFERRAL_CODE_LEN,
  REFERRAL_CODE_ALPHABET,
} from "../config/referral";

// ── Code generation ──────────────────────────────────────────────────────────
function randomCode(): string {
  let s = "";
  for (let i = 0; i < REFERRAL_CODE_LEN; i++) {
    s += REFERRAL_CODE_ALPHABET[randomInt(REFERRAL_CODE_ALPHABET.length)];
  }
  return s;
}

/**
 * Finds the Referrer row for a wallet, or creates one with a fresh unique code.
 * Race-safe: concurrent creates collapse to the existing row; code collisions retry.
 */
export async function getOrCreateReferrer(walletAddress: string) {
  const existing = await prisma.referrer.findUnique({ where: { walletAddress } });
  if (existing) return existing;

  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await prisma.referrer.create({ data: { walletAddress, code: randomCode() } });
    } catch (err: any) {
      if (err?.code === "P2002") {
        const target = (err.meta?.target ?? []) as string[];
        // Lost the race on walletAddress → re-read and return the winner's row.
        if (Array.isArray(target) && target.some((t) => String(t).toLowerCase().includes("wallet"))) {
          const r = await prisma.referrer.findUnique({ where: { walletAddress } });
          if (r) return r;
        }
        // Otherwise a code collision → loop and try a new code.
        continue;
      }
      throw err;
    }
  }
  throw new Error("Failed to generate a unique referral code after retries");
}

/** Effective rate in bps: custom override or default, always clamped to [0, MAX]. */
export function effectivePctBps(referrer: { customPctBps: number | null }): number {
  const raw = referrer.customPctBps ?? REFERRAL_DEFAULT_BPS;
  return Math.max(0, Math.min(REFERRAL_MAX_BPS, raw));
}

/** Maps Creator.status → the label the referrer sees for each referred creator. */
export function ipoStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "PENDING_VERIFICATION":
    case "REVENUE_VERIFIED":
    case "VERIFIED_READY_FOR_IPO":
      return "Pending";
    case "IPO_ACTIVE":
      return "IPO Live";
    case "LISTED":
      return "Trading";
    case "SUSPENDED":
      return "Suspended";
    default:
      return "Not started";
  }
}

// ── Earning creation (called from ipoMonitorJob at the LISTED transition) ─────
/**
 * Creates the CLAIMABLE referral earning for a creator's completed IPO, if that
 * creator was referred. Idempotent via @unique(referredCreatorId).
 *
 * @param listedAt  When provided (backfill path), the attribution MUST predate it
 *                  (ReferralProgram.md F2) — blocks retroactive earnings created by
 *                  late self-attribution. The live hook passes `now`, which always
 *                  passes because attribution is frozen once a wallet leaves DRAFT.
 */
export async function maybeCreateReferralEarning(params: {
  creatorId: string;
  creatorWallet: string;
  presaleSolRaised: bigint;
  listedAt?: Date | null;
}): Promise<boolean> {
  const { creatorId, creatorWallet, presaleSolRaised, listedAt } = params;

  const attribution = await prisma.referralAttribution.findUnique({
    where: { referredWallet: creatorWallet },
  });
  if (!attribution) return false; // not referred → nothing owed
  if (attribution.referrerWallet === creatorWallet) return false; // defensive self-referral guard

  // F2 backfill guard: only honor attributions that existed before the IPO completed.
  if (listedAt && attribution.createdAt.getTime() > listedAt.getTime()) {
    logger.warn(
      "[Referral] skipping retroactive earning: creator %s attributed after LISTED",
      creatorId
    );
    return false;
  }

  if (presaleSolRaised <= 0n) {
    logger.info("[Referral] creator %s raised 0 in presale — no earning", creatorId);
    return false;
  }

  const referrer = await prisma.referrer.findUnique({ where: { id: attribution.referrerId } });
  if (!referrer) return false;

  const pctBps = effectivePctBps(referrer);
  if (pctBps <= 0) return false;

  const amountLamports = (presaleSolRaised * BigInt(pctBps)) / 10_000n;
  if (amountLamports <= 0n) return false;

  try {
    await prisma.referralEarning.create({
      data: {
        referrerId: referrer.id,
        referrerWallet: referrer.walletAddress,
        referredCreatorId: creatorId,
        referredWallet: creatorWallet,
        ipoRaisedLamports: presaleSolRaised,
        pctBps,
        amountLamports,
        status: "CLAIMABLE",
      },
    });
    logger.info(
      "[Referral] earning created: creator %s → referrer %s, %s lamports (%d bps of %s)",
      creatorId,
      referrer.walletAddress,
      amountLamports.toString(),
      pctBps,
      presaleSolRaised.toString()
    );
    return true;
  } catch (err: any) {
    if (err?.code === "P2002") return false; // already created on a prior tick — idempotent
    throw err;
  }
}

// ── Referrer dashboard (GET /api/referrals/me) ────────────────────────────────
export async function getReferralDashboard(walletAddress: string) {
  const referrer = await getOrCreateReferrer(walletAddress);
  const pctBps = effectivePctBps(referrer);

  const attributions = await prisma.referralAttribution.findMany({
    where: { referrerId: referrer.id },
    orderBy: { createdAt: "desc" },
  });
  const referredWallets = attributions.map((a) => a.referredWallet);

  const [creators, earnings] = await Promise.all([
    referredWallets.length
      ? prisma.creator.findMany({
          where: { walletAddress: { in: referredWallets } },
          select: { walletAddress: true, handle: true, displayName: true, avatarUrl: true, status: true },
        })
      : Promise.resolve([] as any[]),
    prisma.referralEarning.findMany({ where: { referrerWallet: walletAddress } }),
  ]);

  const creatorByWallet = new Map(creators.map((c: any) => [c.walletAddress, c]));
  const earningByWallet = new Map(earnings.map((e) => [e.referredWallet, e]));

  const referred = attributions.map((a) => {
    const c: any = creatorByWallet.get(a.referredWallet);
    const e = earningByWallet.get(a.referredWallet);
    return {
      wallet: a.referredWallet,
      handle: c?.handle ?? null,
      displayName: c?.displayName ?? null,
      avatarUrl: c?.avatarUrl ?? null,
      status: c?.status ?? null,
      ipoStatusLabel: ipoStatusLabel(c?.status),
      ipoRaisedLamports: e ? e.ipoRaisedLamports.toString() : null,
      earningLamports: e ? e.amountLamports.toString() : null,
      pctBps: e?.pctBps ?? null,
      earningStatus: e?.status ?? null,
      attributedAt: a.createdAt,
      viaLink: a.viaLink,
    };
  });

  const sum = (st: string) =>
    earnings.filter((e) => e.status === st).reduce((s, e) => s + e.amountLamports, 0n);

  return {
    code: referrer.code,
    pctBps,
    isPartner: referrer.customPctBps != null,
    totalClaimableLamports: sum("CLAIMABLE").toString(),
    totalClaimedLamports: sum("CLAIMED").toString(),
    referred,
  };
}
