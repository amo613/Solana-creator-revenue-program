const API_BASE = process.env.NEXT_PUBLIC_API_URL;
const CSRF_STORAGE_KEY = "csrf_token";
const JWT_STORAGE_KEY = "jwt_token";

function getStoredJwt(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(JWT_STORAGE_KEY);
}

/** CSRF token: from sessionStorage (cross-origin) or from cookie (same-origin) */
function getCsrfToken(): string | null {
  if (typeof window === "undefined") return null;
  const fromStorage = sessionStorage.getItem(CSRF_STORAGE_KEY);
  if (fromStorage) return fromStorage;
  const match = document.cookie.match(/(?:^|; )csrf_token=([^;]+)/);
  return match ? match[1].trim() : null;
}

export async function fetchAPI<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${API_BASE}${path}`;
  const method = (options.method || "GET").toUpperCase();
  const needsCsrf = ["POST", "PUT", "DELETE", "PATCH"].includes(method);

  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(options.headers as Record<string, string>),
  };
  const jwt = getStoredJwt();
  if (jwt) {
    headers["Authorization"] = `Bearer ${jwt}`;
  } else if (needsCsrf) {
    const csrf = getCsrfToken();
    if (csrf) headers["X-CSRF-Token"] = csrf;
  }

  const { headers: _omit, ...restOptions } = options;
  const res = await fetch(url, {
    ...restOptions,
    credentials: restOptions.credentials ?? "include",
    headers,
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: res.statusText }));
    const err = new Error(error.error || `API error: ${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json();
}

// Auth
export async function getChallenge(wallet: string) {
  return fetchAPI<{ message: string; nonce: string }>(
    `/api/auth/challenge/${wallet}`
  );
}

export async function verifySignature(wallet: string, signature: number[]) {
  const data = await fetchAPI<{ success: boolean; wallet: string; token: string; csrfToken?: string }>(
    "/api/auth/verify",
    {
      method: "POST",
      body: JSON.stringify({ wallet, signature }),
    }
  );
  if (data.token && typeof window !== "undefined") {
    localStorage.setItem(JWT_STORAGE_KEY, data.token);
  }
  if (data.csrfToken && typeof sessionStorage !== "undefined") {
    sessionStorage.setItem(CSRF_STORAGE_KEY, data.csrfToken);
  }
  return data;
}

export async function logout() {
  try {
    await fetchAPI<{ success: boolean }>("/api/auth/logout", { method: "POST" });
  } finally {
    if (typeof window !== "undefined") localStorage.removeItem(JWT_STORAGE_KEY);
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(CSRF_STORAGE_KEY);
  }
}

export async function getMe() {
  return fetchAPI<{ wallet: string; authenticated: boolean }>("/api/auth/me");
}

// Creators – types for API responses
export interface CreatorSummary {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
  status: string;
  offeredPct?: number | null;
  offeredShares?: string | null;
  tokenMint?: string | null;
  ipoPricePerShareLamports?: string | null;
  metrics?: Array<{
    platform: string;
    subscribers: string;
    avgViews: string;
    avgLikes: string;
    avgComments: string;
    engagementRate: number;
    estimatedRevenueUsd?: number | null;
    rpmUsd?: number | null;
    watchTimeHours?: number | null;
    impressions?: string | null;
    xVerified?: boolean | null;
    xListedCount?: number | null;
    xAvgRetweets?: number | null;
  }>;
  revenueVerificationLevel?: "NONE" | "VERIFIED" | "ELITE";
  rank?: number | null;
  volume7dLamports?: string | null;
  marketProgramVersion?: string | null;
  category?: string | null;
  retentionTier?: string | null;
  dividendStreak?: number | null;
  consecutiveDefaults?: number | null;
  lastDefaultAt?: string | null;
  feeAutoRouteEnabled?: boolean | null;
  [key: string]: unknown;
}

