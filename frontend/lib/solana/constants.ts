import { PublicKey } from "@solana/web3.js";

export const CREATOR_MARKET_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_CREATOR_MARKET_PROGRAM_ID! || "CEKhhXWgi1pKrEpkr5MC8jpv1xn3FmWBRyeveYarTDrT"
);

export const CREATOR_MARKET_V2_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_CREATOR_MARKET_V2_PROGRAM_ID! || "5vrwM6HTvMMvuEsQNe4fdut8Xe4uZAzvaEir1C65PyED"
);

export const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
);

export const USDC_MINT = new PublicKey(
  process.env.NEXT_PUBLIC_USDC_MINT || "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"
);

export { ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";

export function getPlatformTreasuryPubkey(): PublicKey {
  const key = process.env.NEXT_PUBLIC_PLATFORM_TREASURY_WALLET;
  if (!key) {
    throw new Error("NEXT_PUBLIC_PLATFORM_TREASURY_WALLET not configured");
  }
  return new PublicKey(key);
}
