// frontend/lib/agency.ts
// Agency + cooperation API client. Mirrors lib/marketplace.ts (imports the shared
// fetchAPI) and lib/api.ts's getCreatorMe 404→null role-probe pattern.

import { fetchAPI } from "./api";
import type { SerializedIx } from "./marketplace";

export interface Agency {
  id: string;
  walletAddress: string;
  name: string;
  logoUrl: string | null;
  bio: string | null;
  status: "INCOMPLETE" | "ACTIVE" | "VERIFIED" | "SUSPENDED";   // Trust-Gate (§5.5.1 / F1.1)
  vatId?: string | null;                                        // + legalName/country/website/registrationNo (VERIFIED-Stufe)
}

export interface AgencyRosterEntry {
  id: string;                 // AgencyCreator.id
  status: "PENDING" | "ACTIVE" | "REVOKED" | "EXPIRED";
  initiatedBy: "AGENCY" | "CREATOR";
  commissionBps: number;
  creator: { id: string; handle: string; displayName: string; avatarUrl: string | null };
}

export interface AgencyManagedDeal {
  id: string;                 // Deal.id
  campaignId: string;
  title: string;
  brand: string;
  status: string;
  totalUsdc: string;          // raw USDC (6 decimals), like the rest of the marketplace
  releasedUsdc: string;       // raw USDC actually released so far (compute-on-read basis)
  agencyCommissionBps: number | null; // snapshot on the Deal (L2/L3)
  dealCutPaidUsdc?: string;   // on-chain-PAID agency cut, re-derived (Phase B)
  creator: { handle: string; displayName: string; avatarUrl: string | null };
}

export interface AgencyQuestClaim {
  campaignId: string;
  title: string;
  brand: string;
  amountUsdc: string;        // raw USDC (6 decimals)
  claimed: boolean;
  claimTx: string | null;
}

export interface AgencyPendingInvite {
  id: string;
  email: string;                 // email-only (unregistered — not yet on Klout)
  commissionBps: number;
  status: "PENDING" | "EMAILED" | "REMINDED";
  createdAt: string;
}
export interface AgencyEarningsByCreator {
  creator: { handle: string; displayName: string; avatarUrl: string | null };
  dealCount: number;
  commissionBps: number;       // the creator's current agreed commission (0 if no active link)
  earnedUsdc: string;          // Σ on-chain-paid DEAL cut for this creator (raw USDC, 6 decimals)
}
export interface AgencyPayment {
  creator: { handle: string; displayName: string; avatarUrl: string | null };
  dealTitle: string;
  brand: string;
  milestoneIndex: number;
  amountUsdc: string;          // the cut paid to the agency in this release (raw USDC)
  tx: string | null;           // on-chain release tx signature
  at: string | null;           // ISO timestamp
  campaignId: string | null;
}
export interface AgencyDashboard {
  agency: Agency;
  roster: AgencyRosterEntry[];
  pendingInvites?: AgencyPendingInvite[];   // unregistered email invites (shown in the same roster list)
  deals: AgencyManagedDeal[];
  earningsByCreator?: AgencyEarningsByCreator[];  // per-creator on-chain-paid deal cut
  payments?: AgencyPayment[];                     // individual payout lines (deal cuts, with tx)
  totalDealCutPaidOnChainUsdc?: string;
  questClaims?: AgencyQuestClaim[];          // ON-CHAIN claimable quest cuts (Phase C)
  questCutClaimableUsdc?: string;
  questCutClaimedUsdc?: string;
}

// Build the agency's quest-cut claim instructions (the agency signs + sends them).
export const agencyQuestClaimInit = (campaignId: string) =>
  fetchAPI<{ instructions: SerializedIx[] }>(`/api/agencies/quest-claims/${campaignId}/claim-init`, { method: "POST", body: JSON.stringify({}) });

// 404 = authenticated but not an agency → real "no agency" answer.
// 401/403 (JWT not issued yet) or network → rethrow so callers keep cache & retry
// on klout:auth-changed (identical contract to getCreatorMe, lib/api.ts:281–291).
export async function getAgencyMe(): Promise<Agency | null> {
  try {
    return await fetchAPI<Agency>("/api/agencies/me");
  } catch (e) {
    if ((e as { status?: number })?.status === 404) return null;
    throw e;
  }
}