export interface Creator extends CreatorSummary {
  walletAddress?: string;
  youtubeChannelId?: string | null;
  xHandle?: string | null;
  tiktokOpenId?: string | null;
  tiktokHandle?: string | null;
  instagramHandle?: string | null;
  declaredMonthlyRevenueCents?: string | null;
  revenueProofUrls?: string[];
  ipoEndAt?: string | null;
  poolStatePda?: string | null;
  raydiumPoolId?: string | null;
  dividendRounds?: unknown[];
  preLaunchEnabled?: boolean;
  preLaunchAt?: string | null;
  preLaunchTagline?: string | null;
  totalVerifiedRevenueUsdc?: string | null;
  discordLink?: string | null;
  telegramLink?: string | null;
  communityMinShares?: string | null;
  discussionMinShares?: string | null;
  presaleProgressPct?: number | null;
  vestingAccountPda?: string | null;
  ammLiveAt?: string | null;
}

export async function getCreators(page = 1, limit = 20, status?: string, sort?: string, category?: string) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (status) params.set("status", status);
  if (sort) params.set("sort", sort);
  if (category) params.set("category", category);
  return fetchAPI<{
    creators: (CreatorSummary & { rank?: number; volume7dLamports?: string | null })[];
    total: number;
    page: number;
    pages: number;
    sort?: string;
  }>(`/api/creators?${params}`);
}

export async function getCreator(handle: string) {
  return fetchAPI<Creator>(`/api/creators/${encodeURIComponent(handle)}`);
}

export async function getSimilarCreators(handle: string) {
  return fetchAPI<{ similar: CreatorSummary[] }>(`/api/creators/${encodeURIComponent(handle)}/similar`);
}

export interface CreatorByMint {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
  tokenMint: string;
  status: string;
  raydiumPoolId: string | null;
  ipoPricePerShareLamports?: string | null;
}

export async function getCreatorByMint(mint: string) {
  return fetchAPI<CreatorByMint>(`/api/creators/by-mint/${encodeURIComponent(mint)}`).catch(() => {
    return null;
  });
}

export async function getCreatorsByMints(mints: string[]) {
  if (mints.length === 0) return {};
  const CHUNK = 50;
  const chunks: string[][] = [];
  for (let i = 0; i < mints.length; i += CHUNK) chunks.push(mints.slice(i, i + CHUNK));
  const results = await Promise.all(
    chunks.map((batch) =>
      fetchAPI<{ creators: Record<string, CreatorByMint> }>(
        "/api/creators/by-mints",
        { method: "POST", body: JSON.stringify({ mints: batch }) }
      ).then((r) => r.creators).catch(() => ({} as Record<string, CreatorByMint>))
    )
  );
  return Object.assign({}, ...results) as Record<string, CreatorByMint>;
}

export async function initCreator(data: {
  handle: string;
  displayName: string;
  category?: string;
  notificationEmail?: string;
  agencyInviteToken?: string;
}) {
  return fetchAPI<Creator>("/api/creators/init", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function uploadAvatar(file: File): Promise<{ avatarUrl: string }> {
  // 1) Try direct-to-R2 upload via presigned URL, then save avatarUrl in DB
  try {
    const presign = await fetchAPI<{ uploadUrl: string; avatarUrl: string }>(
      `/api/creators/avatar-upload-url?contentType=${encodeURIComponent(file.type)}`
    );

    const putRes = await fetch(presign.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });

    if (!putRes.ok) {
      throw new Error(`Direct upload failed: ${putRes.status}`);
    }

    await saveAvatarUrl(presign.avatarUrl);
    return { avatarUrl: presign.avatarUrl };
  } catch {
    // 2) Fallback to backend upload (multipart)
    const formData = new FormData();
    formData.append("avatar", file);

    // Use raw fetch (not fetchAPI) because Content-Type must be multipart boundary-set by browser
    const url = `${API_BASE}/api/creators/avatar-upload`;
    const headers: Record<string, string> = {};
    const jwt = getStoredJwt();
    if (jwt) {
      headers["Authorization"] = `Bearer ${jwt}`;
    } else {
      const csrf = getCsrfToken();
      if (csrf) headers["X-CSRF-Token"] = csrf;
    }

    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers,
      body: formData,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || `Upload failed: ${res.status}`);
    }
    return res.json();
  }
}

export async function saveAvatarUrl(avatarUrl: string) {
  return fetchAPI<{ success: boolean; creator: Creator }>("/api/creators/avatar", {
    method: "PATCH",
    body: JSON.stringify({ avatarUrl }),
  });
}

