// Shared agency invite-link consume helpers — used by BOTH consume paths (POST /invite/:token/accept
// in routes/agencies.ts AND the onboarding-carrier conversion in routes/valuation.ts) so the TARGETED
// gate and the atomic use-reservation can never drift apart between the two again (review fix).
import prisma from "../config/database";

export const normHandle = (h: string) => (h || "").trim().replace(/^@/, "").toLowerCase();

// TARGETED invite links must bind ONLY the intended creator — a leaked/reshared one-shot token
// cannot rope in a different registered creator. OPEN links bind anyone (by design). The claimer
// proves ownership of targetPlatform/targetHandle via a claimed discovery row or a connected handle.
export async function verifyTargetedLinkOwnership(
  link: { mode: string; targetPlatform: string | null; targetHandle: string | null },
  creatorId: string
): Promise<boolean> {
  if (link.mode !== "TARGETED") return true;
  const tp = link.targetPlatform;
  const th = normHandle(link.targetHandle || "");
  if (!tp || !th) return false;
  const claimedDisc = await prisma.discoveryCreator.findFirst({
    where: { platform: tp as any, handle: { equals: th, mode: "insensitive" }, claimedByCreatorId: creatorId },
    select: { id: true },
  });
  if (claimedDisc) return true;
  const full = await prisma.creator.findUnique({
    where: { id: creatorId },
    select: { xHandle: true, instagramHandle: true, tiktokHandle: true, youtubeChannelId: true, handle: true },
  });
  const fieldVal =
    tp === "X" ? full?.xHandle :
    tp === "INSTAGRAM" ? full?.instagramHandle :
    tp === "TIKTOK" ? full?.tiktokHandle :
    tp === "YOUTUBE" ? (full?.youtubeChannelId || full?.handle) :
    null;
  return !!fieldVal && normHandle(fieldVal) === th;
}

// Atomically reserve ONE use of an invite link BEFORE forming a roster link — the conditional
// updateMany (uses < maxUses) makes concurrent consumers unable to exceed maxUses, and it also
// counts a use even when a prior PENDING row is reused. Returns true if a slot was reserved; roll
// it back with releaseInviteLinkUse if the roster link cannot actually be formed.
export async function reserveInviteLinkUse(linkId: string, maxUses: number | null): Promise<boolean> {
  const reserved = await prisma.agencyInviteLink.updateMany({
    where: { id: linkId, revoked: false, ...(maxUses != null ? { uses: { lt: maxUses } } : {}) },
    data: { uses: { increment: 1 } },
  });
  return reserved.count === 1;
}

export async function releaseInviteLinkUse(linkId: string): Promise<void> {
  await prisma.agencyInviteLink.update({ where: { id: linkId }, data: { uses: { decrement: 1 } } }).catch(() => {});
}
