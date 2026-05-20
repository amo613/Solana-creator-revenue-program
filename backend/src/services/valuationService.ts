import prisma from "../config/database";

export interface ValuationInput {
  monthlyRevenueUsd: number;
  activeBrandDeals: number;
  totalSubscribers: number;
  avgMonthlyViews: number;
  engagementRate: number; // 0.0 - 1.0
  monthlySubscriberGrowthPct: number;
  platformCount: number; // 1-5
  viralMomentScore: number; // 0-100
}

export interface ValuationResult {
  totalValuationUsd: number;
  pricePerShareUsd: number;
  ipoPricePerShareLamports: number;
  confidenceScore: number; // 0-100
  breakdown: {
    annualRevenueUsd: number;
    revenueValuation: number;
    audienceValuation: number;
    brandValuation: number;
    appliedMultiple: number;
  };
}

// Erzeugt das Valuation-Ergebnis basierend auf den echten Metriken aus der DB
export async function getCreatorValuation(creatorId: string, solPriceUsd: number): Promise<ValuationResult> {
  const creator = await prisma.creator.findUnique({
    where: { id: creatorId },
    include: {
      metrics: {
        orderBy: { snapshotAt: "desc" },
        take: 10, // Letzte 10 Snapshots um alle Plattformen zu erfassen
      },
    }
  });

  if (!creator) throw new Error("Creator not found");

  // Neueste Metriken pro Platform
  const youtubeMetrics = creator.metrics.find(m => m.platform === "YOUTUBE");
  const twitterMetrics = creator.metrics.find(m => m.platform === "TWITTER");

  const offeredPct = creator.offeredPct || 10;

  // declaredMonthlyRevenueCents hat Vorrang.
  // Fallback: YouTube estimatedRevenueUsd ist ein 90-Tage-Aggregat → /3 = Monatsschnitt
  const monthlyRevenueUsd = creator.declaredMonthlyRevenueCents != null
    ? Number(creator.declaredMonthlyRevenueCents) / 100
    : (youtubeMetrics?.estimatedRevenueUsd ?? 0) / 3;


  // Dynamischer platformCount
  let platformCount = 0;
  if (youtubeMetrics) platformCount++;
  if (twitterMetrics) platformCount++;

  // Subscriber-Aggregation: X-Follower mit 0.6× gewichtet (Brand-Deal-Wert niedriger als YouTube)
  const youtubeSubscribers = youtubeMetrics ? Number(youtubeMetrics.subscribers) : 0;
  const twitterFollowersWeighted = twitterMetrics ? Number(twitterMetrics.subscribers) * 0.6 : 0;
  const totalSubscribers = youtubeSubscribers + twitterFollowersWeighted;

  // Engagement: Ø aus allen verfügbaren Plattformen
  const engagementRates: number[] = [];
  if (youtubeMetrics) engagementRates.push(youtubeMetrics.engagementRate);
  if (twitterMetrics) engagementRates.push(twitterMetrics.engagementRate);
  const combinedEngagementRate = engagementRates.length > 0
    ? engagementRates.reduce((a, b) => a + b, 0) / engagementRates.length
    : 0;

  // Primäre Metriken für Berechnung (YouTube hat Vorrang für Views/Revenue)
  const primaryMetrics = youtubeMetrics ?? twitterMetrics;

  let input: ValuationInput;

  if (primaryMetrics) {
    input = {
      monthlyRevenueUsd,
      activeBrandDeals: 0,
      totalSubscribers,
      avgMonthlyViews: Number(primaryMetrics.avgViews),
      engagementRate: combinedEngagementRate,
      monthlySubscriberGrowthPct: primaryMetrics.subscriberGrowthPctLastMonth || 0,
      platformCount,
      viralMomentScore: 50,
    };
  } else {
    input = {
      monthlyRevenueUsd,
      activeBrandDeals: 0,
      totalSubscribers: 0,
      avgMonthlyViews: 0,
      engagementRate: 0,
      monthlySubscriberGrowthPct: 0,
      platformCount: 0,
      viralMomentScore: 0,
    };
  }

  return calculateValuation(input, offeredPct, solPriceUsd);
}