export async function getCreatorMe(): Promise<Creator | null> {
  try {
    return await fetchAPI<Creator>("/api/creators/me");
  } catch (e) {
    // 404 = authenticated but not a creator → a real "no creator" answer.
    // 401/403 (JWT not issued yet) or network → rethrow, so the caller keeps its
    // cached value and retries once auth lands instead of falsely wiping to "not a creator".
    if ((e as { status?: number })?.status === 404) return null;
    throw e;
  }
}

export async function createTokenForCreator(
  creatorId: string,
  handle: string,
  symbol: string
) {
  return fetchAPI<{ success: boolean; mint: string; creator: Creator }>(
    `/api/creators/${creatorId}/create-token`,
    {
      method: "POST",
      body: JSON.stringify({ handle, symbol }),
    }
  );
}

export async function calculateAndSetPrice(creatorId: string) {
  return fetchAPI<{ success: boolean; valuation: unknown; creator: Creator }>(
    `/api/creators/${creatorId}/calculate-and-set-price`,
    { method: "POST", body: JSON.stringify({}) }
  );
}

export async function launchIpo(
  creatorId: string,
  opts?: { durationSeconds?: number; retentionTier?: "high" | "none" }
) {
  const body: Record<string, unknown> = {};
  if (opts?.durationSeconds != null) body.durationSeconds = opts.durationSeconds;
  if (opts?.retentionTier) body.retentionTier = opts.retentionTier;
  return fetchAPI<{ success: boolean; creator: Creator; poolStatePda?: string }>(
    `/api/creators/${creatorId}/launch-ipo`,
    { method: "POST", body: JSON.stringify(body) }
  );
}

// Pre-launch
export interface PreLaunchData {
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
  tagline?: string | null;
  preLaunchAt: string;
  subscriberCount: number;
  status: string;
}

export async function getPreLaunch(handle: string): Promise<PreLaunchData | null> {
  try {
    return await fetchAPI<PreLaunchData>(`/api/pre-launch/${encodeURIComponent(handle)}`);
  } catch {
    return null;
  }
}

export async function subscribePreLaunch(handle: string, email: string) {
  return fetchAPI<{ success: boolean; alreadySubscribed: boolean }>(
    `/api/pre-launch/${encodeURIComponent(handle)}/subscribe`,
    { method: "POST", body: JSON.stringify({ email }) }
  );
}

export async function schedulePreLaunch(
  creatorId: string,
  preLaunchAt: string,
  tagline?: string,
  retentionTier?: "high" | "none"
) {
  const body: Record<string, unknown> = { preLaunchAt, tagline };
  if (retentionTier) body.retentionTier = retentionTier;
  return fetchAPI<{ success: boolean; creator: Creator }>(
    `/api/creators/${creatorId}/schedule-pre-launch`,
    { method: "POST", body: JSON.stringify(body) }
  );
}

export async function cancelPreLaunch(creatorId: string) {
  return fetchAPI<{ success: boolean; creator: Creator }>(
    `/api/creators/${creatorId}/schedule-pre-launch`,
    { method: "DELETE" }
  );
}

export async function getValuation(creatorId: string) {
  return fetchAPI<any>(`/api/creators/${creatorId}/valuation`);
}

export async function setOfferedPct(creatorId: string, offeredPct: number) {
  return fetchAPI<any>(`/api/creators/${creatorId}/set-offered-pct`, {
    method: "POST",
    body: JSON.stringify({ offeredPct }),
  });
}

export async function saveRevenue(
  creatorId: string,
  declaredMonthlyRevenueCents: number,
  proofUrls?: string[]
) {
  return fetchAPI<Creator>(`/api/creators/${creatorId}/revenue`, {
    method: "POST",
    body: JSON.stringify({ declaredMonthlyRevenueCents, proofUrls }),
  });
}

export async function getRevenueProofUploadUrl(
  creatorId: string,
  contentType: string
): Promise<{ uploadUrl: string; key: string; publicUrl: string }> {
  return fetchAPI<{ uploadUrl: string; key: string; publicUrl: string }>(
    `/api/creators/${creatorId}/upload-url?contentType=${encodeURIComponent(contentType)}`
  );
}

// Handle-based connect — STEP 1: issue a one-time bio-verification code (no scrape).
export async function requestHandleCode(creatorId: string, platform: "tiktok" | "instagram", handle: string) {
  return fetchAPI<{ code: string }>(
    `/api/creators/${creatorId}/handle-code`,
    { method: "POST", body: JSON.stringify({ platform, handle }) }
  );
}

