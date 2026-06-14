// Marketplace API client + wallet-signing helper.
// All amounts cross the API as strings of raw USDC (6 decimals).

import { Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import { fetchAPI } from "./api";

export const fmtUsdc = (raw: string | number | null | undefined, digits = 0): string => {
  if (raw == null) return "$0";
  const n = Number(raw) / 1e6;
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 2) }).replace(/\.00$/, "");
};
export const toRawUsdc = (human: string | number): string =>
  String(Math.round(Number(human || 0) * 1e6));

// ── types (mirror routes/marketplace.ts serializers) ─────────────────────────

export type SerializedIx = {
  programId: string;
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
};

// ── platform capability matrix — MIRRORS backend/services/platformCapabilities.ts
//    (single source of truth, P9). Only offer what the engine can actually verify.
export type MilestoneMetric = "POSTED" | "LIKES" | "VIEWS" | "COMMENTS" | "SHARES";
export type RequiredElements = { hashtag?: string; cashtag?: string; mention?: string; link?: string; media?: "video" | "image" | "post" };

export const DEAL_PLATFORMS = ["X", "YOUTUBE", "TIKTOK"] as const;

// milestone metrics offerable per platform (label shown in the dropdown)
export const PLATFORM_METRIC_OPTIONS: Record<string, { v: MilestoneMetric; label: string }[]> = {
  X:       [{ v: "POSTED", label: "Delivery (just post)" }, { v: "LIKES", label: "Likes" }, { v: "VIEWS", label: "Views" }, { v: "COMMENTS", label: "Replies" }, { v: "SHARES", label: "Reposts" }],
  YOUTUBE: [{ v: "POSTED", label: "Delivery (just post)" }, { v: "VIEWS", label: "Views" }, { v: "LIKES", label: "Likes" }, { v: "COMMENTS", label: "Comments" }],
  TIKTOK:  [{ v: "POSTED", label: "Delivery (just post)" }, { v: "VIEWS", label: "Views" }, { v: "LIKES", label: "Likes" }, { v: "COMMENTS", label: "Comments" }, { v: "SHARES", label: "Shares" }],
};

// quest content-predicate task types per platform
// only verifiable types — RETWEET/QUOTE/REPLY dropped (no verifier); FOLLOW kept (followings check)
export const PLATFORM_TASK_OPTIONS: Record<string, string[]> = {
  X: ["FOLLOW", "POST_HASHTAG", "POST_CASHTAG", "POST_MENTION", "POST_LINK", "POST_IMAGE", "POST_VIDEO"],
  YOUTUBE: ["POST_HASHTAG", "POST_MENTION", "POST_LINK", "POST_VIDEO"],
  TIKTOK: ["POST_HASHTAG", "POST_MENTION", "POST_VIDEO"],
  TELEGRAM: ["TELEGRAM_JOIN"],
};

// which required-element fields a platform can verify (drives the Brief step).
// media only on X — YouTube/TikTok are inherently video (no image/plain-post).
export const PLATFORM_ELEMENT_FIELDS: Record<string, (keyof RequiredElements)[]> = {
  X: ["hashtag", "cashtag", "mention", "link", "media"],
  YOUTUBE: ["hashtag", "mention", "link"],
  TIKTOK: ["hashtag", "mention"],
};
export const PLATFORM_MEDIA_OPTIONS: Record<string, { v: string; label: string }[]> = {
  X: [{ v: "", label: "Media type — any" }, { v: "video", label: "Must be a video" }, { v: "image", label: "Must contain an image" }, { v: "post", label: "Plain post" }],
};

export interface MktBrand {
  id: string; name: string; logoUrl: string | null; bio: string | null;
  category: string | null; socials: Record<string, string>; walletAddress: string;
  since?: string; spendUsdc?: string; campaigns?: number; live?: number; creators?: number;
}

export interface MktTask {
  id: string; type: string; platform: string; params: Record<string, unknown>;
  aiGuidelines: string | null; required: boolean; sortOrder: number;
}

