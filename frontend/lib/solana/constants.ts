import { PublicKey } from "@solana/web3.js";

export const CREATOR_MARKET_PROGRAM_ID = new PublicKey(
  process.env.NEXT_PUBLIC_CREATOR_MARKET_PROGRAM_ID! || "CEKhhXWgi1pKrEpkr5MC8jpv1xn3FmWBRyeveYarTDrT"
);

export const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
);

export { ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