// Handle-based connect — STEP 2: verify the code is in the bio + import stats (1 scrape).
export async function connectHandle(creatorId: string, platform: "tiktok" | "instagram", handle: string) {
  return fetchAPI<{ connected: boolean; verified?: boolean; platform: string; subscribers: number; engagementRate: number; displayName?: string }>(
    `/api/creators/${creatorId}/connect-handle`,
    { method: "POST", body: JSON.stringify({ platform, handle }) }
  );
}

// Disconnect a connected platform (clears tokens/handle + deletes its metrics).
export async function disconnectSocial(creatorId: string, platform: "youtube" | "x" | "tiktok" | "instagram") {
  return fetchAPI<{ disconnected: boolean; platform: string }>(
    `/api/creators/${creatorId}/disconnect`,
    { method: "POST", body: JSON.stringify({ platform }) }
  );
}

// Trading
export async function getPrice(mint: string) {
  return fetchAPI<any>(`/api/trading/${mint}/price`);
}

export async function getTradeHistory(mint: string) {
  return fetchAPI<any>(`/api/trading/${mint}/history`);
}

export async function getHolders(mint: string) {
  return fetchAPI<any>(`/api/trading/${mint}/holders`);
}

export async function getStats(mint: string) {
  return fetchAPI<any>(`/api/trading/${mint}/stats`);
}

// Batch price lookup — one request for many mints (DB-only on the backend, no RPC).
export interface BatchPrice {
  pricePerToken: string;
  changePct24h: number;
}
export async function getBatchPrices(mints: string[]) {
  if (mints.length === 0) return { prices: {} as Record<string, BatchPrice> };
  return fetchAPI<{ prices: Record<string, BatchPrice> }>("/api/trading/prices", {
    method: "POST",
    body: JSON.stringify({ mints }),
  });
}

// Portfolio value-over-time, reconstructed server-side from trade prices (SOL units).
export interface ValueSeriesPoint {
  time: number; // unix seconds
  value: number; // SOL
}
export async function getPortfolioValueSeries(
  holdings: { mint: string; shares: number }[],
  range: string
) {
  if (holdings.length === 0) return { points: [] as ValueSeriesPoint[], unit: "SOL" };
  return fetchAPI<{ points: ValueSeriesPoint[]; unit: string }>(
    "/api/trading/portfolio/value-series",
    { method: "POST", body: JSON.stringify({ holdings, range }) }
  );
}

// Category Indices
export interface CategoryIndex {
  category: string;
  indexValueLamports: string;
  changePct24h: number;
  creatorCount: number;
}

export async function getCategoryIndices(): Promise<{ indices: CategoryIndex[] }> {
  return fetchAPI<{ indices: CategoryIndex[] }>("/api/trading/indices");
}

// Dividends
export async function getDividendRounds(creatorId: string) {
  return fetchAPI<any>(`/api/dividends/${creatorId}`);
}

export async function getMerkleProof(roundId: string, wallet: string) {
  return fetchAPI<any>(`/api/dividends/${roundId}/proof/${wallet}`);
}

export async function registerClaim(roundId: string, txSignature: string) {
  return fetchAPI<any>(`/api/dividends/${roundId}/claim`, {
    method: "POST",
    body: JSON.stringify({ txSignature }),
  });
}

export async function buildClaimInstruction(roundId: string) {
  return fetchAPI<any>(`/api/dividends/${roundId}/claim-ix`, {
    method: "POST",
    body: JSON.stringify({ ok: true }),
  });
}

