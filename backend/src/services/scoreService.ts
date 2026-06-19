// ─────────────────────────────────────────────────────────────────────────────
// Klout Score — a universal, measurable 0–1000 creator score.
//
// Seven pillars (each 0–100) are combined by weight into a single headline number,
// then mapped to a named tier. Unlike the landing-page USD valuation (which is
// intentionally inflated for psychological effect — see valuation.ts
// `landingMultiplier`), the Klout Score uses REAL numbers only. It is meant to be
// honest enough to gate on (e.g. "need 400+ to enter an event").
//
// All pillars are computable from the public data we already fetch for every
// platform (YouTube / X / TikTok). Optional signals (verified, account age,
// listed_count) are used when available and gracefully skipped when not.
// ─────────────────────────────────────────────────────────────────────────────

export type ScorePlatform = "youtube" | "x" | "tiktok" | "instagram";

export interface ScoreInput {
  platform: ScorePlatform;
  subscribers: number;
  avgViews: number;
  engagementRate: number; // 0..1
  videosPerMonth: number;
  estMonthlyRevenueUsd: number; // RAW, un-inflated
  verified?: boolean;
  accountAgeDays?: number;
  listedCount?: number; // X only
  platformCount?: number; // default 1 (single public lookup)
  // ── Potential / trajectory signals (single-fetch proxies) ──
  recentViewsByRecency?: number[]; // recent posts' views, ordered newest → oldest
  lifetimeAvgViews?: number; // YouTube: lifetime views / video count
}

export interface Pillar {
  key: string;
  label: string;
  value: number; // 0..100
  weight: number; // 0..1
  blurb: string;
}

export interface ScoreTier {
  name: string;
  color: string;
  min: number;
  next?: { name: string; min: number };
}

export interface ScoreResult {
  total: number; // 0..1000
  tier: ScoreTier;
  confidence: "estimate" | "verified";
  pillars: Pillar[];
}

// ── Tunable configuration ────────────────────────────────────────────────────

const PILLAR_WEIGHTS = {
  reach: 0.13,
  resonance: 0.18,
  momentum: 0.12,
  consistency: 0.1,
  earning: 0.18,
  influence: 0.12,
  potential: 0.17,
} as const;

// "Excellent" engagement rate per platform (engagement at/above this scores ~90+).
const EXCELLENT_ER: Record<ScorePlatform, number> = {
  youtube: 0.08,
  tiktok: 0.12,
  x: 0.04,
  instagram: 0.05, // provisional — tune with the algo rework (KNOWN-ISSUES.md)
};

// Divisor for the avgViews/followers reach-efficiency signal (momentum + influence).
// TikTok views routinely exceed follower count (FYP), so its divisor is highest.
const REACH_EFF_DIV: Record<ScorePlatform, number> = {
  youtube: 0.35,
  tiktok: 1.5,
  x: 0.3,
  instagram: 0.04, // IG reach = reel-views ∪ likes vs followers (like-rate scale, no FYP) — provisional
};

const TIERS: { name: string; color: string; min: number }[] = [
  { name: "Emerging", color: "#7d8590", min: 0 },
  { name: "Rising", color: "#58a6ff", min: 200 },
  { name: "Established", color: "#3fb950", min: 400 },
  { name: "Elite", color: "#d2ff3a", min: 600 },
  { name: "Powerhouse", color: "#ff9f1c", min: 750 },
  { name: "Supreme", color: "#bd34fe", min: 900 },
];

// ── Math helpers ───────────────────────────────────────────────────────────────