export async function initAgency(data: { name: string; notificationEmail?: string; logoUrl?: string; bio?: string }) {
  return fetchAPI<Agency>("/api/agencies/init", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export const getAgencyDashboard = () => fetchAPI<AgencyDashboard>("/api/agencies/dashboard");  // F1.7: full dashboard DTO (roster + managed deals); /roster/* bleibt für Mutationen

// ── Roster mutations (invite / respond / revoke) ─────────────────────────────
export const inviteToRoster = (body: { creatorHandleOrWallet: string; commissionBps: number; message?: string }) =>
  fetchAPI<{ ok: boolean; linkId: string }>("/api/agencies/roster/invite", { method: "POST", body: JSON.stringify(body) });

export const respondToRosterInvite = (linkId: string, accept: boolean) =>
  fetchAPI<{ ok: boolean; status: string }>(`/api/agencies/roster/${linkId}/respond`, { method: "POST", body: JSON.stringify({ accept }) });

export const revokeRosterLink = (linkId: string) =>
  fetchAPI<{ ok: boolean; status: string }>(`/api/agencies/roster/${linkId}/revoke`, { method: "POST", body: JSON.stringify({}) });

// Agency retracts an unconverted email-only invite (typo / wrong %). Removes the pending row.
export const revokePendingInvite = (id: string) =>
  fetchAPI<{ ok: boolean }>(`/api/agencies/pending-invites/${id}/revoke`, { method: "POST", body: JSON.stringify({}) });

// ── Creator-side: my own agency relationship (shown + managed in marketplace/my-deals) ───────
export interface MyAgencyLink {
  id: string;                                        // AgencyCreator.id (pass to respond/revoke)
  status: "ACTIVE" | "PENDING";
  commissionBps: number;
  initiatedBy: "AGENCY" | "CREATOR";
  agency: { id: string; name: string; logoUrl: string | null };
}
export const getMyAgencyLinks = () => fetchAPI<{ links: MyAgencyLink[] }>("/api/agencies/roster/mine");

// ── Bulk-roster + invite-links (§F1.7) ───────────────────────────────────────
export interface BulkRow { email: string; displayName?: string }
export interface BulkSummary {
  invited: string[]; emailed: string[]; pending: string[]; skippedRepresented: string[]; invalidRows: string[];
}
export const bulkInvite = (body: { commissionBps: number; attestation: boolean; rows: BulkRow[] }) =>
  fetchAPI<{ ok: boolean; summary: BulkSummary }>("/api/agencies/roster/bulk", { method: "POST", body: JSON.stringify(body) });

export interface InviteLink {
  id: string; token: string; url: string; mode: "OPEN" | "TARGETED";
  commissionBps: number; message: string | null; uses: number; accepted: number; pending: number;
  revoked: boolean; expiresAt: string | null; maxUses: number | null; createdAt: string;
}
export const createInviteLink = (body: { mode?: "OPEN" | "TARGETED"; commissionBps: number; message?: string; attestation: boolean; targetPlatform?: string; targetHandle?: string; expiresAt?: string; maxUses?: number }) =>
  fetchAPI<{ ok: boolean; token: string; url: string }>("/api/agencies/invite-links", { method: "POST", body: JSON.stringify(body) });

export const listInviteLinks = () => fetchAPI<{ links: InviteLink[] }>("/api/agencies/invite-links");

export const revokeInviteLink = (id: string) =>
  fetchAPI<{ ok: boolean; revoked: boolean }>(`/api/agencies/invite-links/${id}/revoke`, { method: "POST", body: JSON.stringify({}) });

export interface PublicInvite {
  valid: boolean; agencyId: string; agencyName: string; logoUrl: string | null;
  commissionBps: number; message: string | null; mode: "OPEN" | "TARGETED";
}
// PUBLIC — no auth. 404 → invalid token.
export const getInvite = (token: string) => fetchAPI<PublicInvite>(`/api/agencies/invite/${token}`);

// Wallet-auth. Registered creator → { ok, linkId } (link goes ACTIVE — the click is the confirmation);
// no profile yet → { needsOnboarding: true } (frontend onboards, carrying the token).
export const acceptInvite = (token: string) =>
  fetchAPI<{ ok?: boolean; linkId?: string; needsOnboarding?: boolean }>(`/api/agencies/invite/${token}/accept`, { method: "POST", body: JSON.stringify({}) });

export const reportAgency = (agencyId: string, reason?: string) =>
  fetchAPI<{ ok: boolean }>(`/api/agencies/${agencyId}/report`, { method: "POST", body: JSON.stringify({ reason }) });

export const blockAgency = (agencyId: string) =>
  fetchAPI<{ ok: boolean; blocked: boolean }>(`/api/agencies/${agencyId}/block`, { method: "POST", body: JSON.stringify({}) });

// Agency logo: presigned direct-to-R2 upload — reuses the BRAND logo endpoint
// (same R2 bucket + allowlist; no new backend route needed for the upload itself).
export async function uploadAgencyLogo(file: File): Promise<string> {
  const presign = await fetchAPI<{ uploadUrl: string; logoUrl: string }>(
    `/api/marketplace/brands/logo-upload-url?contentType=${encodeURIComponent(file.type)}`
  );
  const putRes = await fetch(presign.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
  if (!putRes.ok) throw new Error(`Upload failed: ${putRes.status}`);
  return presign.logoUrl;
}

// ── Cooperation requests (mutual outreach, L7) ───────────────────────────────
export interface CooperationRequest {
  id: string;
  fromWallet: string;
  fromType: "BRAND" | "CREATOR" | "AGENCY";
  toWallet: string;
  toType: "BRAND" | "CREATOR" | "AGENCY";
  message: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "EXPIRED";
  createdAt: string;
  direction: "incoming" | "outgoing";
}

export const sendCooperationRequest = (body: { toWallet: string; message: string; campaignId?: string }) =>
  fetchAPI<{ ok: boolean; id: string }>("/api/cooperations", { method: "POST", body: JSON.stringify(body) });

export const getMyCooperations = () => fetchAPI<CooperationRequest[]>("/api/cooperations/me");

export const respondToCooperation = (id: string, accept: boolean) =>
  fetchAPI<{ ok: boolean }>(`/api/cooperations/${id}/respond`, { method: "POST", body: JSON.stringify({ accept }) });