export interface MktMilestone {
  id: string; index: number; title: string; amountUsdc: string;
  deadline: string | null; releaseEligibleAt: string | null; status: string;
  evidence: { url?: string; kind?: string } | null;
  verifyVerdict: MktVerdict | null;
  metric: { label?: string; target?: number; current?: number; pct?: number } | null;
  releaseTx: string | null; approvedAt: string | null;
}

export interface MktVerdict {
  pass: boolean; retryable?: boolean; source: string; reason: string;
  predicates: { label: string; pass: boolean; detail: string }[];
  // x402 C′: on-chain verification anchor tx (present once values were anchored)
  verifyTx?: string; verdictHash16?: string;
  // V2: non-binding AI opinion on the media (display only, never gates pass)
  visionOpinion?: { checked: boolean; match: boolean | null; opinion: string | null; scope: string | null };
}

export interface MktApplication {
  id: string; creatorId: string; handle: string; displayName: string;
  avatarUrl: string | null; score: number; initiatedBy: "CREATOR" | "BRAND";
  pitch: string | null; proposedRateUsdc: string | null; status: string;
}

export interface MktCampaign {
  id: string; brandId: string; brand?: MktBrand;
  mode: "DEAL" | "QUEST"; title: string; description: string;
  category: string | null; platforms: string[]; budgetUsdc: string;
  feeBpsSnapshot: number; status: string; startAt: string | null; endAt: string | null;
  eligibilityMinFollowers: string | null; eligibilityMinScore: number | null;
  aiGuidelines: string | null; openApply: boolean;
  milestonesDef: { title: string; amountUsdc: string; deadline?: string; metric?: string; threshold?: string }[] | null;
  requiredElements: RequiredElements | null;
  questType: string | null; winnerCount: number | null;
  questClaimWindowEnd: string | null; merkleRoot: string | null;
  escrowCampaignPda: string | null; vaultAta: string | null; campaignIndex: string | null;
  createdAt: string; tasks?: MktTask[];
  _counts?: { applications?: number; participations?: number };
  // detail-only
  applications?: MktApplication[];
  participantRoster?: { handle: string; displayName: string; avatarUrl: string | null; status: string }[];
  // brand-only off-platform outreach (PendingInvites) — never exposed publicly
  pendingInvites?: { platform: string; handle: string; status: string; emailed: boolean; contactEmail: string | null; emailSentAt: string | null; createdAt: string; displayName: string | null; avatarUrl: string | null }[];
  mySubmissions?: { taskId: string; status: string; verdict: MktVerdict | null; postUrl: string | null }[];
  deal?: {
    id: string; creatorId: string; handle: string; displayName: string;
    totalUsdc: string; status: string; deadline: string | null; milestones: MktMilestone[];
  } | null;
  participants?: number;
  claimedWinners?: number;
  escrowOnChain?: { totalAmount: string; releasedAmount: string; feePaid: string; vault: string; dealOpened: boolean } | null;
}

export interface MktStats {
  openCampaigns: number; escrowLockedUsdc: string; paidToCreatorsUsdc: string; brands: number;
}

export interface MktHireCreator {
  id: string; handle: string; displayName: string; avatarUrl: string | null;
  category: string | null; status: string; score: number;
  kloutScore: number | null; kloutScoreTier: string | null;
  dealReputationModifier: number; dealsCompleted: number;
  dealsDisputedAgainst: number; dealsNoShow: number;
  hireRateUsdc: string | null; hireServices: string[]; hireBlurb: string | null;
  verifiedRevenue: boolean;
}

