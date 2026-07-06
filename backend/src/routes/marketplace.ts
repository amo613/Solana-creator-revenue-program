// Marketplace routes — brand ↔ creator campaigns + on-chain escrow
// (MARKETPLACE-ESCROW.md §8 EPICs C/D/E). Registered behind MARKETPLACE_ENABLED
// (T-000). Amounts cross the API as strings of raw USDC (6 decimals).

import { FastifyInstance } from "fastify";
import prisma from "../config/database";
import logger from "../config/logger";
import { requireWalletAuth, requireAdmin, AuthenticatedRequest } from "../middleware/auth";
import { notify, attachNotificationEmail } from "../services/notificationService";
import {
  buildCreateCampaignInstructions,
  buildCampaignBundleInstructions,
  buildClaimQuestInstructions,
  buildReclaimQuestInstructions,
  fetchCampaignOnChain,
  openDealOnChain,
  setDealAgencyOnChain,
  isPayoutsAlreadyStartedError,
  resolveDisputeOnChain,
  refundOnChain,
  campaignPda as deriveCampaignPda,
} from "../services/escrowService";
import { randomUUID, randomBytes } from "crypto";
import { indexEscrowTransaction } from "../services/escrowIndexerService";
import { resolveDiscoveryEmail } from "../services/emailFinder/resolver";
import { sendBrandOutreachEmail } from "../services/resendMailerService";
import { getPresignedUploadUrl } from "../config/r2";
import {
  isMetricValid, isTaskValid, buildElementsCheck, isClickMetric, requiresVideoForViews,
  PLATFORM_CLICK_LOCATIONS, DEAL_PLATFORMS, buildWizardCapabilities, type RequiredElements,
} from "../services/platformCapabilities";
import { PublicKey } from "@solana/web3.js";

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");
const MIN_DEAL_USDC = BigInt(process.env.MIN_DEAL_USDC || "50000000");
const FEE_BPS = Number(process.env.PLATFORM_CAMPAIGN_FEE_BPS || "500");
const HOLD_HOURS = Number(process.env.MILESTONE_RELEASE_HOLD_HOURS || "48");
const SLA_DAYS = Number(process.env.DISPUTE_SLA_DAYS || "7");
const CLAIM_WINDOW_DAYS = Number(process.env.QUEST_CLAIM_WINDOW_DAYS || "14");

// ── shared serializers (BigInt → string for JSON) ────────────────────────────

const s = (v: bigint | null | undefined) => (v == null ? null : v.toString());

// raw USDC amount guard — accepts only a non-negative integer string/number, so a
// malformed amount returns 400 instead of throwing inside BigInt() → 500 (CodeRabbit).
const isRawAmt = (v: unknown): boolean =>
  (typeof v === "string" && /^\d+$/.test(v)) || (typeof v === "number" && Number.isInteger(v) && v >= 0);