export function calculateValuation(
  input: ValuationInput,
  offeredPct: number,
  solPriceUsd: number
): ValuationResult {
  const annualRevenue = input.monthlyRevenueUsd * 12;

  // ── Revenue Multiple ─────────────────────────────────────────────
  // Base 5x, scales with growth + engagement, capped at 12x
  const growthBonus = Math.min(input.monthlySubscriberGrowthPct / 10, 3.0);
  const engagementBonus = Math.min(input.engagementRate * 10, 2.0);
  // Size bonus: larger proven revenue streams deserve higher multiples
  const revenueScaleBonus = annualRevenue > 10_000_000 ? 2.0
    : annualRevenue > 1_000_000 ? 1.0
    : 0;
  const multiple = Math.min(5 + growthBonus + engagementBonus + revenueScaleBonus, 12);
  const revenueValuation = annualRevenue * multiple;

  // ── Audience Value ───────────────────────────────────────────────
  // Logarithmic scaling: $3 base × log multiplier for mega-creators
  // 100K subs → $3, 1M → $6, 10M → $9, 100M → $12, 500M → $14
  const subs = input.totalSubscribers;
  const logMultiplier = subs > 100_000
    ? 1 + Math.log10(subs / 100_000)
    : 1;
  const valuePerEngagedSub = 3.0 * logMultiplier;
  const audienceValuation = subs * input.engagementRate * valuePerEngagedSub;

  // ── Brand Pipeline ───────────────────────────────────────────────
  // Estimated annual brand deal value from active deals
  const avgBrandDealAnnual = input.monthlyRevenueUsd * 0.4 * 12;
  const brandValuation = input.activeBrandDeals * avgBrandDealAnnual;

  // ── Weighted raw valuation ───────────────────────────────────────
  const rawValuation =
    revenueValuation * 0.45 +
    audienceValuation * 0.30 +
    brandValuation * 0.25;

  // ── Multipliers ──────────────────────────────────────────────────
  const diversityMultiplier = 1 + (input.platformCount - 1) * 0.05;
  const viralMultiplier = 1 + (input.viralMomentScore / 100) * 0.3;

  // Size premium: mega-creators have platform-level influence
  const sizePremium = subs > 100_000_000 ? 1.25
    : subs > 50_000_000 ? 1.15
    : subs > 10_000_000 ? 1.08
    : 1.0;

  const totalValuationUsd = rawValuation * diversityMultiplier * viralMultiplier * sizePremium;

  // ── Price per share (1B total supply) ────────────────────────────
  const offeredShares = 1_000_000_000 * (offeredPct / 100);
  const marketCapOfOffered = totalValuationUsd * (offeredPct / 100);
  const pricePerShareUsd =
    offeredShares > 0 ? marketCapOfOffered / offeredShares : 0;

  const pricePerShareSol =
    solPriceUsd > 0 ? pricePerShareUsd / solPriceUsd : 0;
  const ipoPricePerShareLamports = Math.floor(pricePerShareSol * 1e9);

  // ── Confidence score (0-100) ─────────────────────────────────────
  const confidenceScore = Math.min(
    40 +
      (input.monthlyRevenueUsd > 0 ? 20 : 0) +
      (input.activeBrandDeals > 0 ? 15 : 0) +
      Math.min(input.totalSubscribers / 100_000, 25),
    100
  );

  return {
    totalValuationUsd,
    pricePerShareUsd,
    ipoPricePerShareLamports,
    confidenceScore,
    breakdown: {
      annualRevenueUsd: annualRevenue,
      revenueValuation,
      audienceValuation,
      brandValuation,
      appliedMultiple: multiple * diversityMultiplier * viralMultiplier * sizePremium,
    },
  };
}

// ── LP weight-curve threshold ──────────────────────────────────────────────
// The per-pool inflection point of the LP weight curve. Default is 10% of the
// pool's fully-diluted valuation (FDV), clamped to a sane [10 SOL, 1M SOL] range.
// Mirrors the on-chain clamp in set_lp_threshold (LP_THRESHOLD_MIN/MAX_LAM).
export const LP_THRESHOLD_MIN_LAMPORTS = 10_000_000_000n;          // 10 SOL
export const LP_THRESHOLD_MAX_LAMPORTS = 1_000_000_000_000_000n;   // 1M SOL
export const LP_THRESHOLD_FDV_PCT = 10n;                           // 10% of FDV

/**
 * Compute the LP threshold (lamports) from a pool's fully-diluted valuation.
 * FDV in lamports = pricePerShareLamports × TOTAL_SUPPLY (1,000,000,000 shares).
 * Returns a value clamped to [10 SOL, 1M SOL]. Safe for price=0 (returns the floor).
 */
export function computeLpThresholdLamports(fdvLamports: bigint): bigint {
  const raw = (fdvLamports * LP_THRESHOLD_FDV_PCT) / 100n; // 10% of FDV
  if (raw < LP_THRESHOLD_MIN_LAMPORTS) return LP_THRESHOLD_MIN_LAMPORTS;
  if (raw > LP_THRESHOLD_MAX_LAMPORTS) return LP_THRESHOLD_MAX_LAMPORTS;
  return raw;
}

/** Convenience: derive the FDV-based threshold straight from the IPO price per share. */
export function lpThresholdFromPricePerShare(pricePerShareLamports: bigint): bigint {
  const TOTAL_SUPPLY = 1_000_000_000n;
  return computeLpThresholdLamports(pricePerShareLamports * TOTAL_SUPPLY);
}