export interface MktMe {
  creator: { id: string; handle: string; displayName: string; avatarUrl: string | null; canAcceptDeals: boolean; score: number; dealsCompleted: number; hireRateUsdc: string | null; hireServices: string[]; hireBlurb: string | null };
  invites: { id: string; campaignId: string; title: string; brand: string; brandLogoUrl: string | null; pitch: string | null; proposedRateUsdc: string | null }[];
  applications: { id: string; campaignId: string; title: string; brand: string; proposedRateUsdc: string | null; status: string }[];
  deals: { id: string; campaignId: string; title: string; brand: string; brandLogoUrl: string | null; totalUsdc: string; status: string; milestones: MktMilestone[] }[];
  questWins: { campaignId: string; title: string; brand: string; amountUsdc: string; claimed: boolean; claimTx: string | null; merkleProof: string[] }[];
  payouts: { campaign: string | undefined; kind: string; amountUsdc: string | null; tx: string; timestamp: string }[];
}

export interface MktEscrowEvent {
  kind: string; amountUsdc: string | null; txSignature: string; slot: string; timestamp: string;
}

// ── reads ────────────────────────────────────────────────────────────────────

export const getMktStats = () => fetchAPI<MktStats>("/api/marketplace/stats");
export const getMktCampaigns = (q: { mode?: string; status?: string; category?: string; sort?: string } = {}) => {
  const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]);
  return fetchAPI<MktCampaign[]>(`/api/marketplace/campaigns${p.size ? `?${p}` : ""}`);
};
export const getMktCampaign = (id: string) => fetchAPI<MktCampaign>(`/api/marketplace/campaigns/${id}`);
export const getMktCampaignEvents = (id: string) => fetchAPI<MktEscrowEvent[]>(`/api/marketplace/campaigns/${id}/events`);
export const getMktBrands = () => fetchAPI<MktBrand[]>("/api/marketplace/brands");
export const getMktBrand = (id: string) => fetchAPI<MktBrand & { campaigns: MktCampaign[]; workedWith: { handle: string; displayName: string; avatarUrl: string | null }[] }>(`/api/marketplace/brands/${id}`);
export const getMktHireCreators = (q: { q?: string; category?: string; minScore?: string } = {}) => {
  const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]);
  return fetchAPI<MktHireCreator[]>(`/api/marketplace/creators${p.size ? `?${p}` : ""}`);
};
export const getMktDiscoverCreators = () => fetchAPI<{ platform: string; handle: string; displayName: string | null; avatarUrl: string | null; followers: string | null; category: string | null; score: number | null; scoreTier: string | null; discoverable: true }[]>("/api/marketplace/creators/discover");
export const getMktHireProfile = (handle: string) =>
  fetchAPI<MktHireCreator & { kloutScorePillars: unknown; kloutVerdict: string | null; verifiedEarnedUsdc: string; completedDeals: { campaignId: string; title: string; brand: string; brandLogoUrl: string | null; category: string | null; budgetUsdc: string; status: string }[] }>(`/api/marketplace/creators/${handle}`);
export const getMktLeaderboard = () =>
  fetchAPI<{ creators: { handle: string; displayName: string; avatarUrl: string | null; dealsCompleted: number; earningsUsdc: string; fulfilmentPct: number }[]; brands: { id: string; name: string; logoUrl: string | null; category: string | null; spendUsdc: string; campaigns: number }[] }>("/api/marketplace/leaderboard");
export const getMktMe = () => fetchAPI<MktMe>("/api/marketplace/me");
export const getMktMyBrand = () => fetchAPI<MktBrand & { campaigns: MktCampaign[] }>("/api/marketplace/brands/me/profile");

// ── writes ───────────────────────────────────────────────────────────────────

const post = <T,>(path: string, body?: unknown) =>
  fetchAPI<T>(path, { method: "POST", ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });

export const upsertMktBrand = (b: { name: string; logoUrl?: string; bio?: string; category?: string; socials?: Record<string, string> }) =>
  post<MktBrand>("/api/marketplace/brands", b);