export async function startDividendRound(body: {
  creatorId: string;
  quarter: number;
  year: number;
  periodStart: string;
  periodEnd: string;
  payoutPct: number;
  declaredRevenueUsdc: string;
}) {
  return fetchAPI<{ success: boolean; round: any }>("/api/dividends/start", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function prepareDividendRound(roundId: string) {
  return fetchAPI<{ success: boolean; message: string }>(
    `/api/dividends/${roundId}/prepare`,
    {
      method: "POST",
      body: JSON.stringify({ ok: true }),
    }
  );
}

export async function getFundInstruction(roundId: string) {
  return fetchAPI<{ instruction: { programId: string; keys: any[]; data: string } }>(
    `/api/dividends/${roundId}/fund-ix`
  );
}

export async function fundDividendRound(roundId: string, txSignature: string) {
  return fetchAPI<{ success: boolean; round: any }>(
    `/api/dividends/${roundId}/fund`,
    {
      method: "POST",
      body: JSON.stringify({ txSignature }),
    }
  );
}

export async function getBadges(wallet: string) {
  return fetchAPI<{ badges: any[] }>(`/api/badges/${wallet}`);
}

// Watchlist (B1)
export async function getWatchlist() {
  return fetchAPI<{ watchlist: CreatorSummary[] }>("/api/watchlist");
}

export async function addToWatchlist(handle: string) {
  return fetchAPI<{ success: boolean }>(`/api/watchlist/${encodeURIComponent(handle)}`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function removeFromWatchlist(handle: string) {
  return fetchAPI<{ success: boolean }>(`/api/watchlist/${encodeURIComponent(handle)}`, {
    method: "DELETE",
  });
}

// Announcements (B3)
export interface Announcement {
  id: string;
  title: string;
  body: string;
  minSharesRequired: string | null;
  createdAt: string;
}

export async function getAnnouncements(handle: string) {
  return fetchAPI<{ announcements: Announcement[] }>(
    `/api/creators/${encodeURIComponent(handle)}/announcements`
  );
}

export async function createAnnouncement(
  handle: string,
  data: { title: string; body: string; minSharesRequired?: number }
) {
  return fetchAPI<{ success: boolean; announcement: Announcement }>(
    `/api/creators/${encodeURIComponent(handle)}/announcements`,
    { method: "POST", body: JSON.stringify(data) }
  );
}

export async function deleteAnnouncement(handle: string, announcementId: string) {
  return fetchAPI<{ success: boolean }>(
    `/api/creators/${encodeURIComponent(handle)}/announcements/${announcementId}`,
    { method: "DELETE" }
  );
}

// Price Alerts (B4)
export interface PriceAlert {
  id: string;
  creatorMint: string;
  creatorHandle: string;
  targetPrice: string;
  direction: "ABOVE" | "BELOW";
  triggered: boolean;
  triggeredAt: string | null;
  createdAt: string;
}

export async function getPriceAlerts() {
  return fetchAPI<{ alerts: PriceAlert[] }>("/api/alerts");
}

export async function createPriceAlert(data: {
  creatorMint: string;
  creatorHandle: string;
  targetPriceSol: number;
  direction: "ABOVE" | "BELOW";
}) {
  return fetchAPI<{ success: boolean; alert: PriceAlert }>("/api/alerts", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function deletePriceAlert(id: string) {
  return fetchAPI<{ success: boolean }>(`/api/alerts/${id}`, { method: "DELETE" });
}

// Public Investor Profile
export interface PublicProfileTrade {
  creatorMint: string;
  isBuy: boolean;
  tokenAmount: string;
  solAmount: string;
  pricePerToken: string;
  phase: string;
  txSignature: string;
  timestamp: string;
}

export interface PublicProfileData {
  wallet: string;
  memberSince: string | null;
  creator: { handle: string; displayName: string; avatarUrl: string | null } | null;
  recentTrades: PublicProfileTrade[];
  stats: {
    totalPositions: number;
    totalTradeCount: number;
    winsCount: number;
    lossesCount: number;
    winRate: number | null;
    totalDividendsUsdcClaimed: string;
    totalVolumeLamports: string;
  };
}

export async function getPublicProfile(wallet: string) {
  return fetchAPI<PublicProfileData>(
    `/api/trading/portfolio/public/${encodeURIComponent(wallet)}`
  );
}

// Portfolio Stats
export interface PortfolioStatsMint {
  totalBought: string;
  totalSold: string;
  totalSpentLamports: string;
  totalReceivedLamports: string;
  avgBuyPriceLamports: string;
  realizedPnlLamports: string;
  totalDividendsUsdcClaimed: string;
}

export interface PortfolioStatsData {
  perMint: Record<string, PortfolioStatsMint>;
  summary: {
    totalPositions: number;
    totalTradeCount: number;
    winRate: number | null;
    totalDividendsUsdcClaimed: string;
    bestDividendMint: string | null;
  };
}

export async function getPortfolioStats(wallet: string) {
  return fetchAPI<PortfolioStatsData>(
    `/api/trading/portfolio/stats?wallet=${encodeURIComponent(wallet)}`
  );
}

// Milestones
export interface MilestoneData {
  id: string;
  creatorId: string;
  title: string;
  description: string | null;
  metricType: "SUBSCRIBERS" | "AVG_VIEWS" | "WATCH_TIME_HOURS" | "REVENUE_USD";
  targetValue: string;
  deadline: string;
  status: "VOTING" | "ACCEPTED" | "REJECTED" | "COMPLETED" | "FAILED";
  acceptedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  yesShares: string;
  noShares: string;
  totalVotes: number;
  userVote: boolean | null;
}

export async function getMilestones(handle: string) {
  return fetchAPI<{ milestones: MilestoneData[]; circulatingSupply: string }>(
    `/api/milestones/${encodeURIComponent(handle)}`
  );
}

export async function createMilestone(data: {
  title: string;
  description?: string;
  metricType: string;
  targetValue: number;
  deadline: string;
}) {
  return fetchAPI<{ success: boolean; milestone: MilestoneData }>("/api/milestones", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function voteMilestone(id: string, vote: boolean) {
  return fetchAPI<{ success: boolean; milestone: MilestoneData }>(
    `/api/milestones/${id}/vote`,
    { method: "POST", body: JSON.stringify({ vote }) }
  );
}

// Community links
export async function updateCommunityLinks(data: {
  discordLink?: string;
  telegramLink?: string;
  communityMinShares?: number | null;
  discussionMinShares?: number | null;
}) {
  return fetchAPI<{ success: boolean; creator: Creator }>(
    "/api/creators/community-links",
    { method: "PATCH", body: JSON.stringify(data) }
  );
}

// Search
export interface SearchResult {
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  status: string;
  tokenMint: string | null;
}

export async function searchCreators(q: string) {
  return fetchAPI<{ creators: SearchResult[] }>(
    `/api/creators/search?q=${encodeURIComponent(q)}`
  );
}

// Dividend Calendar
export interface CalendarRound {
  id: string;
  creatorId: string;
  quarter: number;
  year: number;
  periodStart: string;
  periodEnd: string;
  claimStartAt: string | null;
  claimEndAt: string | null;
  status: string;
  totalPayoutUsdc: string | null;
  verifiedRevenueUsdc: string | null;
  payoutPct: number | null;
  fundedAt: string | null;
  creatorHandle: string | null;
  creatorDisplayName: string | null;
  creatorAvatarUrl: string | null;
}

export async function getDividendCalendar(wallet: string) {
  if (!wallet) return { rounds: [] as CalendarRound[] };
  return fetchAPI<{ rounds: CalendarRound[] }>(
    `/api/dividends/calendar?wallet=${encodeURIComponent(wallet)}`
  );
}

// Leaderboard
export interface LeaderboardCreator {
  rank: number;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  category: string | null;
  tokenMint: string | null;
  marketCapLamports: string | null;
  valuationUsd: string | null;
  volumeLamports: string;
  tradeCount: number;
  holders: number;
  dividendsPaidUsdc: string;
}

export interface LeaderboardInvestor {
  rank: number;
  wallet: string;
  volumeLamports: string;
  tradeCount: number;
  creatorsTraded: number;
  dividendsClaimedUsdc: string;
  creator: { handle: string; displayName: string; avatarUrl: string | null } | null;
}

export async function getLeaderboardCreators(period = "all") {
  return fetchAPI<{ creators: LeaderboardCreator[] }>(
    `/api/leaderboard/creators?period=${period}`
  );
}

export async function getLeaderboardInvestors(period = "all") {
  return fetchAPI<{ investors: LeaderboardInvestor[] }>(
    `/api/leaderboard/investors?period=${period}`
  );
}

// ── Referral program ─────────────────────────────────────────────────────────
export interface ReferralReferred {
  wallet: string;
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  status: string | null;
  ipoStatusLabel: string;
  ipoRaisedLamports: string | null;
  earningLamports: string | null;
  pctBps: number | null;
  earningStatus: string | null;
  attributedAt: string;
  viaLink: boolean;
}
export interface ReferralDashboard {
  code: string;
  link: string;
  pctBps: number;
  isPartner: boolean;
  totalClaimableLamports: string;
  totalClaimedLamports: string;
  referred: ReferralReferred[];
}

export async function getMyReferral() {
  return fetchAPI<ReferralDashboard>("/api/referrals/me");
}

export async function getMyAttribution() {
  return fetchAPI<{ locked: boolean; referredBy?: string; code?: string | null; viaLink?: boolean }>(
    "/api/referrals/my-attribution"
  );
}

export async function attributeReferral(code: string, viaLink: boolean) {
  return fetchAPI<{ ok: boolean; referredBy: string; viaLink: boolean }>(
    "/api/referrals/attribute",
    { method: "POST", body: JSON.stringify({ code, viaLink }) }
  );
}

export async function claimReferral(referredWallet?: string) {
  return fetchAPI<{ ok: boolean; claimedLamports: string; txSignature?: string; note?: string }>(
    "/api/referrals/claim",
    { method: "POST", ...(referredWallet ? { body: JSON.stringify({ referredWallet }) } : {}) }
  );
}

export async function adminSetReferralPct(wallet: string, pctBps: number, label?: string) {
  return fetchAPI<{ ok: boolean; wallet: string; code: string; pctBps: number; label: string | null }>(
    "/api/admin/referrals/set-pct",
    { method: "POST", body: JSON.stringify({ wallet, pctBps, ...(label ? { label } : {}) }) }
  );
}

export interface AdminReferrerRow {
  wallet: string;
  code: string;
  pctBps: number;
  isPartner: boolean;
  label: string | null;
  referredCount: number;
  totalPaidLamports: string;
}
export async function adminListReferrers() {
  return fetchAPI<{ referrers: AdminReferrerRow[] }>("/api/admin/referrals");
}

// ── Discussion / Comments ────────────────────────────────────────────────────

export interface CreatorComment {
  id: string;
  walletAddress: string;
  body: string;
  sharesAtPost: string;
  holdingSince: string | null;
  createdAt: string;
  commenterAvatarUrl: string | null;
  commenterHandle: string | null;
}

export interface CommentsResponse {
  comments: CreatorComment[];
  totalCount: number;
  discussionMinShares: string;
  creatorWallet: string;
}

export async function getComments(handle: string, page = 1, limit = 20) {
  return fetchAPI<CommentsResponse>(
    `/api/comments/${encodeURIComponent(handle)}?page=${page}&limit=${limit}`
  );
}

export async function postComment(handle: string, body: string) {
  return fetchAPI<{ id: string }>(`/api/comments/${encodeURIComponent(handle)}`, {
    method: "POST",
    body: JSON.stringify({ body }),
  });
}

export async function deleteComment(commentId: string) {
  return fetchAPI<{ success: boolean }>(`/api/comments/${encodeURIComponent(commentId)}`, {
    method: "DELETE",
  });
}

// ── Whale Watch ──────────────────────────────────────────────────────────────

export interface WhaleTrade {
  type: "WHALE_TRADE";
  traderWallet: string;
  creatorHandle: string;
  creatorAvatarUrl: string | null;
  creatorMint: string;
  isBuy: boolean;
  tokenAmount: string;
  solAmount: string;
  pricePerToken: string;
  holdingPct: number;
  timestamp: number;
  txSignature: string;
}

export async function getWhaleTrades(limit = 50) {
  return fetchAPI<{ events: WhaleTrade[] }>(
    `/api/activity/whales?limit=${limit}`
  );
}

// ── Live Feed ────────────────────────────────────────────────────────────────

export type FeedItemType =
  | "WHALE_TRADE"
  | "ANNOUNCEMENT"
  | "NEW_CREATOR"
  | "IPO_LAUNCHED"
  | "DIVIDEND_FUNDED"
  | "MILESTONE_HIT";

export interface FeedItem {
  id: string;
  type: FeedItemType;
  timestamp: number;
  creatorHandle: string;
  creatorAvatarUrl: string | null;
  creatorMint: string | null;
  payload: Record<string, unknown>;
}

export type FeedFilter = "all" | "whales" | "announcements" | "creators" | "dividends";

export async function getLiveFeed(limit = 20, filter: FeedFilter = "all", cursor?: number) {
  let url = `/api/activity/feed?limit=${limit}&filter=${filter}`;
  if (cursor != null) url += `&cursor=${cursor}`;
  return fetchAPI<{ items: FeedItem[]; nextCursor: number | null }>(url);
}

// ── Bundles ──────────────────────────────────────────────────────────────────

export interface BundleAvatarPreview {
  handle: string;
  avatarUrl: string | null;
}

export interface BundleSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  type: "CATEGORY" | "PERFORMANCE";
  rule: string;
  refreshedAt: string | null;
  itemCount: number;
  performance24h: number;
  avatarPreviews: BundleAvatarPreview[];
}

export interface BundleCreator {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  tokenMint: string | null;
  offeredShares: string | null;
  ipoPricePerShareLamports: string | null;
  category: string;
  status: string;
}

export interface BundleItemDetail {
  id: string;
  rank: number;
  weightPct: number;
  creator: BundleCreator;
  currentPriceLamports: string;
  marketCapLamports: string;
  changePct24h: number;
}

export interface BundleDetail {
  id: string;
  slug: string;
  name: string;
  description: string;
  type: "CATEGORY" | "PERFORMANCE";
  rule: string;
  refreshedAt: string | null;
  performance24h: number;
  items: BundleItemDetail[];
}

export async function getBundles() {
  return fetchAPI<{ bundles: BundleSummary[] }>("/api/bundles");
}

export async function getBundle(slug: string) {
  return fetchAPI<{ bundle: BundleDetail }>(`/api/bundles/${encodeURIComponent(slug)}`);
}

// ── Notifications (NOTIFICATIONS-PRIVY-PLAN §4.3 / Settings UI) ─────────────
export type NotificationEvent =
  | "CREATOR_REVENUE_VERIFIED" | "CREATOR_READY_FOR_IPO" | "CREATOR_IPO_LIVE"
  | "CREATOR_LISTED" | "CREATOR_DIVIDEND_DUE" | "CREATOR_DEFAULT_WARNING"
  | "CREATOR_DEFAULTED" | "CREATOR_VESTING_FAILED"
  | "PRICE_ALERT" | "DIVIDEND_CLAIMABLE" | "HELD_CREATOR_IPO"
  | "HELD_CREATOR_LISTED" | "HELD_CREATOR_DEFAULT" | "PORTFOLIO_MOVE"
  | "MARKET_INVITE" | "MARKET_APPLICATION" | "MARKET_DEAL_OPENED"
  | "MARKET_MILESTONE_HOLD" | "MARKET_MILESTONE_RELEASED" | "MARKET_QUEST_CLAIMABLE"
  | "MARKET_DISPUTE";

export type NotifChannel = "email" | "telegram" | "inapp";

export interface NotificationContact {
  walletAddress: string;
  email: string | null;
  emailVerified: boolean;
  telegramLinked: boolean;
  privyDid: string | null;
  prefs: Partial<Record<NotificationEvent, Partial<Record<NotifChannel, boolean>>>>;
  kycStatus: string | null;
  kycVerifiedName: string | null;
  kycVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function getNotificationMe() {
  return fetchAPI<{ contact: NotificationContact | null }>("/api/notifications/me");
}

export async function saveNotificationContact(data: { email?: string; privyDid?: string }) {
  return fetchAPI<{ success: boolean; contact: NotificationContact }>("/api/notifications/contact", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function setNotificationPref(event: NotificationEvent, channel: NotifChannel, enabled: boolean) {
  return fetchAPI<{ success: boolean; contact: NotificationContact }>("/api/notifications/prefs", {
    method: "POST",
    body: JSON.stringify({ event, channel, enabled }),
  });
}

export async function getTelegramLink() {
  return fetchAPI<{ url: string | null; alreadyLinked: boolean }>("/api/notifications/telegram-link");
}

// Phase 1 — sync the Privy identity token's linked accounts (privyDid + verified email)
// onto the wallet-keyed NotificationContact. Backend verifies the token via JWKS.
export async function linkPrivyContact(identityToken: string) {
  return fetchAPI<{ success: boolean; contact: NotificationContact | null }>("/api/notifications/privy-link", {
    method: "POST",
    body: JSON.stringify({ identityToken }),
  });
}

export { API_BASE, getCsrfToken };
