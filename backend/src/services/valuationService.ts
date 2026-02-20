interface ValuationInput {
  monthlyRevenueUsd: number;
  activeBrandDeals: number;
  totalSubscribers: number;
  avgMonthlyViews: number;
  engagementRate: number;
  monthlySubscriberGrowthPct: number;
  platformCount: number;
  viralMomentScore: number;
}

export interface ValuationResult {
  totalValuationUsd: number;
  pricePerShareUsd: number;
  ipoPricePerShareLamports: number;
  confidenceScore: number;
  breakdown: {
    revenueValuation: number;
    audienceValuation: number;
    brandValuation: number;
    appliedMultiple: number;
  };
}

export function calculateValuation(
  input: ValuationInput,
  offeredPct: number,
  solPriceUsd: number
): ValuationResult {
  const annualRevenue = input.monthlyRevenueUsd * 12;

  const growthBonus = Math.min(input.monthlySubscriberGrowthPct / 10, 3.0);
  const engagementBonus = Math.min(input.engagementRate * 10, 2.0);
  const multiple = 5 + growthBonus + engagementBonus;
  const revenueValuation = annualRevenue * multiple;

  const audienceValuation = input.totalSubscribers * input.engagementRate * 3.0;

  const avgBrandDealAnnual = input.monthlyRevenueUsd * 0.4 * 12;
  const brandValuation = input.activeBrandDeals * avgBrandDealAnnual;

  const rawValuation =
    revenueValuation * 0.45 + audienceValuation * 0.3 + brandValuation * 0.25;

  const diversityMultiplier = 1 + (input.platformCount - 1) * 0.05;
  const viralMultiplier = 1 + (input.viralMomentScore / 100) * 0.3;
  const totalValuationUsd = rawValuation * diversityMultiplier * viralMultiplier;

  const offeredShares = 1_000_000_000 * (offeredPct / 100);
  const marketCapOfOffered = totalValuationUsd * (offeredPct / 100);
  const pricePerShareUsd = marketCapOfOffered / offeredShares;

  const pricePerShareSol = pricePerShareUsd / solPriceUsd;
  const ipoPricePerShareLamports = Math.floor(pricePerShareSol * 1e9);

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