// Brand logo: presigned direct-to-R2 upload (mirrors the creators' avatar flow).
// Returns the public logoUrl to persist via upsertMktBrand.
export async function uploadBrandLogo(file: File): Promise<string> {
  const presign = await fetchAPI<{ uploadUrl: string; logoUrl: string }>(
    `/api/marketplace/brands/logo-upload-url?contentType=${encodeURIComponent(file.type)}`
  );
  const putRes = await fetch(presign.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
  if (!putRes.ok) throw new Error(`Upload failed: ${putRes.status}`);
  return presign.logoUrl;
}

export const createMktCampaign = (c: Record<string, unknown>) =>
  post<{ id: string; status: string }>("/api/marketplace/campaigns", c);

export const fundInit = (campaignId: string) =>
  post<{ campaignIndex: string; campaignPda: string; vaultAta: string; instructions: SerializedIx[]; poolUsdc: string; feeUsdc: string; totalToFundUsdc: string }>(`/api/marketplace/campaigns/${campaignId}/fund-init`);

export const fundConfirm = (
  campaignId: string,
  signature: string,
  onChain?: { campaignPda: string; campaignIndex: string; vaultAta: string },
) =>
  post<{ ok: boolean; status: string }>(`/api/marketplace/campaigns/${campaignId}/fund-confirm`, { signature, ...onChain });

// Brand cancels a funded, not-yet-accepted campaign → admin-signed on-chain refund
// of the escrow back to the brand (5% fee non-refundable).
export const cancelRefundCampaign = (campaignId: string) =>
  post<{ ok: boolean; status: string; refundedUsdc: string; signature: string | null }>(`/api/marketplace/campaigns/${campaignId}/cancel-refund`);

export const inviteCreator = (campaignId: string, body: { handle: string; message?: string; rateUsdc?: string }) =>
  post<{ ok: boolean; applicationId: string }>(`/api/marketplace/campaigns/${campaignId}/invite`, body);

export const applyToCampaign = (campaignId: string, body: { pitch?: string; proposedRateUsdc?: string }) =>
  post<{ ok: boolean; applicationId: string }>(`/api/marketplace/campaigns/${campaignId}/apply`, body);

export const respondToInvite = (applicationId: string, action: "accept" | "decline") =>
  post<{ ok: boolean; dealId?: string; status?: string }>(`/api/marketplace/applications/${applicationId}/respond`, { action });

export const acceptApplication = (campaignId: string, appId: string) =>
  post<{ ok: boolean; dealId: string; openTx: string | null }>(`/api/marketplace/campaigns/${campaignId}/applications/${appId}/accept`);

export const rejectApplication = (campaignId: string, appId: string) =>
  post<{ ok: boolean }>(`/api/marketplace/campaigns/${campaignId}/applications/${appId}/reject`);

export const participateInQuest = (campaignId: string) =>
  post<{ ok: boolean }>(`/api/marketplace/campaigns/${campaignId}/participate`);

export const submitMilestone = (milestoneId: string, url: string) =>
  post<{ ok: boolean; status: string }>(`/api/marketplace/milestones/${milestoneId}/submit`, { url });

export const submitTask = (taskId: string, url: string) =>
  post<{ ok: boolean; submissionId: string; status: string }>(`/api/marketplace/tasks/${taskId}/submit`, { url });

export const verifyTelegramTask = (taskId: string) =>
  post<{ ok: boolean; joined: boolean; detail: string }>(`/api/marketplace/tasks/${taskId}/verify-telegram`);

export const getTelegramLink = () =>
  fetchAPI<{ link: string | null; linked: boolean }>("/api/marketplace/me/telegram-link");

export const claimInit = (campaignId: string) =>
  post<{ instructions: SerializedIx[] }>(`/api/marketplace/campaigns/${campaignId}/claim-init`);

export const reclaimInit = (campaignId: string) =>
  post<{ instructions: SerializedIx[] }>(`/api/marketplace/campaigns/${campaignId}/reclaim-init`);

// ── Multi-creator bundle (§22.1) ──────────────────────────────────────────────
export const createMktBundle = (body: Record<string, unknown>) =>
  post<{ briefGroupId: string; legs: { campaignId: string; handle: string; budgetUsdc: string }[]; totalPoolUsdc: string; feeUsdc: string }>("/api/marketplace/campaigns/bundle", body);

export const bundleFundInit = (groupId: string) =>
  post<{ instructions: SerializedIx[]; legs: { campaignId: string; campaignPda: string }[]; poolUsdc: string; feeUsdc: string; totalToFundUsdc: string }>(`/api/marketplace/campaigns/bundle/${groupId}/fund-init`);

export const bundleFundConfirm = (groupId: string, signature: string) =>
  post<{ ok: boolean; confirmed: number; total: number }>(`/api/marketplace/campaigns/bundle/${groupId}/fund-confirm`, { signature });

export const getMktBundle = (groupId: string) =>
  fetchAPI<{ briefGroupId: string; title: string; brand: string; totalPoolUsdc: string; legs: { campaignId: string; status: string; budgetUsdc: string; creator: string | null; dealStatus: string | null; milestones: { index: number; title: string; amountUsdc: string; status: string }[] }[] }>(`/api/marketplace/campaigns/bundle/${groupId}`);

// ── Discovery outreach (§22.2) ────────────────────────────────────────────────
export const resolveDiscoveryEmail = (platform: string, handle: string) =>
  post<{ email: string | null; source: string | null; fromCache: boolean; usedHeadless: boolean }>(`/api/marketplace/discovery/${platform}/${encodeURIComponent(handle)}/resolve-email`);

export const inviteDiscoveryCreator = (platform: string, handle: string, body: { offerUsdc?: string; message?: string; campaignId?: string }) =>
  post<{ inviteId: string; email: string | null; emailed: boolean; emailSource: string | null; claimUrl: string; selfSend: { x: string; mailto: string | null; copy: string } }>(`/api/marketplace/discovery/${platform}/${encodeURIComponent(handle)}/invite`, body);

export const claimDiscoveryProfile = (platform: string, handle: string) =>
  post<{ ok: boolean; claimed: boolean; invitesConverted: number }>("/api/marketplace/discovery/claim", { platform, handle });

export const getDiscoverProfile = (platform: string, handle: string) =>
  fetchAPI<{
    platform: string; handle: string; displayName: string | null; avatarUrl: string | null;
    followers: string | null; category: string | null; score: number | null; scoreTier: string | null;
    pillars: { label: string; value: number }[] | null; valuationUsd: string | null;
    hasEmail: boolean; claimed: boolean; lookupCount: number;
  }>(`/api/marketplace/discover/${platform}/${encodeURIComponent(handle)}`);

export const openDispute = (body: { dealId?: string; campaignId?: string; milestoneIndex?: number; reason: string }) =>
  post<{ ok: boolean; disputeId: string; slaAt: string }>("/api/marketplace/disputes", body);

export const getAdminDisputes = () => fetchAPI<any[]>("/api/marketplace/admin/disputes");
export const resolveDispute = (id: string, splitBps: number) =>
  post<{ ok: boolean; resolveTx: string | null }>(`/api/marketplace/admin/disputes/${id}/resolve`, { splitBps });

// ── wallet signing of backend-built instructions ─────────────────────────────

export async function signAndSendInstructions(
  wallet: WalletContextState,
  connection: Connection,
  ixs: SerializedIx[]
): Promise<string> {
  if (!wallet.publicKey || !wallet.sendTransaction) throw new Error("Wallet not connected");
  const tx = new Transaction();
  for (const i of ixs) {
    tx.add(new TransactionInstruction({
      programId: new PublicKey(i.programId),
      keys: i.keys.map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
      data: Buffer.from(i.data, "base64"),
    }));
  }
  tx.feePayer = wallet.publicKey;
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  const sig = await wallet.sendTransaction(tx, connection);
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  return sig;
}