function clamp(n: number, lo = 0, hi = 100): number {
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/** Maps `value` from [vMin, vMax] (log10 space) onto [0, 100]. */
function logScore(value: number, vMin: number, vMax: number): number {
  if (!Number.isFinite(value) || value <= vMin) return 0;
  const r =
    (Math.log10(value) - Math.log10(vMin)) /
    (Math.log10(vMax) - Math.log10(vMin));
  return clamp(r * 100);
}

function reachEfficiency(input: ScoreInput): number {
  if (input.subscribers <= 0) return 0;
  return input.avgViews / input.subscribers;
}

// ── Pillar computations ─────────────────────────────────────────────────────────

function reachPillar(input: ScoreInput): number {
  return logScore(input.subscribers, 100, 50_000_000);
}

function resonancePillar(input: ScoreInput): number {
  const bench = EXCELLENT_ER[input.platform];
  if (!bench || input.engagementRate <= 0) return 0;
  // sqrt → strong reward with diminishing returns past "excellent"
  return clamp(Math.sqrt(input.engagementRate / bench) * 90);
}

function momentumPillar(input: ScoreInput): number {
  const div = REACH_EFF_DIV[input.platform];
  const eff = reachEfficiency(input);
  // High current reach relative to the existing base = the content is being
  // pushed/discovered now → a velocity proxy when we lack true growth data.
  return clamp((eff / div) * 100);
}

function consistencyPillar(input: ScoreInput): number {
  const ppm = input.videosPerMonth || 0;
  if (ppm <= 0) return 0;
  if (ppm < 12) return clamp((ppm / 12) * 100);
  if (ppm <= 45) return 100;
  return clamp(Math.max(80, 100 - (ppm - 45) * 0.5)); // gentle spam penalty
}

function earningPillar(input: ScoreInput): number {
  return logScore(input.estMonthlyRevenueUsd, 100, 500_000);
}

function influencePillar(input: ScoreInput): number {
  const parts: { w: number; v: number }[] = [];

  if (typeof input.verified === "boolean") {
    parts.push({ w: 0.3, v: input.verified ? 100 : 0 });
  }
  if (typeof input.listedCount === "number") {
    parts.push({ w: 0.25, v: logScore(input.listedCount, 10, 50_000) });
  }
  // Real, un-bought reach is itself a credibility signal.
  parts.push({
    w: 0.25,
    v: clamp((reachEfficiency(input) / REACH_EFF_DIV[input.platform]) * 100),
  });
  if (typeof input.accountAgeDays === "number") {
    parts.push({ w: 0.2, v: clamp((input.accountAgeDays / (8 * 365)) * 100) });
  }
  if ((input.platformCount ?? 1) > 1) {
    parts.push({ w: 0.2, v: clamp(60 + ((input.platformCount ?? 1) - 1) * 40) });
  }

  const totW = parts.reduce((a, b) => a + b.w, 0) || 1;
  return clamp(parts.reduce((a, b) => a + b.v * b.w, 0) / totW);
}

/** Maps a ratio onto 0..100: 1.0 (steady) = 50, 3× = 100, 1/3× = 0. */
function ratioToScore(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio <= 0) return 0;
  return clamp(50 + (50 * Math.log2(ratio)) / Math.log2(3));
}

/**
 * Forward-looking trajectory (the "discover tomorrow's creators" axis), built
 * from single-fetch proxies — no OAuth/history required:
 *  - in-sample trend: newest-half vs oldest-half of recent posts' views
 *  - acceleration: recent avg views vs lifetime avg (YouTube)
 *  - age-adjusted growth: followers per year of account age
 *  - viral ceiling: max vs median views (breakout capability)
 * Adaptive — uses whatever signals are present. Honest caveat: this is a
 * snapshot proxy, not a true long-term growth curve.
 */
function potentialPillar(input: ScoreInput): number {
  const parts: { w: number; v: number }[] = [];
  const views = input.recentViewsByRecency?.filter((v) => Number.isFinite(v)) ?? [];

  // (1) In-sample trend
  if (views.length >= 4) {
    const half = Math.floor(views.length / 2);
    const newest = views.slice(0, half);
    const oldest = views.slice(views.length - half);
    const avgNew = newest.reduce((a, b) => a + b, 0) / newest.length;
    const avgOld = oldest.reduce((a, b) => a + b, 0) / oldest.length;
    if (avgOld > 0) parts.push({ w: 0.4, v: ratioToScore(avgNew / avgOld) });
  }

  // (2) Acceleration vs lifetime (YouTube)
  if (input.lifetimeAvgViews && input.lifetimeAvgViews > 0 && input.avgViews > 0) {
    parts.push({ w: 0.3, v: ratioToScore(input.avgViews / input.lifetimeAvgViews) });
  }

  // (3) Age-adjusted growth rate
  if (input.accountAgeDays && input.accountAgeDays > 30 && input.subscribers > 0) {
    const perYear = input.subscribers / (input.accountAgeDays / 365);
    parts.push({ w: 0.3, v: logScore(perYear, 1_000, 2_000_000) });
  }

  // (4) Viral ceiling (breakout capability)
  if (views.length >= 4) {
    const sorted = [...views].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] || 0;
    const max = sorted[sorted.length - 1] || 0;
    if (median > 0) parts.push({ w: 0.25, v: clamp(((max / median - 1) / 4) * 100) });
  }

  // Fallback when no trajectory signal exists: a conservative reach-efficiency read.
  if (parts.length === 0) {
    return clamp((reachEfficiency(input) / REACH_EFF_DIV[input.platform]) * 60);
  }
  const totW = parts.reduce((a, b) => a + b.w, 0);
  return clamp(parts.reduce((a, b) => a + b.v * b.w, 0) / totW);
}

