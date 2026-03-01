import axios from "axios";
import redis from "../config/redis";

const COINGECKO_URL =
  "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd";
const FALLBACK_USD = 150;
const CACHE_KEY = "sol_price_usd";
const CACHE_TTL_SECONDS = 120;

export async function getSolPriceUsd(): Promise<number> {
  try {
    const cached = await redis.get(CACHE_KEY);
    if (cached) {
      const val = parseFloat(cached);
      if (Number.isFinite(val) && val > 0) return val;
    }
  } catch {
    // Redis unavailable, proceed to fetch
  }

  try {
    const resp = await axios.get<{ solana?: { usd?: number } }>(COINGECKO_URL, {
      timeout: 5000,
    });
    const usd = resp.data?.solana?.usd;
    const price = typeof usd === "number" && usd > 0 ? usd : FALLBACK_USD;

    redis.set(CACHE_KEY, String(price), "EX", CACHE_TTL_SECONDS).catch(() => {});

    return price;
  } catch {
    return FALLBACK_USD;
  }
}