// metric/click count threshold guard → a FINITE positive integer. Plain `Number(x) > 0`
// would accept "1e309" (→ Infinity → JSON.stringify = null) and decimals; counts must be
// whole positive numbers before they reach metric.target / a click goal (CodeRabbit).
function positiveSafeInt(v: unknown): number | null {
  if (typeof v === "number") return Number.isSafeInteger(v) && v > 0 ? v : null;
  if (typeof v === "string" && /^\d+$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

// Robust http(s) URL check (used for CLICKS destinations) — a real URL parse, not a
// loose regex: requires http/https + a dotted hostname + no whitespace.
function isValidHttpUrl(v: unknown): boolean {
  const s = String(v ?? "").trim();
  if (!s || /\s/.test(s)) return false;
  try {
    const u = new URL(s);
    return (u.protocol === "http:" || u.protocol === "https:") && /\.[a-z]{2,}$/i.test(u.hostname);
  } catch { return false; }
}

function pubCampaign(c: any) {
  return {
    id: c.id,
    brandId: c.brandId,
    brand: c.brand
      ? { id: c.brand.id, name: c.brand.name, logoUrl: c.brand.logoUrl, category: c.brand.category, walletAddress: c.brand.walletAddress }
      : undefined,
    mode: c.mode,
    title: c.title,
    description: c.description,
    category: c.category,
    platforms: c.platforms,
    budgetUsdc: s(c.budgetUsdc),
    feeBpsSnapshot: c.feeBpsSnapshot,
    status: c.status,
    startAt: c.startAt,
    endAt: c.endAt,
    eligibilityMinFollowers: s(c.eligibilityMinFollowers),
    eligibilityMinScore: c.eligibilityMinScore,
    aiGuidelines: c.aiGuidelines,
    openApply: c.openApply,
    milestonesDef: c.milestonesDef,
    requiredElements: c.requiredElements,
    questType: c.questType,
    winnerCount: c.winnerCount,
    questClaimWindowEnd: c.questClaimWindowEnd,
    merkleRoot: c.merkleRoot,
    escrowCampaignPda: c.escrowCampaignPda,
    vaultAta: c.vaultAta,
    campaignIndex: s(c.campaignIndex),
    createdAt: c.createdAt,
    tasks: c.tasks?.map((t: any) => ({
      id: t.id, type: t.type, platform: t.platform, params: t.params,
      aiGuidelines: t.aiGuidelines, required: t.required, sortOrder: t.sortOrder,
    })),
    _counts: c._count,
  };
}

function pubMilestone(m: any) {
  return {
    id: m.id, index: m.index, title: m.title, amountUsdc: s(m.amountUsdc),
    deadline: m.deadline, releaseEligibleAt: m.releaseEligibleAt, status: m.status,
    evidence: m.evidence, verifyVerdict: m.verifyVerdict, metric: m.metric,
    releaseTx: m.releaseTx, approvedAt: m.approvedAt,
  };
}

async function creatorByWallet(wallet: string) {
  return prisma.creator.findUnique({ where: { walletAddress: wallet } });
}

// Act-on-behalf gate (AGENCY.md §5.2 / L9): a wallet may act for a creator IFF it
// IS the creator's wallet OR it is the wallet of the creator's ACTIVE agency.
// Management/marketplace actions ONLY — NEVER custody/on-chain (agency has no key).
// Returns the resolved active link (with commission) so callers can snapshot it.
async function canActOnCreator(
  wallet: string,
  creator: { id: string; walletAddress: string }
): Promise<{ allowed: boolean; activeLink: { agencyId: string; commissionBps: number } | null }> {
  if (wallet === creator.walletAddress) return { allowed: true, activeLink: null };
  const link = await prisma.agencyCreator.findFirst({
    // A SUSPENDED agency must NOT be able to act on behalf even with a live link (review fix).
    where: { creatorId: creator.id, status: "ACTIVE", agency: { walletAddress: wallet, status: { not: "SUSPENDED" } } },
    select: { agencyId: true, commissionBps: true },
  });
  return { allowed: !!link, activeLink: link };
}

// AGENCY.md §F1.6 (AGENCY_INVITE_RECEIVED): when a brand invites a creator who has an
// ACTIVE agency, also ping the agency so it can accept on the creator's behalf. Both
// may accept (first-accept-wins, guarded by the deal_opened 1:1 check). Best-effort.
async function notifyAgencyOfBrandInvite(creatorId: string, applicationId: string, campaignTitle: string) {
  const link = await prisma.agencyCreator.findFirst({
    where: { creatorId, status: "ACTIVE" },
    include: { agency: { select: { walletAddress: true, name: true } }, creator: { select: { displayName: true } } },
  });
  if (!link) return;
  notify(link.agency.walletAddress, "AGENCY_INVITE_RECEIVED", {
    dedupeKey: `agency-invite-received:${applicationId}`,
    payload: {
      subject: `${link.creator.displayName} was invited to a deal`,
      badge: "AGENCY",
      heading: `${link.creator.displayName} got a brand invite`,
      body: `"${campaignTitle}" — a brand invited your roster creator ${link.creator.displayName}. You can accept on their behalf from the agency dashboard.`,
      ctaText: "Open agency dashboard →",
      ctaUrl: `${FRONTEND_URL}/marketplace/agency`,
    },
  }).catch(() => null);
}

async function latestFollowers(creatorId: string): Promise<bigint> {
  const m = await prisma.creatorMetrics.findFirst({
    where: { creatorId },
    orderBy: { snapshotAt: "desc" },
    select: { subscribers: true },
  });
  return m?.subscribers ?? 0n;
}

function effectiveScore(c: { kloutScore: number | null; dealReputationModifier: number }): number {
  // floor at 0 — a negative deal-reputation modifier must never show a negative score (P15)
  return Math.max(0, Math.min(1000, (c.kloutScore ?? 0) + (c.dealReputationModifier ?? 0)));
}

// Spend that counts as "committed" — only really-funded campaigns, never DRAFT
// (abandoned wizard runs) nor REFUNDED (money returned). One definition, used by
// the brands list, brand profile and leaderboard (P3/P8).
const SPENT_STATUSES = ["FUNDED", "ACTIVE", "COMPLETING", "SETTLED", "DISPUTED"] as any[];

// required content elements — each its OWN field (brand-escrow parity, P1/P9).
// shared with the test + the matrix module (single source).
const buildRequiredElements = buildElementsCheck;

// Shared milestone validation (brand-escrow parity, P1) — one definition used by both
// the single /campaigns create AND each /campaigns/bundle leg (was duplicated). Returns
// an error string (caller 400s with it) or null when valid. `withClicks` enables the
// CLICKS destination+location check (single deals only); `prefix` tags per-leg errors.
type MilestoneInput = { title?: string; amountUsdc?: string; metric?: string; threshold?: string; clickDestUrl?: string; clickLocation?: string };
function validateMilestones(platform: string, milestones: MilestoneInput[], opts: { withClicks?: boolean; prefix?: string; elements?: RequiredElements | null } = {}): string | null {
  const px = opts.prefix ?? "";
  if (milestones.length < 1 || milestones.length > 10) return `${px}1-10 milestones required`;
  const prevByMetric: Record<string, number> = {}; // ascending only WITHIN the same metric (CodeRabbit)
  for (const m of milestones) {
    if (!isRawAmt(m.amountUsdc)) return `${px}milestone amountUsdc must be a non-negative integer (raw USDC)`;
    if (BigInt(m.amountUsdc as string) <= 0n) return `${px}milestone amounts must be > 0`;
    const metric = m.metric || "POSTED";
    if (!isMetricValid(platform, metric)) return `${px}metric "${metric}" is not verifiable on ${platform}`;
    // VIEWS↔video coupling (IG): views exist only on Video/Reel posts — a Views threshold on an
    // image post could NEVER move and would strand the escrow until deadline-refund.
    if (requiresVideoForViews(platform, metric) && opts.elements?.media !== "video") {
      return `${px}a VIEWS milestone on ${platform} requires the brief's media type to be "video" (views only exist on video/Reel posts)`;
    }
    if (metric !== "POSTED") {
      const t = positiveSafeInt(m.threshold);
      if (t == null) return `${px}milestone "${m.title || metric}" needs a positive integer threshold`;
      if (t <= (prevByMetric[metric] ?? 0)) return `${px}${metric} thresholds must ascend across milestones`;
      prevByMetric[metric] = t;
    }
    if (opts.withClicks && isClickMetric(metric)) {
      if (!isValidHttpUrl(String(m.clickDestUrl ?? "").trim())) return `${px}CLICKS milestone "${m.title || ""}" needs a valid destination URL (http/https)`;
      const loc = String(m.clickLocation ?? "");
      const allowed = PLATFORM_CLICK_LOCATIONS[platform as keyof typeof PLATFORM_CLICK_LOCATIONS] ?? [];
      if (!allowed.includes(loc as "POST" | "BIO")) return `${px}CLICKS location "${loc}" is not supported on ${platform} (use ${allowed.join("/") || "—"})`;
    }
  }
  return null;
}

// ──────────────────────────────────────────────────────────────────────────────

export async function marketplaceRoutes(app: FastifyInstance) {
  // ════ PUBLIC ════════════════════════════════════════════════════════════

  // Browse campaigns
  app.get<{ Querystring: { mode?: string; status?: string; category?: string; sort?: string } }>(
    "/campaigns",
    async (req) => {
      const { mode, status, category, sort } = req.query;
      // Public browse: never expose DRAFT (abandoned wizard) or REFUNDED (cancelled,
      // money returned) — those stay private to the brand in their Studio. An explicit
      // ?status= filter is still clamped to the publicly-visible set.
      const PUBLIC_HIDDEN = ["DRAFT", "REFUNDED"];
      const where: any = { status: { notIn: PUBLIC_HIDDEN } };
      if (mode === "DEAL" || mode === "QUEST") where.mode = mode;
      if (status && !PUBLIC_HIDDEN.includes(status)) where.status = status;
      if (category) where.category = category;
      const campaigns = await prisma.campaign.findMany({
        where,
        include: { brand: true, tasks: true, _count: { select: { applications: true, participations: true } } },
        orderBy: sort === "newest" ? { createdAt: "desc" } : { budgetUsdc: "desc" },
        take: 100,
      });
      return campaigns.map(pubCampaign);
    }
  );

  // Aggregate stats for the hero strip
  app.get("/stats", async () => {
    const [open, lockedAgg, releasedAgg, brands] = await Promise.all([
      prisma.campaign.count({ where: { status: { in: ["FUNDED", "ACTIVE"] } } }),
      prisma.campaign.aggregate({ where: { status: { in: ["FUNDED", "ACTIVE", "COMPLETING"] } }, _sum: { budgetUsdc: true } }),
      prisma.escrowEvent.aggregate({
        // only releases on a genuinely FUNDED campaign count — never DRAFT/orphan
        // (P8: the $100 phantom came from releases mis-attributed by PDA-collision
        // to never-funded DRAFT campaigns)
        where: { kind: { in: ["MilestoneReleasedEvent", "QuestClaimEvent", "DisputeResolvedEvent"] }, campaign: { is: { status: { in: SPENT_STATUSES } } } },
        _sum: { amountUsdc: true },
      }),
      prisma.brand.count(),
    ]);
    return {
      openCampaigns: open,
      escrowLockedUsdc: s(lockedAgg._sum.budgetUsdc ?? 0n),
      paidToCreatorsUsdc: s(releasedAgg._sum.amountUsdc ?? 0n),
      brands,
    };
  });

  // Capability matrix (Option B / P9 §4): the wizard FETCHES what each platform can
  // offer + verify from HERE, so the matrix is single-source in the backend (no
  // frontend mirror to drift). Static → safe to cache hard.
  app.get("/capabilities", async (_req, reply) => {
    reply.header("cache-control", "public, max-age=300");
    return buildWizardCapabilities();
  });

  // optional auth — decode the wallet if a valid JWT is present, else null (public)
  async function softWallet(request: any): Promise<string | null> {
    try {
      const q = request.query as Record<string, string>;
      if (q?.token) { const d: any = request.server.jwt.verify(q.token); return d?.type === "wallet" ? d.wallet : null; }
      const d: any = await request.jwtVerify();
      return d?.type === "wallet" ? d.wallet : null;
    } catch { return null; }
  }

  // Campaign detail
  app.get<{ Params: { id: string } }>("/campaigns/:id", async (req, reply) => {
    const c = await prisma.campaign.findUnique({
      where: { id: req.params.id },
      include: {
        brand: true,
        tasks: { orderBy: { sortOrder: "asc" } },
        applications: { include: { creator: { select: { id: true, handle: true, displayName: true, avatarUrl: true, kloutScore: true, dealReputationModifier: true } } } },
        deal: { include: { milestones: { orderBy: { index: "asc" } }, creator: { select: { id: true, handle: true, displayName: true, avatarUrl: true } } } },
        winners: true,
        _count: { select: { participations: true } },
      },
    });
    if (!c) return reply.code(404).send({ error: "Campaign not found" });
    const onChain = c.escrowCampaignPda ? await fetchCampaignOnChain(c.escrowCampaignPda).catch(() => null) : null;

    // viewer context (optional auth): applicant pitches/rates are PRIVATE to the
    // brand (P10); the viewing creator gets their OWN quest submissions (P7).
    const wallet = await softWallet(req);
    const isBrandOwner = !!wallet && wallet === c.brand.walletAddress;
    const me = wallet ? await prisma.creator.findUnique({ where: { walletAddress: wallet }, select: { id: true } }) : null;

    // brand-only: full applicant list with pitch + proposed rate
    const applications = isBrandOwner
      ? c.applications.map((a) => ({
          id: a.id, creatorId: a.creatorId, handle: a.creator.handle, displayName: a.creator.displayName,
          avatarUrl: a.creator.avatarUrl, score: effectiveScore(a.creator as any),
          initiatedBy: a.initiatedBy, pitch: a.pitch, proposedRateUsdc: s(a.proposedRateUsdc), status: a.status,
        }))
      : undefined;

    // brand-only quest participant roster (P8); the creator gets their own row only
    let participantRoster: any[] | undefined;
    if (c.mode === "QUEST" && (isBrandOwner || me)) {
      const parts = await prisma.questParticipation.findMany({
        where: { campaignId: c.id, ...(isBrandOwner ? {} : { creatorId: me!.id }) },
        include: { creator: { select: { handle: true, displayName: true, avatarUrl: true } } },
        orderBy: { updatedAt: "asc" }, take: isBrandOwner ? 200 : 1,
      });
      participantRoster = parts.map((p) => ({ handle: p.creator.handle, displayName: p.creator.displayName, avatarUrl: p.creator.avatarUrl, status: p.status }));
    }

    // brand-only: off-platform outreach (PendingInvites) so the brand sees WHO it
    // invited and whether the e-mail actually went out. Never exposed publicly —
    // who got invited stays private until a deal is live (user directive).
    let pendingInvites: any[] | undefined;
    if (isBrandOwner) {
      const pis = await prisma.pendingInvite.findMany({
        where: { campaignId: c.id },
        include: { discovery: { select: { displayName: true, avatarUrl: true } } },
        orderBy: { createdAt: "asc" },
      });
      pendingInvites = pis.map((pi) => ({
        platform: pi.platform, handle: pi.handle, status: pi.status,
        emailed: pi.status === "EMAILED", contactEmail: pi.contactEmail,
        emailSentAt: pi.emailSentAt, createdAt: pi.createdAt,
        displayName: pi.discovery?.displayName ?? null, avatarUrl: pi.discovery?.avatarUrl ?? null,
      }));
    }

    // the viewing creator's own quest task submissions (verdict + status) — P7
    let mySubmissions: any[] | undefined;
    let myTrackedLinks: any[] | undefined;
    if (c.mode === "QUEST" && me) {
      const subs = await prisma.submission.findMany({ where: { campaignId: c.id, creatorId: me.id }, select: { taskId: true, status: true, verdict: true, postUrl: true } });
      mySubmissions = subs.map((x) => ({ taskId: x.taskId, status: x.status, verdict: x.verdict, postUrl: x.postUrl }));
      // CLICKS quest tasks: the creator's per-participant tracked link + live count
      // (count derived from LinkClick rows — single source of truth).
      const tls = await prisma.trackedLink.findMany({ where: { campaignId: c.id, creatorId: me.id } });
      const counts = await prisma.linkClick.groupBy({ by: ["trackedLinkId"], where: { trackedLinkId: { in: tls.map((t) => t.id) } }, _count: { _all: true } });
      const countMap = new Map(counts.map((x) => [x.trackedLinkId, x._count._all]));
      myTrackedLinks = tls.map((t) => ({ taskId: t.taskId, url: `${FRONTEND_URL}/l/${t.shortId}`, location: t.location, clicks: countMap.get(t.id) ?? 0, destinationUrl: t.destinationUrl }));
    }

    // live click counts for the deal's CLICKS milestones (count(LinkClick) = single
    // source) so the brand/detail view shows the SAME fresh number as My Deals — no
    // poll-cycle lag. Same groupBy /me already uses, just on this campaign's links.
    const dealClicks = new Map<number, number>();
    if (c.deal) {
      const tls = await prisma.trackedLink.findMany({ where: { campaignId: c.id, creatorId: c.deal.creatorId } });
      if (tls.length) {
        const cnts = await prisma.linkClick.groupBy({ by: ["trackedLinkId"], where: { trackedLinkId: { in: tls.map((t) => t.id) } }, _count: { _all: true } });
        const cm = new Map(cnts.map((x) => [x.trackedLinkId, x._count._all]));
        for (const t of tls) if (t.milestoneIndex != null) dealClicks.set(t.milestoneIndex, cm.get(t.id) ?? 0);
      }
    }
    const withLiveClicks = (mm: any) => {
      const pm = pubMilestone(mm);
      if (dealClicks.has(mm.index) && pm.metric) {
        const clicks = dealClicks.get(mm.index)!;
        pm.metric = { ...pm.metric, current: clicks, pct: pm.metric.target ? Math.min(100, Math.round((clicks / Number(pm.metric.target)) * 100)) : (pm.metric.pct ?? 0) };
      }
      return pm;
    };

    return {
      ...pubCampaign(c),
      applications,
      deal: c.deal
        ? { id: c.deal.id, creatorId: c.deal.creatorId, handle: c.deal.creator.handle, displayName: c.deal.creator.displayName,
            totalUsdc: s(c.deal.totalUsdc), status: c.deal.status, deadline: c.deal.deadline,
            milestones: c.deal.milestones.map(withLiveClicks) }
        : null,
      participants: c._count.participations,
      participantRoster,
      pendingInvites,
      mySubmissions,
      myTrackedLinks,
      claimedWinners: c.winners.filter((w) => w.claimed).length,
      escrowOnChain: onChain
        ? { totalAmount: onChain.totalAmount.toString(), releasedAmount: onChain.releasedAmount.toString(),
            feePaid: onChain.feePaid.toString(), vault: onChain.vault, dealOpened: onChain.dealOpened }
        : null,
    };
  });

  // Escrow tx log (from the indexer)
  app.get<{ Params: { id: string } }>("/campaigns/:id/events", async (req) => {
    const events = await prisma.escrowEvent.findMany({
      where: { campaignId: req.params.id },
      orderBy: { timestamp: "desc" },
      take: 50,
    });
    return events.map((e) => ({ kind: e.kind, amountUsdc: s(e.amountUsdc), txSignature: e.txSignature, slot: e.slot.toString(), timestamp: e.timestamp }));
  });

  // Brands directory + profile
  app.get("/brands", async () => {
    const brands = await prisma.brand.findMany({
      include: { campaigns: { select: { id: true, status: true, budgetUsdc: true, deal: { select: { creatorId: true } } } } },
      orderBy: { createdAt: "desc" },
    });
    return brands.map((b) => {
      // committed spend = funded campaigns only — never DRAFT (abandoned) / REFUNDED (P3)
      const spend = b.campaigns.filter((c) => SPENT_STATUSES.includes(c.status)).reduce((acc, c) => acc + c.budgetUsdc, 0n);
      const creators = new Set(b.campaigns.map((c) => c.deal?.creatorId).filter(Boolean)).size;
      return {
        id: b.id, name: b.name, logoUrl: b.logoUrl, bio: b.bio, category: b.category, socials: b.socials,
        walletAddress: b.walletAddress, since: b.createdAt,
        spendUsdc: spend.toString(), campaigns: b.campaigns.filter((c) => c.status !== "DRAFT" && c.status !== "REFUNDED").length,
        live: b.campaigns.filter((c) => c.status !== "SETTLED" && c.status !== "DRAFT" && c.status !== "REFUNDED").length,
        creators,
      };
    });
  });

  app.get<{ Params: { id: string } }>("/brands/:id", async (req, reply) => {
    const b = await prisma.brand.findUnique({
      where: { id: req.params.id },
      include: {
        // public profile: hide DRAFT + REFUNDED (cancelled) campaigns — those stay
        // private to the brand in their Studio.
        campaigns: {
          where: { status: { notIn: ["DRAFT", "REFUNDED"] } },
          include: { brand: true, tasks: true, deal: { include: { creator: { select: { handle: true, displayName: true, avatarUrl: true } } } } },
          orderBy: { createdAt: "desc" },
        },
      },
    });
    if (!b) return reply.code(404).send({ error: "Brand not found" });
    const workedWith = [...new Map(
      b.campaigns.filter((c) => c.deal).map((c) => [c.deal!.creator.handle, c.deal!.creator])
    ).values()];
    return {
      id: b.id, name: b.name, logoUrl: b.logoUrl, bio: b.bio, category: b.category, socials: b.socials,
      walletAddress: b.walletAddress, since: b.createdAt,
      spendUsdc: b.campaigns.filter((c) => SPENT_STATUSES.includes(c.status)).reduce((acc, c) => acc + c.budgetUsdc, 0n).toString(),
      campaigns: b.campaigns.map(pubCampaign),
      workedWith,
    };
  });

  // Creators for hire (verified/dealable) — §10 search by name/handle/category + min score
  app.get<{ Querystring: { q?: string; category?: string; minScore?: string } }>(
    "/creators",
    async (req) => {
      const { q, category, minScore } = req.query;
      const where: any = { canAcceptDeals: true };
      if (category) where.category = category;
      if (q) {
        where.OR = [
          { handle: { contains: q, mode: "insensitive" } },
          { displayName: { contains: q, mode: "insensitive" } },
          { category: { contains: q, mode: "insensitive" } },
        ];
      }
      const creators = await prisma.creator.findMany({
        where,
        select: {
          id: true, handle: true, displayName: true, avatarUrl: true, category: true, status: true,
          kloutScore: true, kloutScoreTier: true, dealReputationModifier: true,
          dealsCompleted: true, dealsDisputedAgainst: true, dealsNoShow: true,
          hireRateUsdc: true, hireServices: true, hireBlurb: true,
          revenueVerifiedAt: true,
        },
        take: 200,
      });
      const min = minScore ? Number(minScore) : 0;
      return creators
        .map((c) => ({
          ...c,
          hireRateUsdc: s(c.hireRateUsdc),
          score: effectiveScore(c),
          verifiedRevenue: !!c.revenueVerifiedAt,
        }))
        .filter((c) => c.score >= min);
    }
  );

  // Discovery directory — every score-/valuation-looked-up creator (public data,
  // §19.1) — clearly separated from the verified/dealable roster above.
  app.get<{ Querystring: { category?: string } }>("/creators/discover", async (req) => {
    const where: any = { claimedByCreatorId: null };
    if (req.query.category) where.category = req.query.category;
    const rows = await prisma.discoveryCreator.findMany({ where, orderBy: { score: "desc" }, take: 300 });
    return rows.map((d) => ({
      platform: d.platform, handle: d.handle, displayName: d.displayName, avatarUrl: d.avatarUrl,
      followers: s(d.followers), category: d.category, score: d.score, scoreTier: d.scoreTier,
      hasEmail: !!d.resolvedEmail, discoverable: true,
    }));
  });

  // Discovery PROFILE — a single not-yet-on-platform creator with the public/scraped
  // values (score + pillars, followers, category, valuation). Clickable from the directory.
  app.get<{ Params: { platform: string; handle: string } }>("/discover/:platform/:handle", async (req, reply) => {
    const platform = req.params.platform.toUpperCase();
    const handle = req.params.handle;
    const d = await prisma.discoveryCreator.findUnique({
      where: { platform_handle: { platform: platform as any, handle } },
    }).catch(() => null);
    if (!d) return reply.code(404).send({ error: "Discovery profile not found" });
    return {
      platform: d.platform, handle: d.handle, displayName: d.displayName, avatarUrl: d.avatarUrl,
      followers: s(d.followers), category: d.category, score: d.score, scoreTier: d.scoreTier,
      pillars: (d.scoreData as any)?.pillars ?? null, valuationUsd: s(d.valuationUsd),
      hasEmail: !!d.resolvedEmail, claimed: !!d.claimedByCreatorId, lookupCount: d.lookupCount,
    };
  });

  // ═══ DISCOVERY OUTREACH (§22.2) — contact a creator who is NOT on the platform ══
  // Resolve a discovery creator's PUBLIC e-mail (cache → static → headless). Brand-only.
  app.post<{ Params: { platform: string; handle: string } }>("/discovery/:platform/:handle/resolve-email", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const brand = await prisma.brand.findUnique({ where: { walletAddress: req.wallet! } });
    if (!brand) return reply.code(403).send({ error: "Brand only" });
    const r = await resolveDiscoveryEmail(request.params.platform, request.params.handle);
    return { email: r.email, source: r.source, fromCache: r.fromCache, usedHeadless: r.usedHeadless };
  });

  // Invite a discovery creator: resolve e-mail → PendingInvite (+ Resend mail if found),
  // else return ready-to-send deep links the BRAND sends itself (zero ToS risk).
  app.post<{ Params: { platform: string; handle: string }; Body: { offerUsdc?: string; message?: string; campaignId?: string } }>(
    "/discovery/:platform/:handle/invite",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const brand = await prisma.brand.findUnique({ where: { walletAddress: req.wallet! } });
      if (!brand) return reply.code(403).send({ error: "Brand only" });
      const platform = request.params.platform.toUpperCase() as any;
      const handle = request.params.handle;
      const b = request.body ?? {};

      // optional: tie the invite to one of the brand's own funded campaigns, so on claim
      // it converts straight into an INVITED application on that campaign (wizard path).
      let campaignId: string | null = null;
      if (b.campaignId) {
        const camp = await prisma.campaign.findUnique({ where: { id: b.campaignId }, select: { id: true, brandId: true } });
        if (!camp || camp.brandId !== brand.id) return reply.code(403).send({ error: "Not your campaign" });
        campaignId = camp.id;
      }

      // ensure a DiscoveryCreator row exists (lookups create it; create a stub if not)
      let disc = await prisma.discoveryCreator.findUnique({ where: { platform_handle: { platform, handle } } });
      if (!disc) disc = await prisma.discoveryCreator.create({ data: { platform, handle } });
      if (disc.claimedByCreatorId) return reply.code(409).send({ error: "Creator already on the platform — invite them directly" });

      const resolved = await resolveDiscoveryEmail(request.params.platform, handle);
      const claimUrl = `${FRONTEND_URL}/marketplace/claim/${platform}/${encodeURIComponent(handle)}`;

      const invite = await prisma.pendingInvite.create({
        data: {
          brandId: brand.id, discoveryId: disc.id, platform, handle, campaignId,
          offerUsdc: b.offerUsdc ? BigInt(b.offerUsdc) : null, message: b.message ?? null,
          contactEmail: resolved.email, status: resolved.email ? "EMAILED" : "PENDING",
          emailSentAt: resolved.email ? new Date() : null,
        },
      });

      let emailed = false;
      if (resolved.email) {
        try {
          await sendBrandOutreachEmail({
            email: resolved.email, brandName: brand.name, creatorHandle: handle, platform: String(platform),
            offerText: b.offerUsdc ? `Offer: ${(Number(b.offerUsdc) / 1e6).toLocaleString()} USDC` : (b.message ?? undefined),
            claimUrl,
          });
          emailed = true;
        } catch (err) {
          logger.warn({ err }, "[Discovery] outreach email failed");
        }
      }

      // brand-self-send deep links (always provided as a fallback / alternative)
      const text = `Hi @${handle}, ${brand.name} wants to work with you — see the offer: ${claimUrl}`;
      const selfSend = {
        x: `https://x.com/messages/compose?text=${encodeURIComponent(text)}`,
        mailto: resolved.email ? `mailto:${resolved.email}?subject=${encodeURIComponent(`${brand.name} × @${handle}`)}&body=${encodeURIComponent(text)}` : null,
        copy: text,
      };
      return { inviteId: invite.id, email: resolved.email, emailed, emailSource: resolved.source, claimUrl, selfSend };
    }
  );

  // Claim a discovery profile: a REGISTERED creator proves the handle is theirs via
  // their OAuth-connected account → becomes a real creator + pending invites convert.
  app.post<{ Body: { platform: string; handle: string } }>("/discovery/claim", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const me = await creatorByWallet(req.wallet!);
    if (!me) return reply.code(404).send({ error: "Register + connect the platform first" });
    const platform = String(request.body?.platform || "").toUpperCase();
    const handle = String(request.body?.handle || "");
    if (!platform || !handle) return reply.code(400).send({ error: "platform and handle required" });

    // ownership proof: the creator's OAuth-connected handle for that platform must match
    const owns =
      (platform === "X" && (me.xHandle ?? "").replace(/^@/, "").toLowerCase() === handle.replace(/^@/, "").toLowerCase()) ||
      (platform === "TIKTOK" && (me.tiktokHandle ?? "").replace(/^@/, "").toLowerCase() === handle.replace(/^@/, "").toLowerCase()) ||
      (platform === "YOUTUBE" && ((me.youtubeChannelId ?? "") === handle || (me.handle ?? "").toLowerCase() === handle.toLowerCase()));
    if (!owns) return reply.code(403).send({ error: `Connect the ${platform} account @${handle} (OAuth) to claim this profile` });

    const disc = await prisma.discoveryCreator.findUnique({ where: { platform_handle: { platform: platform as any, handle } } });
    if (!disc) return reply.code(404).send({ error: "Discovery profile not found" });
    if (disc.claimedByCreatorId && disc.claimedByCreatorId !== me.id) return reply.code(409).send({ error: "Already claimed" });

    await prisma.discoveryCreator.update({ where: { id: disc.id }, data: { claimedByCreatorId: me.id } });
    // convert any pending invites into real INVITED applications on funded campaigns
    const pending = await prisma.pendingInvite.findMany({ where: { discoveryId: disc.id, status: { in: ["PENDING", "EMAILED"] } } });
    let converted = 0;
    for (const p of pending) {
      if (p.campaignId) {
        await prisma.application.create({ data: { campaignId: p.campaignId, creatorId: me.id, initiatedBy: "BRAND", pitch: p.message, proposedRateUsdc: p.offerUsdc, status: "INVITED" } }).catch(() => null);
        converted++;
      }
      await prisma.pendingInvite.update({ where: { id: p.id }, data: { status: "CLAIMED" } });
    }
    return { ok: true, claimed: true, invitesConverted: converted };
  });

  // Hire profile
  app.get<{ Params: { handle: string } }>("/creators/:handle", async (req, reply) => {
    const c = await prisma.creator.findUnique({
      where: { handle: req.params.handle },
      select: {
        id: true, handle: true, displayName: true, avatarUrl: true, category: true, status: true,
        canAcceptDeals: true, kloutScore: true, kloutScorePillars: true, kloutScoreTier: true,
        kloutVerdict: true, dealReputationModifier: true, dealsCompleted: true,
        dealsDisputedAgainst: true, dealsNoShow: true, hireRateUsdc: true, hireServices: true,
        hireBlurb: true, revenueVerifiedAt: true, xHandle: true, tiktokHandle: true, youtubeChannelId: true,
      },
    });
    if (!c || !c.canAcceptDeals) return reply.code(404).send({ error: "Creator not found or not dealable" });

    // SCORE FALLBACK (P-score): a registered creator whose kloutScore wasn't
    // written yet still has a score in DiscoveryCreator (every valuation lookup
    // persists one there). Match by any of their connected handles → show it.
    let kloutScore = c.kloutScore, kloutScoreTier = c.kloutScoreTier, kloutScorePillars: any = c.kloutScorePillars;
    if (kloutScore == null) {
      const norm = (h?: string | null) => (h || "").replace(/^@/, "").trim();
      const cands = [c.handle, c.xHandle, c.tiktokHandle, c.youtubeChannelId].map(norm).filter(Boolean);
      if (cands.length) {
        const dc = await prisma.discoveryCreator.findFirst({
          where: { OR: cands.map((h) => ({ handle: { equals: h, mode: "insensitive" as const } })) },
          select: { score: true, scoreTier: true, scoreData: true },
        });
        if (dc?.score != null) { kloutScore = dc.score; kloutScoreTier = dc.scoreTier; kloutScorePillars = (dc.scoreData as any)?.pillars ?? kloutScorePillars; }
      }
    }

    const deals = await prisma.deal.findMany({
      where: { creatorId: c.id, status: { in: ["ACTIVE", "COMPLETING", "SETTLED"] } },
      include: { campaign: { include: { brand: true } }, milestones: true },
      orderBy: { createdAt: "desc" },
    });
    const earned = await prisma.escrowEvent.aggregate({
      where: { kind: "MilestoneReleasedEvent", campaign: { deal: { creatorId: c.id }, status: { in: SPENT_STATUSES } } },
      _sum: { amountUsdc: true },
    });
    return {
      ...c,
      kloutScore, kloutScoreTier, kloutScorePillars,
      hireRateUsdc: s(c.hireRateUsdc),
      score: effectiveScore({ kloutScore, dealReputationModifier: c.dealReputationModifier }),
      verifiedEarnedUsdc: s(earned._sum.amountUsdc ?? 0n),
      completedDeals: deals.map((d) => ({
        campaignId: d.campaignId, title: d.campaign.title, brand: d.campaign.brand.name,
        brandLogoUrl: d.campaign.brand.logoUrl, category: d.campaign.category,
        budgetUsdc: s(d.totalUsdc), status: d.status,
      })),
    };
  });

  // Leaderboard — verified earnings (creators) + spend (brands)
  app.get("/leaderboard", async () => {
    const creators = await prisma.creator.findMany({
      where: { dealsCompleted: { gt: 0 } },
      select: { id: true, handle: true, displayName: true, avatarUrl: true, dealsCompleted: true, dealsDisputedAgainst: true, dealsNoShow: true },
      orderBy: { dealsCompleted: "desc" },
      take: 25,
    });
    // released earnings for ALL 25 in ONE query (was an N+1 aggregate-per-creator):
    // pull the released events with their campaign→deal→creatorId, sum per creator in JS.
    const ids = creators.map((c) => c.id);
    const events = ids.length
      ? await prisma.escrowEvent.findMany({
          where: { kind: "MilestoneReleasedEvent", campaign: { status: { in: SPENT_STATUSES }, deal: { creatorId: { in: ids } } } },
          select: { amountUsdc: true, campaign: { select: { deal: { select: { creatorId: true } } } } },
        })
      : [];
    const sumByCreator = new Map<string, bigint>();
    for (const e of events) {
      const cid = e.campaign?.deal?.creatorId;
      if (cid) sumByCreator.set(cid, (sumByCreator.get(cid) ?? 0n) + (e.amountUsdc ?? 0n));
    }
    const earnings = creators.map(({ id, ...c }) => {
      const done = c.dealsCompleted;
      const bad = c.dealsDisputedAgainst + c.dealsNoShow;
      return { ...c, earningsUsdc: s(sumByCreator.get(id) ?? 0n), fulfilmentPct: done + bad === 0 ? 100 : Math.round((done / (done + bad)) * 100) };
    });
    const brands = await prisma.brand.findMany({
      include: { campaigns: { select: { budgetUsdc: true, status: true } } },
    });
    return {
      creators: earnings.sort((a, b) => Number(BigInt(b.earningsUsdc!) - BigInt(a.earningsUsdc!))),
      brands: brands
        .map((b) => {
          const funded = b.campaigns.filter((c) => SPENT_STATUSES.includes(c.status));
          return { id: b.id, name: b.name, logoUrl: b.logoUrl, category: b.category,
            spendUsdc: funded.reduce((acc, c) => acc + c.budgetUsdc, 0n).toString(), campaigns: funded.length };
        })
        .sort((a, b) => Number(BigInt(b.spendUsdc) - BigInt(a.spendUsdc)))
        .slice(0, 25),
    };
  });

  // ════ BRAND (wallet-auth) ═══════════════════════════════════════════════

  // logoUrl may only point at our own R2 origins (mirrors creators PATCH /avatar —
  // upload-only, never an arbitrary external URL → no XSS/SSRF surface)
  const r2LogoOrigins = (): string[] =>
    [
      process.env.R2_PUBLIC_URL,
      process.env.R2_ACCOUNT_ID
        ? `https://${process.env.R2_BUCKET_NAME || "creator-economy-uploads"}.${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
        : null,
    ].filter(Boolean) as string[];

  app.post<{ Body: { name: string; notificationEmail?: string; logoUrl?: string; bio?: string; category?: string; socials?: Record<string, string> } }>(
    "/brands",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const { name, notificationEmail, logoUrl, bio, category, socials } = request.body;
      if (!name?.trim()) return reply.code(400).send({ error: "name required" });
      const allowed = r2LogoOrigins();
      // Compare URL ORIGINS, not string prefixes (review fix): startsWith() would accept
      // `https://<allowed-origin>.evil.com/...`.
      const originOk = (() => {
        if (!logoUrl || allowed.length === 0) return true;
        let o: string;
        try { o = new URL(logoUrl).origin; } catch { return false; }
        return allowed.some((a) => { try { return new URL(a).origin === o; } catch { return false; } });
      })();
      if (!originOk) {
        return reply.code(400).send({ error: "Invalid logo URL origin" });
      }
      const brand = await prisma.brand.upsert({
        where: { walletAddress: req.wallet! },
        create: { walletAddress: req.wallet!, name: name.trim(), logoUrl, bio, category, socials: socials ?? {} },
        update: { name: name.trim(), logoUrl, bio, category, ...(socials ? { socials } : {}) },
      });
      // Brand email (L7) — wallet-keyed NotificationContact, NOT a Brand column.
      // NO auto-verify — same path as creators.ts:474 (normal verify-mail; field is user-editable even if Privy-autofilled).
      if (notificationEmail) {
        await attachNotificationEmail(req.wallet!, notificationEmail).catch((err) =>
          logger.warn({ err, wallet: req.wallet! }, "[Marketplace] brand notification contact upsert failed")
        );
      }
      return brand;
    }
  );

  // Presigned R2 upload for the brand logo (mirrors creators /avatar-upload-url).
  // Wallet-keyed — no Brand row required yet, so the onboard form can upload
  // BEFORE the profile exists; the upsert above then persists the logoUrl.
  app.get<{ Querystring: { contentType?: string } }>(
    "/brands/logo-upload-url",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const contentType = request.query.contentType || "";
      const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
      if (!allowed.has(contentType)) {
        return reply.code(400).send({ error: "Only JPG, PNG and WebP images are allowed" });
      }
      const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
      const key = `brand-logos/${req.wallet!.slice(0, 6)}_${Date.now()}.${ext}`;
      try {
        const uploadUrl = await getPresignedUploadUrl(key, contentType);
        const publicBase = process.env.R2_PUBLIC_URL;
        const accountId = process.env.R2_ACCOUNT_ID;
        const bucket = process.env.R2_BUCKET_NAME || "creator-economy-uploads";
        const logoUrl = publicBase
          ? `${publicBase}/${key}`
          : `https://${bucket}.${accountId}.r2.cloudflarestorage.com/${key}`;
        return { uploadUrl, logoUrl };
      } catch (err: any) {
        logger.error({ err }, "[Marketplace] presigned logo upload URL failed");
        return reply.code(500).send({ error: err.message || "Failed to create upload URL" });
      }
    }
  );

  app.get("/brands/me/profile", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const brand = await prisma.brand.findUnique({
      where: { walletAddress: req.wallet! },
      include: { campaigns: { include: { brand: true, tasks: true, deal: { include: { milestones: true } }, _count: { select: { applications: true, participations: true } } }, orderBy: { createdAt: "desc" } } },
    });
    if (!brand) return reply.code(404).send({ error: "No brand profile yet" });
    return { ...brand, campaigns: brand.campaigns.map(pubCampaign) };
  });

  // Create campaign DRAFT (wizard submit; funding is a separate signed step)
  app.post<{ Body: any }>("/campaigns", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const brand = await prisma.brand.findUnique({ where: { walletAddress: req.wallet! } });
    if (!brand) return reply.code(400).send({ error: "Create your brand profile first" });

    const b = (request.body ?? {}) as any;
    const mode = b.mode === "QUEST" ? "QUEST" : "DEAL";
    if (!b.title?.trim() || !b.description?.trim()) return reply.code(400).send({ error: "title and description required" });

    let budget: bigint;
    let requiredElements: RequiredElements | null = null;
    // DEAL milestones now carry a verifiable metric gate (P1): {title, metric, threshold, amountUsdc}
    let milestones: { title: string; amountUsdc: string; deadline?: string; metric?: string; threshold?: string; clickDestUrl?: string; clickLocation?: string }[] = [];

    if (mode === "DEAL") {
      // Deal = exactly ONE platform — verification only ever reads platforms[0] (P19)
      const platform = String((Array.isArray(b.platforms) ? b.platforms[0] : b.platforms) ?? "");
      if (!DEAL_PLATFORMS.includes(platform as any)) return reply.code(400).send({ error: `Deal needs exactly one platform: ${DEAL_PLATFORMS.join(", ")}` });
      b.platforms = [platform];

      milestones = Array.isArray(b.milestones) ? b.milestones : [];
      requiredElements = buildRequiredElements(platform, b.requiredElements); // before validate: the VIEWS↔video rule reads elements.media
      const msErr = validateMilestones(platform, milestones, { withClicks: true, elements: requiredElements });
      if (msErr) return reply.code(400).send({ error: msErr });
      budget = milestones.reduce((acc, m) => acc + BigInt(m.amountUsdc), 0n);
    } else {
      if (!isRawAmt(b.poolUsdc)) return reply.code(400).send({ error: "poolUsdc must be a non-negative integer (raw USDC)" });
      budget = BigInt(b.poolUsdc);
      if (!Number(b.winnerCount) || Number(b.winnerCount) < 1) return reply.code(400).send({ error: "winnerCount required" });
      const tasks: any[] = Array.isArray(b.tasks) ? b.tasks : [];
      if (tasks.length === 0) return reply.code(400).send({ error: "at least one task required" });
      // every task type must be verifiable on its platform (P9 matrix)
      for (const t of tasks) {
        if (!isTaskValid(t.platform, t.type)) return reply.code(400).send({ error: `task "${t.type}" is not verifiable on ${t.platform}` });
        const params = t.params ?? {};
        // CLICKS task: needs a destination URL + a supported placement + a click goal.
        // The tracked link IS the authenticity tag, so the content-tag rule is N/A here.
        if (t.type === "LINK_CLICKS") {
          if (!isValidHttpUrl(params.clickDestUrl)) return reply.code(400).send({ error: "CLICKS task needs a valid destination URL (http/https)" });
          if (!(PLATFORM_CLICK_LOCATIONS[t.platform as keyof typeof PLATFORM_CLICK_LOCATIONS] ?? []).includes(String(params.clickLocation) as "POST" | "BIO")) return reply.code(400).send({ error: `CLICKS location not supported on ${t.platform}` });
          const minMetric = positiveSafeInt(params.minMetric);
          if (minMetric == null) return reply.code(400).send({ error: "CLICKS task needs a positive integer click goal" });
          params.minMetric = minMetric;
          continue;
        }
        // post-authenticity rule (§19.1): a count-threshold task MUST carry a content tag
        if (params.minMetric && !(params.hashtag || params.cashtag || params.mention || params.account || params.link)) {
          return reply.code(400).send({ error: "metric-threshold tasks must include a content tag (hashtag/cashtag/mention)" });
        }
        if (params.minMetric && params.metricKey && !isMetricValid(t.platform, String(params.metricKey))) {
          return reply.code(400).send({ error: `metric "${params.metricKey}" is not verifiable on ${t.platform}` });
        }
        // VIEWS↔video coupling (IG): a views threshold only moves on video/Reel posts, so it is
        // only offerable on the POST_VIDEO task — image submissions could never qualify.
        if (params.minMetric && requiresVideoForViews(t.platform, String(params.metricKey ?? "").toUpperCase()) && t.type !== "POST_VIDEO") {
          return reply.code(400).send({ error: `a views threshold on ${t.platform} requires the POST_VIDEO task type (views only exist on video/Reel posts)` });
        }
      }
    }
    if (budget < MIN_DEAL_USDC) return reply.code(400).send({ error: `minimum campaign size is ${MIN_DEAL_USDC} raw USDC` });

    const campaign = await prisma.campaign.create({
      data: {
        brandId: brand.id,
        mode,
        title: b.title.trim(),
        description: b.description.trim(),
        category: b.category ?? null,
        platforms: Array.isArray(b.platforms) ? b.platforms : [],
        budgetUsdc: budget,
        feeBpsSnapshot: FEE_BPS,
        status: "DRAFT",
        endAt: b.endAt ? new Date(b.endAt) : null,
        eligibilityMinFollowers: b.eligibilityMinFollowers ? BigInt(b.eligibilityMinFollowers) : null,
        eligibilityMinScore: b.eligibilityMinScore ? Number(b.eligibilityMinScore) : null,
        aiGuidelines: b.aiGuidelines ?? null,
        openApply: b.openApply !== false,
        milestonesDef: mode === "DEAL"
          ? (milestones.map((m) => ({
              title: m.title, amountUsdc: m.amountUsdc, deadline: m.deadline, metric: m.metric || "POSTED", threshold: m.threshold,
              // CLICKS only: destination + placement location (used to mint the tracked link at deal-open)
              ...(isClickMetric(m.metric || "") ? { clickDestUrl: String(m.clickDestUrl).trim(), clickLocation: String(m.clickLocation) } : {}),
            })) as any)
          : undefined,
        requiredElements: requiredElements as any,
        questType: mode === "QUEST" ? (b.questType ?? "FCFS") : null,
        winnerCount: mode === "QUEST" ? Number(b.winnerCount) : null,
        tasks: {
          create: (b.tasks ?? []).map((t: any, i: number) => ({
            type: t.type, platform: t.platform, params: t.params ?? {},
            aiGuidelines: t.aiGuidelines ?? null, required: t.required !== false, sortOrder: i,
          })),
        },
      },
    });

    // Pre-create invites (notified only on launch — fund-confirm)
    const invites: { handle: string; message?: string; rateUsdc?: string }[] = Array.isArray(b.invites) ? b.invites : [];
    for (const inv of invites) {
      const cr = await prisma.creator.findUnique({ where: { handle: inv.handle } });
      if (!cr || !cr.canAcceptDeals) continue;
      await prisma.application.create({
        data: {
          campaignId: campaign.id, creatorId: cr.id, initiatedBy: "BRAND",
          pitch: inv.message ?? b.inviteMsg ?? null,
          proposedRateUsdc: inv.rateUsdc ? BigInt(inv.rateUsdc) : cr.hireRateUsdc,
          status: "INVITED",
        },
      }).catch(() => null);
    }

    return { id: campaign.id, status: campaign.status };
  });

  // Funding step 1: serialized instructions for the brand wallet to sign
  app.post<{ Params: { id: string } }>("/campaigns/:id/fund-init", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const c = await prisma.campaign.findUnique({ where: { id: request.params.id }, include: { brand: true } });
    if (!c) return reply.code(404).send({ error: "Campaign not found" });
    if (c.brand.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your campaign" });
    if (c.status !== "DRAFT") return reply.code(400).send({ error: "Campaign already funded" });
    // Build the create_campaign instructions for the wallet to sign. We do NOT persist
    // the index/PDA here: the on-chain brand_state counter only advances on a SUCCESSFUL
    // create_campaign, so reserving the index in the DB before the tx lands means any
    // cancelled/failed signature permanently blocks the next funding (unique
    // (brandId,campaignIndex) collision). Instead the client echoes these back to
    // fund-confirm, which verifies them on-chain before persisting.
    const built = await buildCreateCampaignInstructions({
      brandWallet: req.wallet!, mode: c.mode as "DEAL" | "QUEST", totalAmount: c.budgetUsdc,
    });
    const fee = (c.budgetUsdc * BigInt(FEE_BPS)) / 10000n;
    return { ...built, poolUsdc: s(c.budgetUsdc), feeUsdc: fee.toString(), totalToFundUsdc: (c.budgetUsdc + fee).toString() };
  });

  // Funding step 2: confirm the signed tx → verify on-chain → FUNDED + send invites
  app.post<{ Params: { id: string }; Body: { signature: string; campaignPda?: string; campaignIndex?: string; vaultAta?: string } }>(
    "/campaigns/:id/fund-confirm",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const c = await prisma.campaign.findUnique({ where: { id: request.params.id }, include: { brand: true, applications: { include: { creator: true } } } });
      if (!c) return reply.code(404).send({ error: "Campaign not found" });
      if (c.brand.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your campaign" });

      // The PDA/index/vault come from fund-init (echoed by the client). They are NOT trusted
      // blindly — we fetch the on-chain campaign at that PDA and require it to belong to THIS
      // brand with the exact budget, which is impossible to forge. Fall back to a persisted
      // value if present (legacy campaigns funded before this change).
      const pda = request.body?.campaignPda ?? c.escrowCampaignPda;
      if (!pda) return reply.code(400).send({ error: "campaignPda required (run fund-init first)" });

      const onChain = await fetchCampaignOnChain(pda);
      if (!onChain) return reply.code(400).send({ error: "Campaign not found on-chain yet — tx not confirmed" });
      if (onChain.brand !== c.brand.walletAddress) return reply.code(400).send({ error: "On-chain brand mismatch" });
      if (onChain.totalAmount !== c.budgetUsdc) return reply.code(400).send({ error: "On-chain amount mismatch" });

      // Persist the now-confirmed on-chain identity (index/PDA/vault) atomically with FUNDED.
      // onChain.index is the source of truth; the unique (brandId,campaignIndex) constraint
      // still guards against a stale row holding the same index — surface that cleanly.
      try {
        await prisma.campaign.update({
          where: { id: c.id },
          data: {
            status: "FUNDED", startAt: new Date(), fundTx: request.body?.signature ?? null,
            campaignIndex: onChain.index, escrowCampaignPda: pda,
            vaultAta: request.body?.vaultAta ?? onChain.vault ?? c.vaultAta,
          },
        });
      } catch (e: any) {
        if (e?.code === "P2002") return reply.code(409).send({ error: "This campaign index is already taken on-chain — refresh and try again" });
        throw e;
      }
      if (request.body?.signature) await indexEscrowTransaction(request.body.signature).catch(() => 0);

      // notify invited creators now (launch moment, §5.1)
      for (const a of c.applications.filter((x) => x.status === "INVITED")) {
        notify(a.creator.walletAddress, "MARKET_INVITE", {
          dedupeKey: `mkt-invite:${a.id}`,
          payload: {
            subject: `${c.brand.name} wants to work with you — ${c.title}`,
            badge: "INVITE",
            heading: `${c.brand.name} is inviting you to a deal`,
            body: `"${a.pitch ?? c.title}" — ${(Number(c.budgetUsdc) / 1e6).toLocaleString()} USDC budget in escrow. Accept or decline the invite in My Deals.`,
            ctaText: "View invite →",
            ctaUrl: `${FRONTEND_URL}/marketplace/my-deals`,
          },
        }).catch(() => null);
      }
      return { ok: true, status: "FUNDED" };
    }
  );

  // Brand-initiated cancel & refund — ONLY before any creator has accepted.
  // Gate: campaign is FUNDED (not yet ACTIVE) and NO deal exists → released==0 on
  // chain → the full escrow returns. Once a deal is open, money moves only via
  // milestones / disputes / the deadline no-show path (campaignMonitorJob). The
  // on-chain refund is admin-signed (brand can't self-call), so the backend signs
  // on the brand's behalf. The 5% fee already went to treasury and is NOT refunded.
  app.post<{ Params: { id: string } }>("/campaigns/:id/cancel-refund", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const c = await prisma.campaign.findUnique({ where: { id: request.params.id }, include: { brand: true, deal: true } });
    if (!c) return reply.code(404).send({ error: "Campaign not found" });
    if (c.brand.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your campaign" });
    if (c.status !== "FUNDED") return reply.code(400).send({ error: "Only a funded, not-yet-active campaign can be cancelled here" });
    if (c.deal) return reply.code(400).send({ error: "A creator already accepted — refund runs via the deal/dispute/deadline flow, not here" });
    if (!c.escrowCampaignPda) return reply.code(400).send({ error: "Campaign was never funded on-chain" });

    // chain is the source of truth for what is still refundable (total − released)
    const onChain = await fetchCampaignOnChain(c.escrowCampaignPda);
    if (!onChain) return reply.code(400).send({ error: "Campaign not found on-chain" });
    const unreleased = onChain.totalAmount - onChain.releasedAmount;
    if (unreleased <= 0n) return reply.code(400).send({ error: "Nothing left to refund" });

    const res = await refundOnChain({ campaignPda: c.escrowCampaignPda, brandWallet: c.brand.walletAddress, amount: unreleased });
    if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);

    await prisma.campaign.update({ where: { id: c.id }, data: { status: "REFUNDED" } });
    // any standing invites/applications/outreach are now void
    await prisma.application.updateMany({ where: { campaignId: c.id, status: { in: ["SUBMITTED", "INVITED"] } }, data: { status: "EXPIRED" } });
    await prisma.pendingInvite.updateMany({ where: { campaignId: c.id, status: { in: ["PENDING", "EMAILED"] } }, data: { status: "EXPIRED" } });

    return { ok: true, status: "REFUNDED", refundedUsdc: unreleased.toString(), signature: res.sig };
  });

  // ═══ MULTI-CREATOR BUNDLE (§22.1) — N 1:1 DEAL campaigns under one brief ═════
  // Create N DRAFT DEAL campaigns sharing a briefGroupId, each invited to one creator.
  app.post<{ Body: any }>("/campaigns/bundle", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const brand = await prisma.brand.findUnique({ where: { walletAddress: req.wallet! } });
    if (!brand) return reply.code(400).send({ error: "Create your brand profile first" });
    const b = (request.body ?? {}) as any;
    if (!b.title?.trim() || !b.description?.trim()) return reply.code(400).send({ error: "title and description required" });
    const legs: any[] = Array.isArray(b.legs) ? b.legs : [];
    if (legs.length < 2) return reply.code(400).send({ error: "a bundle needs ≥2 creators (use the normal flow for 1)" });
    if (legs.length > 4) return reply.code(400).send({ error: "max 4 creators per single-signature bundle (split into two bundles for more)" });

    // brief-level platform (one) + required elements — shared by every leg (P1/P9/P19)
    const platform = String((Array.isArray(b.platforms) ? b.platforms[0] : b.platforms) ?? "");
    if (!DEAL_PLATFORMS.includes(platform as any)) return reply.code(400).send({ error: `Bundle needs exactly one platform: ${DEAL_PLATFORMS.join(", ")}` });
    b.platforms = [platform];
    const requiredElements = buildRequiredElements(platform, b.requiredElements);

    // validate every leg up-front (all-or-nothing) — creator exists, dealable, budget + metrics ok
    const prepared: { creatorId: string; handle: string; budget: bigint; milestones: any[]; message?: string }[] = [];
    for (const leg of legs) {
      const ms: { title: string; amountUsdc: string; deadline?: string; metric?: string; threshold?: string }[] = Array.isArray(leg.milestones) ? leg.milestones : [];
      const legErr = validateMilestones(platform, ms, { prefix: `leg @${leg.handle}: `, elements: requiredElements });
      if (legErr) return reply.code(400).send({ error: legErr });
      const budget = ms.reduce((acc, m) => acc + BigInt(m.amountUsdc || "0"), 0n);
      if (budget < MIN_DEAL_USDC) return reply.code(400).send({ error: `leg @${leg.handle}: minimum ${MIN_DEAL_USDC} raw USDC` });
      const cr = await prisma.creator.findUnique({ where: { handle: leg.handle } });
      if (!cr || !cr.canAcceptDeals) return reply.code(400).send({ error: `leg @${leg.handle}: creator not found or not dealable` });
      prepared.push({
        creatorId: cr.id, handle: leg.handle, budget, message: leg.message,
        milestones: ms.map((m) => ({ title: m.title, amountUsdc: m.amountUsdc, deadline: m.deadline, metric: m.metric || "POSTED", threshold: m.threshold })),
      });
    }

    const briefGroupId = randomUUID();
    const created: { campaignId: string; handle: string; budgetUsdc: string }[] = [];
    for (const p of prepared) {
      const campaign = await prisma.campaign.create({
        data: {
          brandId: brand.id, mode: "DEAL", briefGroupId,
          title: b.title.trim(), description: b.description.trim(), category: b.category ?? null,
          platforms: Array.isArray(b.platforms) ? b.platforms : [],
          budgetUsdc: p.budget, feeBpsSnapshot: FEE_BPS, status: "DRAFT",
          endAt: b.endAt ? new Date(b.endAt) : null,
          eligibilityMinFollowers: b.eligibilityMinFollowers ? BigInt(b.eligibilityMinFollowers) : null,
          eligibilityMinScore: b.eligibilityMinScore ? Number(b.eligibilityMinScore) : null,
          openApply: false, // bundle legs are invite-only (a specific creator each)
          milestonesDef: p.milestones,
          requiredElements: requiredElements as any,
          applications: { create: { creatorId: p.creatorId, initiatedBy: "BRAND", pitch: p.message ?? b.inviteMsg ?? null, status: "INVITED" } },
        },
      });
      created.push({ campaignId: campaign.id, handle: p.handle, budgetUsdc: p.budget.toString() });
    }
    const totalPool = prepared.reduce((acc, p) => acc + p.budget, 0n);
    return { briefGroupId, legs: created, totalPoolUsdc: totalPool.toString(), feeUsdc: ((totalPool * BigInt(FEE_BPS)) / 10000n).toString() };
  });

  // Bundle funding step 1: one instruction set for ALL legs → brand signs ONCE
  app.post<{ Params: { groupId: string } }>("/campaigns/bundle/:groupId/fund-init", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const camps = await prisma.campaign.findMany({ where: { briefGroupId: request.params.groupId }, include: { brand: true }, orderBy: { createdAt: "asc" } });
    if (camps.length === 0) return reply.code(404).send({ error: "Bundle not found" });
    if (camps[0].brand.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your bundle" });
    const draft = camps.filter((c) => c.status === "DRAFT");
    if (draft.length === 0) return reply.code(400).send({ error: "Bundle already funded" });

    const built = await buildCampaignBundleInstructions({
      brandWallet: req.wallet!,
      legs: draft.map((c) => ({ campaignId: c.id, totalAmount: c.budgetUsdc })),
    });
    // persist each leg's on-chain refs
    for (const leg of built.legs) {
      await prisma.campaign.update({
        where: { id: leg.campaignId },
        data: { campaignIndex: BigInt(leg.campaignIndex), escrowCampaignPda: leg.campaignPda, vaultAta: leg.vaultAta },
      });
    }
    const pool = draft.reduce((acc, c) => acc + c.budgetUsdc, 0n);
    const fee = (pool * BigInt(FEE_BPS)) / 10000n;
    return { instructions: built.instructions, legs: built.legs, poolUsdc: pool.toString(), feeUsdc: fee.toString(), totalToFundUsdc: (pool + fee).toString() };
  });

  // Bundle funding step 2: verify EVERY leg on-chain → all FUNDED + invites out
  app.post<{ Params: { groupId: string }; Body: { signature?: string } }>("/campaigns/bundle/:groupId/fund-confirm", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const camps = await prisma.campaign.findMany({ where: { briefGroupId: request.params.groupId }, include: { brand: true, applications: { include: { creator: true } } }, orderBy: { createdAt: "asc" } });
    if (camps.length === 0) return reply.code(404).send({ error: "Bundle not found" });
    if (camps[0].brand.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your bundle" });

    let confirmed = 0;
    for (const c of camps) {
      if (c.status !== "DRAFT" || !c.escrowCampaignPda) continue;
      const onChain = await fetchCampaignOnChain(c.escrowCampaignPda);
      if (!onChain || onChain.totalAmount !== c.budgetUsdc) continue; // this leg not on-chain yet
      await prisma.campaign.update({ where: { id: c.id }, data: { status: "FUNDED", startAt: new Date(), fundTx: request.body?.signature ?? null } });
      confirmed++;
      for (const a of c.applications.filter((x) => x.status === "INVITED")) {
        notify(a.creator.walletAddress, "MARKET_INVITE", {
          dedupeKey: `mkt-invite:${a.id}`,
          payload: {
            subject: `${c.brand.name} wants to work with you — ${c.title}`,
            badge: "INVITE", heading: `${c.brand.name} is inviting you to a deal`,
            body: `"${a.pitch ?? c.title}" — ${(Number(c.budgetUsdc) / 1e6).toLocaleString()} USDC budget in escrow. Accept/decline in My Deals.`,
            ctaText: "View invite →", ctaUrl: `${FRONTEND_URL}/marketplace/my-deals`,
          },
        }).catch(() => null);
      }
    }
    if (request.body?.signature) await indexEscrowTransaction(request.body.signature).catch(() => 0);
    return { ok: true, confirmed, total: camps.length };
  });

  // Bundle group view — all legs + their status (brand dashboard)
  app.get<{ Params: { groupId: string } }>("/campaigns/bundle/:groupId", async (request) => {
    const camps = await prisma.campaign.findMany({
      where: { briefGroupId: request.params.groupId },
      include: { brand: true, deal: { include: { creator: true, milestones: true } }, applications: { include: { creator: true } } },
      orderBy: { createdAt: "asc" },
    });
    if (camps.length === 0) return { legs: [] };
    return {
      briefGroupId: request.params.groupId,
      title: camps[0].title, brand: camps[0].brand.name,
      totalPoolUsdc: camps.reduce((acc, c) => acc + c.budgetUsdc, 0n).toString(),
      legs: camps.map((c) => ({
        campaignId: c.id, status: c.status, budgetUsdc: s(c.budgetUsdc),
        creator: c.deal?.creator?.handle ?? c.applications[0]?.creator?.handle ?? null,
        dealStatus: c.deal?.status ?? null,
        milestones: c.deal?.milestones.map((m) => ({ index: m.index, title: m.title, amountUsdc: s(m.amountUsdc), status: m.status })) ?? [],
      })),
    };
  });

  // Brand invites a creator to an EXISTING funded campaign (hire flow)
  app.post<{ Params: { id: string }; Body: { handle: string; message?: string; rateUsdc?: string } }>(
    "/campaigns/:id/invite",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const c = await prisma.campaign.findUnique({ where: { id: request.params.id }, include: { brand: true, deal: true } });
      if (!c) return reply.code(404).send({ error: "Campaign not found" });
      if (c.brand.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your campaign" });
      if (c.mode === "DEAL" && c.deal) return reply.code(400).send({ error: "Deal already opened (1:1)" });
      const cr = await prisma.creator.findUnique({ where: { handle: request.body.handle } });
      if (!cr || !cr.canAcceptDeals) return reply.code(404).send({ error: "Creator not dealable" });

      const a = await prisma.application.upsert({
        where: { campaignId_creatorId: { campaignId: c.id, creatorId: cr.id } },
        create: {
          campaignId: c.id, creatorId: cr.id, initiatedBy: "BRAND",
          pitch: request.body.message ?? null,
          proposedRateUsdc: request.body.rateUsdc ? BigInt(request.body.rateUsdc) : cr.hireRateUsdc,
          status: "INVITED",
        },
        update: { status: "INVITED", pitch: request.body.message ?? undefined },
      });
      if (c.status !== "DRAFT") {
        notify(cr.walletAddress, "MARKET_INVITE", {
          dedupeKey: `mkt-invite:${a.id}:${Date.now()}`,
          payload: {
            subject: `${c.brand.name} wants to work with you — ${c.title}`,
            badge: "INVITE",
            heading: `${c.brand.name} is inviting you`,
            body: `"${request.body.message ?? c.title}" — escrow-funded campaign. Accept or decline in My Deals.`,
            ctaText: "View invite →",
            ctaUrl: `${FRONTEND_URL}/marketplace/my-deals`,
          },
        }).catch(() => null);
        await notifyAgencyOfBrandInvite(cr.id, a.id, c.title); // §F1.6
      }
      return { ok: true, applicationId: a.id };
    }
  );

  // Brand accepts an application → on-chain open_deal → ACTIVE
  app.post<{ Params: { id: string; appId: string } }>(
    "/campaigns/:id/applications/:appId/accept",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const c = await prisma.campaign.findUnique({
        where: { id: request.params.id },
        include: { brand: true, deal: true, applications: { include: { creator: true } } },
      });
      if (!c) return reply.code(404).send({ error: "Campaign not found" });
      if (c.brand.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your campaign" });
      const a = c.applications.find((x) => x.id === request.params.appId);
      if (!a) return reply.code(404).send({ error: "Application not found" });
      return openDealAndActivate(c, a, reply);
    }
  );

  // Brand rejects an application
  app.post<{ Params: { id: string; appId: string } }>(
    "/campaigns/:id/applications/:appId/reject",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const a = await prisma.application.findUnique({ where: { id: request.params.appId }, include: { campaign: { include: { brand: true } } } });
      if (!a || a.campaignId !== request.params.id) return reply.code(404).send({ error: "Application not found" });
      if (a.campaign.brand.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your campaign" });
      await prisma.application.update({ where: { id: a.id }, data: { status: "REJECTED", respondedAt: new Date() } });
      return { ok: true };
    }
  );

  // Quest reclaim (brand) after the claim window
  app.post<{ Params: { id: string } }>("/campaigns/:id/reclaim-init", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const c = await prisma.campaign.findUnique({ where: { id: request.params.id }, include: { brand: true } });
    if (!c?.escrowCampaignPda) return reply.code(404).send({ error: "Campaign not found" });
    if (c.brand.walletAddress !== req.wallet) return reply.code(403).send({ error: "Not your campaign" });
    return buildReclaimQuestInstructions({ campaignPda: c.escrowCampaignPda, brandWallet: req.wallet! });
  });

  // ════ CREATOR (wallet-auth) ═════════════════════════════════════════════

  // My marketplace dashboard
  app.get("/me", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const me = await creatorByWallet(req.wallet!);
    if (!me) return reply.code(404).send({ error: "No creator profile" });
    const [applications, deals, wins, payouts, trackedLinks] = await Promise.all([
      prisma.application.findMany({ where: { creatorId: me.id }, include: { campaign: { include: { brand: true } } }, orderBy: { createdAt: "desc" } }),
      prisma.deal.findMany({ where: { creatorId: me.id }, include: { campaign: { include: { brand: true } }, milestones: { orderBy: { index: "asc" } } }, orderBy: { createdAt: "desc" } }),
      prisma.questWinner.findMany({ where: { creatorId: me.id }, include: { campaign: { include: { brand: true } } } }),
      prisma.escrowEvent.findMany({
        where: { kind: { in: ["MilestoneReleasedEvent", "QuestClaimEvent"] }, campaign: { status: { in: SPENT_STATUSES }, OR: [{ deal: { creatorId: me.id } }, { winners: { some: { creatorId: me.id } } }] } },
        orderBy: { timestamp: "desc" }, take: 50, include: { campaign: { include: { brand: true } } },
      }),
      prisma.trackedLink.findMany({ where: { creatorId: me.id } }),
    ]);
    // CLICKS milestones: surface the creator's tracked link + live count (derived from
    // LinkClick rows — single source of truth), keyed by campaign+index.
    const tlByKey = new Map(trackedLinks.map((t) => [`${t.campaignId}:${t.milestoneIndex}`, t]));
    const tlCounts = await prisma.linkClick.groupBy({ by: ["trackedLinkId"], where: { trackedLinkId: { in: trackedLinks.map((t) => t.id) } }, _count: { _all: true } });
    const tlCountMap = new Map(tlCounts.map((x) => [x.trackedLinkId, x._count._all]));
    const enrichMilestone = (campaignId: string) => (m: any) => {
      const base = pubMilestone(m);
      const tl = tlByKey.get(`${campaignId}:${m.index}`);
      return tl ? { ...base, trackedLink: { url: `${FRONTEND_URL}/l/${tl.shortId}`, location: tl.location, clicks: tlCountMap.get(tl.id) ?? 0, destinationUrl: tl.destinationUrl } } : base;
    };
    return {
      creator: { id: me.id, handle: me.handle, displayName: me.displayName, avatarUrl: me.avatarUrl,
        canAcceptDeals: me.canAcceptDeals, score: effectiveScore(me as any),
        dealsCompleted: me.dealsCompleted, hireRateUsdc: s(me.hireRateUsdc), hireServices: me.hireServices, hireBlurb: me.hireBlurb },
      invites: applications.filter((a) => a.status === "INVITED").map((a) => ({
        id: a.id, campaignId: a.campaignId, title: a.campaign.title, brand: a.campaign.brand.name,
        brandLogoUrl: a.campaign.brand.logoUrl, pitch: a.pitch, proposedRateUsdc: s(a.proposedRateUsdc),
      })),
      applications: applications.filter((a) => a.status !== "INVITED").map((a) => ({
        id: a.id, campaignId: a.campaignId, title: a.campaign.title, brand: a.campaign.brand.name,
        proposedRateUsdc: s(a.proposedRateUsdc), status: a.status,
      })),
      deals: deals.map((d) => ({
        id: d.id, campaignId: d.campaignId, title: d.campaign.title, brand: d.campaign.brand.name,
        brandLogoUrl: d.campaign.brand.logoUrl, totalUsdc: s(d.totalUsdc), status: d.status,
        milestones: d.milestones.map(enrichMilestone(d.campaignId)),
      })),
      questWins: wins.map((w) => ({
        campaignId: w.campaignId, title: w.campaign.title, brand: w.campaign.brand.name,
        amountUsdc: s(w.amountUsdc), claimed: w.claimed, claimTx: w.claimTx, merkleProof: w.merkleProof,
      })),
      payouts: payouts.map((p) => ({ campaign: p.campaign?.title, brand: p.campaign ? undefined : null, kind: p.kind, amountUsdc: s(p.amountUsdc), tx: p.txSignature, timestamp: p.timestamp })),
    };
  });

  // Update my hire profile (rate card)
  app.patch<{ Body: { hireRateUsdc?: string; hireServices?: string[]; hireBlurb?: string } }>(
    "/me/hire-profile",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const me = await creatorByWallet(req.wallet!);
      if (!me) return reply.code(404).send({ error: "No creator profile" });
      const b = request.body ?? {};
      const updated = await prisma.creator.update({
        where: { id: me.id },
        data: {
          ...(b.hireRateUsdc !== undefined ? { hireRateUsdc: BigInt(b.hireRateUsdc) } : {}),
          ...(Array.isArray(b.hireServices) ? { hireServices: b.hireServices.slice(0, 8) } : {}),
          ...(b.hireBlurb !== undefined ? { hireBlurb: b.hireBlurb } : {}),
        },
        select: { hireRateUsdc: true, hireServices: true, hireBlurb: true },
      });
      return { ...updated, hireRateUsdc: s(updated.hireRateUsdc) };
    }
  );

  // Apply to a deal campaign
  app.post<{ Params: { id: string }; Body: { pitch?: string; proposedRateUsdc?: string; creatorId?: string } }>(
    "/campaigns/:id/apply",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      // Target creator: the body's creatorId (agency-on-behalf) OR the caller themselves.
      const targetCreatorId = (request.body as any)?.creatorId as string | undefined;
      const me = targetCreatorId
        ? await prisma.creator.findUnique({ where: { id: targetCreatorId } })
        : await creatorByWallet(req.wallet!);
      if (!me) return reply.code(404).send({ error: "No creator profile" });
      const { allowed, activeLink } = await canActOnCreator(req.wallet!, me);
      if (!allowed) return reply.code(403).send({ error: "Not authorized to act for this creator" });
      if (!me.canAcceptDeals) return reply.code(403).send({ error: "Complete onboarding to accept deals" });
      const c = await prisma.campaign.findUnique({ where: { id: request.params.id }, include: { deal: true } });
      if (!c || c.status !== "FUNDED") return reply.code(400).send({ error: "Campaign not open for applications" });
      if (c.mode !== "DEAL") return reply.code(400).send({ error: "Quests use /participate" });
      if (c.deal) return reply.code(400).send({ error: "Deal already opened" });
      if (!c.openApply) return reply.code(403).send({ error: "Invite-only campaign" });

      // eligibility (L14/L16: min score + min followers)
      if (c.eligibilityMinScore && effectiveScore(me as any) < c.eligibilityMinScore) {
        return reply.code(403).send({ error: `Minimum Klout score ${c.eligibilityMinScore} required` });
      }
      if (c.eligibilityMinFollowers && (await latestFollowers(me.id)) < c.eligibilityMinFollowers) {
        return reply.code(403).send({ error: "Minimum follower count not met" });
      }

      const a = await prisma.application.upsert({
        where: { campaignId_creatorId: { campaignId: c.id, creatorId: me.id } },
        create: {
          campaignId: c.id, creatorId: me.id, initiatedBy: "CREATOR",
          agencyId: activeLink?.agencyId ?? null,
          pitch: request.body?.pitch ?? null,
          proposedRateUsdc: request.body?.proposedRateUsdc ? BigInt(request.body.proposedRateUsdc) : null,
          status: "SUBMITTED",
        },
        update: { pitch: request.body?.pitch ?? undefined, status: "SUBMITTED", agencyId: activeLink?.agencyId ?? null },
      });

      const brand = await prisma.brand.findFirst({ where: { campaigns: { some: { id: c.id } } } });
      if (brand) {
        notify(brand.walletAddress, "MARKET_APPLICATION", {
          dedupeKey: `mkt-app:${a.id}`,
          payload: {
            subject: `New application — ${c.title}`,
            badge: "APPLICATION",
            heading: `${me.displayName} applied`,
            body: `"${request.body?.pitch ?? ""}" — accept or decline in the Studio.`,
            ctaText: "View application →",
            ctaUrl: `${FRONTEND_URL}/marketplace/studio/${c.id}`,
          },
        }).catch(() => null);
      }
      return { ok: true, applicationId: a.id };
    }
  );

  // Creator responds to an INVITE — accept converges on the same open_deal path (§5.1)
  app.post<{ Params: { appId: string }; Body: { action: "accept" | "decline" } }>(
    "/applications/:appId/respond",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const a = await prisma.application.findUnique({
        where: { id: request.params.appId },
        include: { campaign: { include: { brand: true, deal: true, applications: { include: { creator: true } } } }, creator: true },
      });
      if (!a) return reply.code(404).send({ error: "Invite not found" });
      // Authorize against the APPLICATION's creator (caller may be the creator OR their active agency).
      const { allowed } = await canActOnCreator(req.wallet!, a.creator);
      if (!allowed) return reply.code(404).send({ error: "Invite not found" });
      // Idempotent: a double-accept (e.g. two quick clicks / two tabs) must NOT throw a
      // hard error. If it's already accepted and the deal is open, just report success.
      if (a.status !== "INVITED") {
        if (a.status === "ACCEPTED" && a.campaign.deal) return { ok: true, status: "ACCEPTED", alreadyOpen: true };
        return reply.code(409).send({ error: `This invite is already ${a.status.toLowerCase()} — nothing to do.` });
      }

      if (request.body?.action === "decline") {
        await prisma.application.update({ where: { id: a.id }, data: { status: "DECLINED", respondedAt: new Date() } });
        return { ok: true, status: "DECLINED" };
      }
      return openDealAndActivate(a.campaign, a, reply);
    }
  );

  // Quest participation (join)
  app.post<{ Params: { id: string }; Body: { creatorId?: string } }>("/campaigns/:id/participate", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const targetCreatorId = (request.body as any)?.creatorId as string | undefined;
    const me = targetCreatorId
      ? await prisma.creator.findUnique({ where: { id: targetCreatorId } })
      : await creatorByWallet(req.wallet!);
    if (!me) return reply.code(404).send({ error: "No creator profile" });
    const { allowed } = await canActOnCreator(req.wallet!, me);
    if (!allowed) return reply.code(403).send({ error: "Not authorized to act for this creator" });
    if (!me.canAcceptDeals) return reply.code(403).send({ error: "Complete onboarding first" });
    const c = await prisma.campaign.findUnique({ where: { id: request.params.id } });
    if (!c || c.mode !== "QUEST" || !["FUNDED", "ACTIVE"].includes(c.status)) {
      return reply.code(400).send({ error: "Quest not open" });
    }
    if (c.eligibilityMinScore && effectiveScore(me as any) < c.eligibilityMinScore) {
      return reply.code(403).send({ error: `Minimum Klout score ${c.eligibilityMinScore} required` });
    }
    if (c.eligibilityMinFollowers && (await latestFollowers(me.id)) < c.eligibilityMinFollowers) {
      return reply.code(403).send({ error: "Minimum follower count not met" });
    }
    await prisma.questParticipation.upsert({
      where: { campaignId_creatorId: { campaignId: c.id, creatorId: me.id } },
      create: { campaignId: c.id, creatorId: me.id, status: "JOINED" },
      update: {},
    });
    if (c.status === "FUNDED") await prisma.campaign.update({ where: { id: c.id }, data: { status: "ACTIVE" } });
    // CLICKS quest tasks: mint a per-participant tracked link (idempotent) so the
    // creator can place it right away; the count is read by trackSubmissions.
    const clickTasks = await prisma.campaignTask.findMany({ where: { campaignId: c.id, type: "LINK_CLICKS" } });
    for (const t of clickTasks) {
      const exists = await prisma.trackedLink.findFirst({ where: { campaignId: c.id, creatorId: me.id, taskId: t.id } });
      if (exists) continue;
      const tp = (t.params as any) ?? {};
      await prisma.trackedLink.create({
        data: { shortId: randomBytes(6).toString("base64url"), campaignId: c.id, creatorId: me.id, taskId: t.id, destinationUrl: String(tp.clickDestUrl), location: String(tp.clickLocation ?? "BIO") },
      }).catch((e) => logger.warn({ err: e?.message, taskId: t.id }, "[quest-join] click link mint failed"));
    }
    return { ok: true };
  });

  // Submit a deliverable for a DEAL milestone → verification pipeline
  app.post<{ Params: { milestoneId: string }; Body: { url: string } }>(
    "/milestones/:milestoneId/submit",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const me = await creatorByWallet(req.wallet!);
      if (!me) return reply.code(404).send({ error: "No creator profile" });
      const m = await prisma.dealMilestone.findUnique({ where: { id: request.params.milestoneId }, include: { deal: true } });
      if (!m || m.deal.creatorId !== me.id) return reply.code(404).send({ error: "Milestone not found" });
      // VERIFYING is deliberately resubmittable (§20.6 Bug-2 fix, symmetric to the
      // quest upsert): a hung verification must never trap the creator. Fresh
      // evidence also resets the fetch-attempt counter.
      if (!["PENDING", "REJECTED", "VERIFYING"].includes(m.status)) return reply.code(400).send({ error: `Milestone is ${m.status}` });
      const url = request.body?.url?.trim();
      // CLICKS milestones placed in the BIO have NO post URL — placement is checked
      // via the profile (fetchProfile). All other milestones require a post URL.
      let bioMode = false;
      if ((m.metric as any)?.key === "CLICKS") {
        const tl = await prisma.trackedLink.findFirst({ where: { campaignId: m.deal.campaignId, creatorId: me.id, milestoneIndex: m.index } });
        bioMode = tl?.location === "BIO";
      }
      if (!url && !bioMode) return reply.code(400).send({ error: "url required" });

      await prisma.dealMilestone.update({
        where: { id: m.id },
        data: { status: "VERIFYING", evidence: { kind: bioMode ? "bio" : "url", url: url ?? null, submittedAt: new Date().toISOString() } },
      });
      // async deterministic verification; a crash REJECTS with reason so the
      // creator can resubmit — nothing ever lands with the admin (directive 2)
      setImmediate(async () => {
        try {
          const { verifyDealMilestone } = await import("../services/verificationService");
          await verifyDealMilestone(m.id);
        } catch (err) {
          logger.error({ err, milestoneId: m.id }, "[Marketplace] milestone verification crashed");
          await prisma.dealMilestone
            .update({
              where: { id: m.id },
              data: {
                status: "REJECTED",
                verifyVerdict: {
                  pass: false,
                  retryable: true,
                  source: "system",
                  reason: "Technical error during verification — please resubmit.",
                  predicates: [],
                } as any,
              },
            })
            .catch(() => null);
        }
      });
      return { ok: true, status: "VERIFYING" };
    }
  );

  // Submit a QUEST task post → on-submit verification (§6.4)
  app.post<{ Params: { taskId: string }; Body: { url: string } }>(
    "/tasks/:taskId/submit",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const me = await creatorByWallet(req.wallet!);
      if (!me) return reply.code(404).send({ error: "No creator profile" });
      const task = await prisma.campaignTask.findUnique({ where: { id: request.params.taskId }, include: { campaign: true } });
      if (!task || task.campaign.mode !== "QUEST" || !["FUNDED", "ACTIVE"].includes(task.campaign.status)) {
        return reply.code(400).send({ error: "Quest not open" });
      }
      const joined = await prisma.questParticipation.findUnique({
        where: { campaignId_creatorId: { campaignId: task.campaignId, creatorId: me.id } },
      });
      if (!joined) return reply.code(400).send({ error: "Join the quest first" });
      // FOLLOW has no post; a CLICKS task placed in the BIO has no post URL either
      // (placement is verified via the profile). Other tasks require a post URL.
      const url = request.body?.url?.trim();
      const clickBio = task.type === "LINK_CLICKS" && String((task.params as any)?.clickLocation ?? "BIO") === "BIO";
      if (!url && task.type !== "FOLLOW" && !clickBio) return reply.code(400).send({ error: "url required" });

      const sub = await prisma.submission.upsert({
        where: { taskId_creatorId: { taskId: task.id, creatorId: me.id } },
        create: { campaignId: task.campaignId, creatorId: me.id, taskId: task.id, platform: task.platform, postUrl: url ?? null, status: "VERIFYING" },
        // Resetting metricsSnapshot clears the sticky _attempts counter so a resubmitted URL gets a
        // FRESH fetch-retry budget (else a once-exhausted submission hard-fails after one attempt).
        update: { postUrl: url ?? null, status: "VERIFYING", verdict: undefined, metricsSnapshot: {} },
      });
      setImmediate(async () => {
        try {
          const { verifyQuestSubmission } = await import("../services/verificationService");
          await verifyQuestSubmission(sub.id);
        } catch (err) {
          logger.error({ err, submissionId: sub.id }, "[Marketplace] quest verification crashed");
        }
      });
      return { ok: true, submissionId: sub.id, status: "VERIFYING" };
    }
  );

  // Telegram account linking (deep link to the bot, binds telegramChatId)
  app.get("/me/telegram-link", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const { getTelegramLinkForWallet } = await import("../services/telegramService");
    return getTelegramLinkForWallet(req.wallet!);
  });

  // Deterministic TELEGRAM_JOIN verification (no URL — bot getChatMember check)
  app.post<{ Params: { taskId: string } }>(
    "/tasks/:taskId/verify-telegram",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const me = await creatorByWallet(req.wallet!);
      if (!me) return reply.code(404).send({ error: "No creator profile" });
      const task = await prisma.campaignTask.findUnique({ where: { id: request.params.taskId }, include: { campaign: true } });
      if (!task || task.type !== "TELEGRAM_JOIN") return reply.code(400).send({ error: "Not a Telegram join task" });
      if (!["FUNDED", "ACTIVE"].includes(task.campaign.status)) return reply.code(400).send({ error: "Quest not open" });
      const joined = await prisma.questParticipation.findUnique({
        where: { campaignId_creatorId: { campaignId: task.campaignId, creatorId: me.id } },
      });
      if (!joined) return reply.code(400).send({ error: "Join the quest first" });

      const { getTelegramLinkForWallet, checkTelegramJoin } = await import("../services/telegramService");
      const contact = await prisma.notificationContact.findUnique({ where: { walletAddress: req.wallet! } });
      if (!contact?.telegramChatId) {
        const { link } = await getTelegramLinkForWallet(req.wallet!);
        return reply.code(409).send({ error: "Telegram not linked yet", telegramLink: link });
      }

      const groupRef = String((task.params as any)?.account ?? (task.params as any)?.inviteLink ?? "");
      if (!groupRef) return reply.code(400).send({ error: "Task has no group configured" });
      const result = await checkTelegramJoin(groupRef, contact.telegramChatId);

      const verdict = {
        pass: result.joined,
        retryable: false,
        source: "telegram getChatMember",
        reason: result.joined ? `Membership confirmed (${result.detail}).` : `Not a member of ${groupRef} (${result.detail}).`,
        predicates: [{ label: `Member of ${groupRef}`, pass: result.joined, detail: result.detail }],
      };
      await prisma.submission.upsert({
        where: { taskId_creatorId: { taskId: task.id, creatorId: me.id } },
        create: { campaignId: task.campaignId, creatorId: me.id, taskId: task.id, platform: "TELEGRAM", status: result.joined ? "PASSED" : "FAILED", verdict: verdict as any, lastCheckedAt: new Date() },
        update: { status: result.joined ? "PASSED" : "FAILED", verdict: verdict as any, lastCheckedAt: new Date() },
      });
      if (result.joined) {
        const { promoteIfQualified } = await import("../services/verificationService");
        await promoteIfQualified(task.campaignId, me.id);
      }
      return { ok: true, joined: result.joined, detail: result.detail };
    }
  );

  // Quest claim instructions (winner-signed)
  // ── POST /escrow/index-tx — a CLIENT-signed escrow tx (quest claim) reports its signature for
  //    immediate indexing. Without this the UI races the Helius webhook: the page reloads before
  //    the claim is marked in the DB, the button stays visible, and a re-click hits "Already
  //    claimed". indexEscrowTransaction is idempotent (unique sig) — safe if the webhook already ran.
  app.post<{ Body: { signature?: string } }>("/escrow/index-tx", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const sig = String(request.body?.signature ?? "").trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{64,120}$/.test(sig)) return reply.code(400).send({ error: "invalid signature" });
    const written = await indexEscrowTransaction(sig).catch(() => 0);
    return { ok: true, indexed: written };
  });

  app.post<{ Params: { id: string } }>("/campaigns/:id/claim-init", { preHandler: [requireWalletAuth] }, async (request, reply) => {
    const req = request as AuthenticatedRequest;
    const me = await creatorByWallet(req.wallet!);
    if (!me) return reply.code(404).send({ error: "No creator profile" });
    const c = await prisma.campaign.findUnique({ where: { id: request.params.id } });
    if (!c?.escrowCampaignPda) return reply.code(404).send({ error: "Campaign not found" });
    const win = await prisma.questWinner.findUnique({ where: { campaignId_creatorId: { campaignId: c.id, creatorId: me.id } } });
    if (!win) return reply.code(404).send({ error: "You are not a winner of this quest" });
    if (win.claimed) return reply.code(400).send({ error: "Already claimed" });
    return buildClaimQuestInstructions({
      campaignPda: c.escrowCampaignPda,
      claimantWallet: req.wallet!,
      amount: win.amountUsdc,
      proofHex: (win.merkleProof as string[]) ?? [],
    });
  });

  // Open a dispute (creator on a rejected/held milestone; brand via hold-window UI)
  app.post<{ Body: { dealId?: string; campaignId?: string; milestoneIndex?: number; reason: string } }>(
    "/disputes",
    { preHandler: [requireWalletAuth] },
    async (request, reply) => {
      const req = request as AuthenticatedRequest;
      const b = request.body ?? ({} as any);
      if (!b.reason?.trim()) return reply.code(400).send({ error: "reason required" });
      if (!b.dealId === !b.campaignId) return reply.code(400).send({ error: "exactly one of dealId/campaignId required" });

      // party check: opener must be the deal's creator, or the campaign's brand
      if (b.dealId) {
        const d = await prisma.deal.findUnique({ where: { id: b.dealId }, include: { creator: true, campaign: { include: { brand: true } } } });
        if (!d) return reply.code(404).send({ error: "Deal not found" });
        const isCreator = d.creator.walletAddress === req.wallet;
        const isBrand = d.campaign.brand.walletAddress === req.wallet;
        if (!isCreator && !isBrand) return reply.code(403).send({ error: "Not a party of this deal" });
        if (typeof b.milestoneIndex === "number") {
          await prisma.dealMilestone.updateMany({ where: { dealId: d.id, index: b.milestoneIndex }, data: { status: "DISPUTED" } });
        }
      } else {
        const c = await prisma.campaign.findUnique({ where: { id: b.campaignId }, include: { brand: true } });
        if (!c) return reply.code(404).send({ error: "Campaign not found" });
      }

      const dispute = await prisma.dispute.create({
        data: {
          dealId: b.dealId ?? null,
          campaignId: b.campaignId ?? null,
          milestoneIndex: typeof b.milestoneIndex === "number" ? b.milestoneIndex : null,
          openedBy: req.wallet!,
          reason: b.reason.trim(),
          status: "OPEN",
          slaAt: new Date(Date.now() + SLA_DAYS * 86400_000),
        },
      });
      return { ok: true, disputeId: dispute.id, slaAt: dispute.slaAt };
    }
  );

  // ════ ADMIN (existing admin panel — disputes queue, L15) ═════════════════

  app.get("/admin/disputes", { preHandler: [requireAdmin] }, async () => {
    const disputes = await prisma.dispute.findMany({
      where: { status: { in: ["OPEN", "ADMIN_REVIEW"] } },
      include: {
        deal: { include: { creator: { select: { handle: true, displayName: true } }, campaign: { include: { brand: true } }, milestones: true } },
        campaign: { include: { brand: true } },
      },
      orderBy: { slaAt: "asc" },
    });
    return disputes.map((d) => {
      const camp = d.deal?.campaign ?? d.campaign;
      const milestone = d.deal && d.milestoneIndex != null ? d.deal.milestones.find((m) => m.index === d.milestoneIndex) : null;
      return {
        id: d.id, status: d.status, reason: d.reason, openedBy: d.openedBy, openedAt: d.createdAt, slaAt: d.slaAt,
        campaignId: camp?.id, campaignTitle: camp?.title, brand: camp?.brand?.name,
        creator: d.deal?.creator ?? null, milestoneIndex: d.milestoneIndex,
        amountUsdc: milestone ? s(milestone.amountUsdc) : null,
        // deterministic auto-check result of the disputed milestone (context for the admin)
        verdict: milestone?.verifyVerdict ?? null,
      };
    });
  });

  // Resolve: splitBps = creator share (10000 = full release, 0 = full refund)
  app.post<{ Params: { id: string }; Body: { splitBps: number } }>(
    "/admin/disputes/:id/resolve",
    { preHandler: [requireAdmin] },
    async (request, reply) => {
      const d = await prisma.dispute.findUnique({
        where: { id: request.params.id },
        include: { deal: { include: { creator: true, agency: { select: { walletAddress: true } }, campaign: { include: { brand: true } }, milestones: true } } },
      });
      if (!d) return reply.code(404).send({ error: "Dispute not found" });
      if (d.status === "RESOLVED") return reply.code(400).send({ error: "Already resolved" });
      const splitBps = Number(request.body?.splitBps);
      if (!(splitBps >= 0 && splitBps <= 10000)) return reply.code(400).send({ error: "splitBps 0..10000" });

      let resolveTx: string | null = null;
      if (d.deal && d.milestoneIndex != null) {
        const campaign = d.deal.campaign;
        if (!campaign.escrowCampaignPda) return reply.code(400).send({ error: "Campaign has no escrow PDA" });

        // Reconcile the agency sidecar BEFORE resolving on-chain (mirrors processAutoReleases): a
        // dispute can be the FIRST settlement of a milestone, and resolving on the legacy path when
        // the deal owes an agency would short the agency AND (via released_count) permanently brick
        // set_deal_agency for the rest of the deal. Transient pin failure ⇒ abort the resolve.
        if (d.deal.agencyId && d.deal.agencyCommissionBps != null && d.deal.agency && !d.deal.agencyPinFailed) {
          try {
            const r = await setDealAgencyOnChain({
              campaignPda: campaign.escrowCampaignPda,
              creatorWallet: d.deal.creator.walletAddress,
              agencyWallet: d.deal.agency.walletAddress,
              commissionBps: d.deal.agencyCommissionBps,
            });
            if (r.sig) await indexEscrowTransaction(r.sig).catch(() => 0);
          } catch (e: any) {
            if (isPayoutsAlreadyStartedError(e)) {
              // Deal already ran a payout on the legacy path — flag it and resolve legacy (consistent).
              await prisma.deal.update({ where: { id: d.deal.id }, data: { agencyPinFailed: true } }).catch(() => null);
              logger.error({ dealId: d.deal.id }, "[Dispute] sidecar permanently unpinnable (PayoutsAlreadyStarted) — flagged, resolving on legacy path");
            } else {
              logger.error({ err: e?.message, dealId: d.deal.id }, "[Dispute] set_deal_agency reconcile failed — refusing to resolve on the legacy path");
              return reply.code(503).send({ error: "Agency commission could not be pinned on-chain right now — the dispute was NOT resolved. Please retry shortly." });
            }
          }
        }

        const res = await resolveDisputeOnChain({
          campaignPda: campaign.escrowCampaignPda,
          creatorWallet: d.deal.creator.walletAddress,
          brandWallet: campaign.brand.walletAddress,
          milestoneIndex: d.milestoneIndex,
          splitBps,
        });
        resolveTx = res.sig;
        if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);
        const m = d.deal.milestones.find((x) => x.index === d.milestoneIndex);
        if (m) {
          // Record the GROSS creator share for a PARTIAL dispute (on-chain to_creator =
          // amount*splitBps/10000) so the agency dashboard's cut is derived from what was
          // actually paid, never the full milestone amount. Full release (10000) ⇒ null.
          const creatorShare = splitBps > 0 && splitBps < 10000 ? (m.amountUsdc * BigInt(splitBps)) / 10000n : null;
          await prisma.dealMilestone.update({
            where: { id: m.id },
            data: {
              status: splitBps === 10000 ? "APPROVED" : splitBps === 0 ? "REFUNDED" : "APPROVED",
              releaseTx: resolveTx, approvedAt: new Date(),
              ...(creatorShare != null ? { disputeCreatorShareUsdc: creatorShare } : {}),
            },
          });
        }
        // reputation (§11A.3): a dispute resolved mostly against the creator counts
        if (splitBps < 5000) {
          await prisma.creator.update({ where: { id: d.deal.creatorId }, data: { dealsDisputedAgainst: { increment: 1 } } });
        }
      }
      await prisma.dispute.update({
        where: { id: d.id },
        data: { status: "RESOLVED", adminVerdictBps: splitBps, resolveTx, resolvedAt: new Date() },
      });
      return { ok: true, resolveTx };
    }
  );

  // ── shared accept→open_deal path (brand-accept AND creator-invite-accept) ──
  async function openDealAndActivate(campaign: any, application: any, reply: any) {
    if (campaign.mode !== "DEAL") return reply.code(400).send({ error: "Not a deal campaign" });
    if (campaign.status !== "FUNDED") return reply.code(400).send({ error: "Campaign not in FUNDED state" });
    if (campaign.deal) return reply.code(400).send({ error: "Deal already opened (1:1)" });
    if (!campaign.escrowCampaignPda) return reply.code(400).send({ error: "Campaign not funded on-chain" });

    const creator = application.creator ?? (await prisma.creator.findUnique({ where: { id: application.creatorId } }));
    const def = (campaign.milestonesDef as { title: string; amountUsdc: string; deadline?: string; metric?: string; threshold?: string }[]) ?? [];
    if (def.length === 0) return reply.code(400).send({ error: "Campaign has no milestone definition" });
    const amounts = def.map((m) => BigInt(m.amountUsdc));
    // metric ≠ POSTED → a tracked threshold milestone (DealMilestone.metric);
    // POSTED / undefined → delivery-only (metric null), holds right after predicates.
    const metricLabel: Record<string, string> = { LIKES: "Likes", VIEWS: "Views", COMMENTS: "Comments", SHARES: "Shares", CLICKS: "Clicks" };
    const milestoneMetric = (m: { metric?: string; threshold?: string }) =>
      m.metric && m.metric !== "POSTED" && Number(m.threshold ?? 0) > 0
        ? { key: m.metric, target: Number(m.threshold), label: metricLabel[m.metric] ?? m.metric, current: 0, pct: 0 }
        : null;

    const res = await openDealOnChain({
      campaignPda: campaign.escrowCampaignPda,
      creatorWallet: creator.walletAddress,
      milestoneAmounts: amounts,
    });
    if (res.sig) await indexEscrowTransaction(res.sig).catch(() => 0);

    const total = amounts.reduce((a, b) => a + b, 0n);

    // Agency snapshot (L2/L3): prefer the application's attributed agency; otherwise
    // resolve the creator's CURRENT active link (brand-invite-accept path). Snapshot
    // the commission so the deal keeps its terms even if the link later ends.
    // ATOMIC (review fix): resolve agencyId AND commission together from the creator's
    // CURRENTLY-active link only. We do NOT seed from application.agencyId — a link revoked
    // between apply and accept would otherwise leave agencyId set with a null commission
    // (DB says "agency deal" while on-chain pays 100% to the creator). No active link ⇒ solo.
    let snapAgencyId: string | null = null;
    let snapAgencyBps: number | null = null;
    const activeLink = await prisma.agencyCreator.findFirst({
      where: { creatorId: creator.id, status: "ACTIVE" },
      select: { agencyId: true, commissionBps: true },
    });
    if (activeLink) {
      snapAgencyId = activeLink.agencyId;
      snapAgencyBps = activeLink.commissionBps;
    }

    const deal = await prisma.deal.upsert({
      where: { campaignId: campaign.id },
      create: {
        campaignId: campaign.id, creatorId: creator.id, totalUsdc: total,
        openTx: res.sig, deadline: campaign.endAt,
        agencyId: snapAgencyId,
        agencyCommissionBps: snapAgencyBps,
        milestones: {
          create: def.map((m, i) => ({
            index: i, title: m.title, amountUsdc: BigInt(m.amountUsdc),
            deadline: m.deadline ? new Date(m.deadline) : campaign.endAt,
            metric: milestoneMetric(m) as any,
          })),
        },
      },
      update: {},
    });

    // CLICKS milestones: mint a unique tracked link per milestone (the creator places
    // it in their post/bio; the redirector counts clicks → TrackedLink.clicks).
    for (let i = 0; i < def.length; i++) {
      const dm = def[i] as any;
      if (!isClickMetric(dm.metric || "")) continue;
      await prisma.trackedLink.create({
        data: {
          shortId: randomBytes(6).toString("base64url"),
          campaignId: campaign.id, creatorId: creator.id, milestoneIndex: i,
          destinationUrl: String(dm.clickDestUrl), location: String(dm.clickLocation),
        },
      }).catch((e) => logger.warn({ err: e?.message, campaignId: campaign.id, i }, "[deal-open] tracked link mint failed"));
    }

    await prisma.application.update({ where: { id: application.id }, data: { status: "ACCEPTED", respondedAt: new Date() } });
    // lifecycle guard (§9): all other applications/invites auto-expire + notify
    const others = await prisma.application.findMany({
      where: { campaignId: campaign.id, id: { not: application.id }, status: { in: ["SUBMITTED", "INVITED"] } },
      include: { creator: true },
    });
    await prisma.application.updateMany({
      where: { id: { in: others.map((o) => o.id) } },
      data: { status: "EXPIRED", respondedAt: new Date() },
    });
    await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "ACTIVE" } });

    const brandName = campaign.brand?.name ?? "Brand";
    notify(creator.walletAddress, "MARKET_DEAL_OPENED", {
      dedupeKey: `mkt-deal:${deal.id}`,
      payload: {
        subject: `Deal opened — ${campaign.title}`,
        badge: "DEAL ACTIVE",
        heading: `You're now working with ${brandName}`,
        body: `${(Number(total) / 1e6).toLocaleString()} USDC are locked in escrow and release per verified milestone.`,
        ctaText: "Go to the deal →",
        ctaUrl: `${FRONTEND_URL}/marketplace/my-deals`,
      },
    }).catch(() => null);
    if (snapAgencyId) {
      const ag = await prisma.agency.findUnique({ where: { id: snapAgencyId }, select: { walletAddress: true, name: true } });
      if (ag) {
        // Pin the agency on-chain so release_milestone auto-splits the cut (D-6b). Idempotent.
        if (snapAgencyBps != null) {
          await setDealAgencyOnChain({
            campaignPda: campaign.escrowCampaignPda,
            creatorWallet: creator.walletAddress,
            agencyWallet: ag.walletAddress,
            commissionBps: snapAgencyBps,
          }).then((r) => { if (r.sig) return indexEscrowTransaction(r.sig).catch(() => 0); })
            .catch((e) => logger.error({ err: e?.message, dealId: deal.id }, "[deal-open] set_deal_agency failed"));
        }
        notify(ag.walletAddress, "AGENCY_DEAL_OPENED", {
          dedupeKey: `agency-deal:${deal.id}`,
          payload: {
            subject: `Deal opened for ${creator.displayName}`,
            badge: "AGENCY DEAL",
            heading: `${creator.displayName} — deal opened`,
            body: `A ${(Number(total) / 1e6).toLocaleString()} USDC deal opened. Your commission accrues per released milestone at ${((snapAgencyBps ?? 0) / 100).toFixed(2)}%.`,
            ctaText: "Open agency dashboard →",
            ctaUrl: `${FRONTEND_URL}/marketplace/agency`,
          },
        }).catch(() => null);
      }
    }
    for (const o of others) {
      notify(o.creator.walletAddress, "MARKET_APPLICATION", {
        dedupeKey: `mkt-expired:${o.id}`,
        payload: {
          subject: `Campaign filled — ${campaign.title}`,
          badge: "FILLED",
          heading: "This campaign was filled",
          body: `${brandName} picked another creator. Your application has expired — more campaigns are waiting in the Marketplace.`,
          ctaText: "Browse campaigns →",
          ctaUrl: `${FRONTEND_URL}/marketplace`,
        },
      }).catch(() => null);
    }
    return { ok: true, dealId: deal.id, openTx: res.sig, alreadyDone: res.alreadyDone };
  }
}