// ── Human-readable blurbs ────────────────────────────────────────────────────

function band(v: number, hi: string, mid: string, low: string, floor: string): string {
  if (v >= 75) return hi;
  if (v >= 50) return mid;
  if (v >= 25) return low;
  return floor;
}

const BLURBS: Record<string, (v: number) => string> = {
  reach: (v) =>
    band(v, "Massive audience footprint.", "Solid, sizeable reach.", "A growing audience.", "Early-stage reach."),
  resonance: (v) =>
    band(v, "Elite engagement for your size.", "A loyal, reactive audience.", "Healthy engagement.", "Engagement has room to grow."),
  momentum: (v) =>
    band(v, "Content is reaching far beyond the base — strong velocity.", "Good current reach vs. base.", "Steady reach.", "Reach is concentrated in the core base."),
  consistency: (v) =>
    band(v, "Highly consistent publishing cadence.", "Reliable, regular output.", "Somewhat irregular cadence.", "Infrequent or unpredictable output."),
  earning: (v) =>
    band(v, "Serious, monetizable cashflow.", "Real revenue engine.", "Emerging monetization.", "Monetization is early."),
  influence: (v) =>
    band(v, "Trusted, established authority.", "Credible and recognized.", "Building credibility.", "Authority signals are thin."),
  potential: (v) =>
    band(v, "On a breakout trajectory — one to watch.", "Trending upward.", "Steady trajectory.", "Momentum is flat or cooling."),
};

// ── Public API ─────────────────────────────────────────────────────────────────

function tierFor(total: number): ScoreTier {
  let current = TIERS[0];
  for (const t of TIERS) if (total >= t.min) current = t;
  const idx = TIERS.findIndex((t) => t.name === current.name);
  const next = TIERS[idx + 1];
  return {
    name: current.name,
    color: current.color,
    min: current.min,
    next: next ? { name: next.name, min: next.min } : undefined,
  };
}

export function computeKloutScore(
  input: ScoreInput,
  confidence: "estimate" | "verified" = "estimate"
): ScoreResult {
  const values = {
    reach: reachPillar(input),
    resonance: resonancePillar(input),
    momentum: momentumPillar(input),
    consistency: consistencyPillar(input),
    earning: earningPillar(input),
    influence: influencePillar(input),
    potential: potentialPillar(input),
  };

  const labels: Record<string, string> = {
    reach: "Reach",
    resonance: "Resonance",
    momentum: "Momentum",
    consistency: "Consistency",
    earning: "Earning Power",
    influence: "Influence",
    potential: "Potential",
  };

  const pillars: Pillar[] = (Object.keys(values) as (keyof typeof values)[]).map((k) => ({
    key: k,
    label: labels[k],
    value: Math.round(values[k]),
    weight: PILLAR_WEIGHTS[k],
    blurb: BLURBS[k](values[k]),
  }));

  const weightedAvg = (Object.keys(values) as (keyof typeof values)[]).reduce(
    (sum, k) => sum + values[k] * PILLAR_WEIGHTS[k],
    0
  );
  const total = Math.round(weightedAvg * 10); // 0..1000

  return { total, tier: tierFor(total), confidence, pillars };
}

export { TIERS };
