import axios from "axios";

const COINGECKO_URL =
  "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd";
const FALLBACK_USD = 150;

export async function getSolPriceUsd(): Promise<number> {
  try {
    const resp = await axios.get<{ solana?: { usd?: number } }>(COINGECKO_URL);
    const usd = resp.data?.solana?.usd;
    return typeof usd === "number" && usd > 0 ? usd : FALLBACK_USD;
  } catch {
    return FALLBACK_USD;
  }
}
