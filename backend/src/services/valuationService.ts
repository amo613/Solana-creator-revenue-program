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
        take: 1, // Wir nehmen den aktuellsten Snapshot
      },
    }
  });

  if (!creator) throw new Error("Creator not found");

  const latestMetrics = creator.metrics[0];
  const offeredPct = creator.offeredPct || 10; // Fallback auf 10% falls nicht angegeben

  let input: ValuationInput;

  if (latestMetrics) {
    // V1: YouTube Daten direkt umwandeln
    input = {
      // EstimatedRevenueUsd aus dem Snapshot ist über 90 Tage. 
      // MonthlyRevenue = EstimatedRevenueUsd / 3.
      monthlyRevenueUsd: (latestMetrics.estimatedRevenueUsd || 0) / 3,
      // Brand Deals schätzen wir aktuell mit einem Fallback oder 0
      activeBrandDeals: 0, 
      totalSubscribers: Number(latestMetrics.subscribers),
      avgMonthlyViews: Number(latestMetrics.avgViews),
      engagementRate: latestMetrics.engagementRate,
      monthlySubscriberGrowthPct: latestMetrics.subscriberGrowthPctLastMonth || 0,
      platformCount: 1, // Nur YouTube vorerst
      viralMomentScore: 50, // Fallback
    };
  } else {
    // Wenn keine Metriken da sind, Fallback auf Null-Werte
    input = {
      monthlyRevenueUsd: 0,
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

  // Revenue Multiple: 5x base + growth/engagement bonuses
  const growthBonus = Math.min(input.monthlySubscriberGrowthPct / 10, 3.0);
  const engagementBonus = Math.min(input.engagementRate * 10, 2.0);
  const multiple = 5 + growthBonus + engagementBonus;
  const revenueValuation = annualRevenue * multiple;

  // Audience: $3 per engaged subscriber
  const audienceValuation =
    input.totalSubscribers * input.engagementRate * 3.0;

  // Brand pipeline
  const avgBrandDealAnnual = input.monthlyRevenueUsd * 0.4 * 12;
  const brandValuation = input.activeBrandDeals * avgBrandDealAnnual;

  // Weighted raw valuation
  const rawValuation =
    revenueValuation * 0.45 +
    audienceValuation * 0.3 +
    brandValuation * 0.25;

  // Multipliers
  const diversityMultiplier = 1 + (input.platformCount - 1) * 0.05;
  const viralMultiplier = 1 + (input.viralMomentScore / 100) * 0.3;
  const totalValuationUsd = rawValuation * diversityMultiplier * viralMultiplier;

  // Price per share (1B total supply)
  const offeredShares = 1_000_000_000 * (offeredPct / 100);
  const marketCapOfOffered = totalValuationUsd * (offeredPct / 100);
  const pricePerShareUsd =
    offeredShares > 0 ? marketCapOfOffered / offeredShares : 0;

  // Convert to lamports
  const pricePerShareSol =
    solPriceUsd > 0 ? pricePerShareUsd / solPriceUsd : 0;
  const ipoPricePerShareLamports = Math.floor(pricePerShareSol * 1e9);

  // Confidence score (0-100)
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
      revenueValuation,
      audienceValuation,
      brandValuation,
      appliedMultiple: multiple * diversityMultiplier * viralMultiplier,
    },
  };
}
