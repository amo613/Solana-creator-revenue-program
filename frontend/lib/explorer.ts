const CLUSTER = process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "devnet";

function clusterParam(): string {
  if (CLUSTER === "mainnet-beta" || CLUSTER === "mainnet") return "";
  return `?cluster=${CLUSTER}`;
}

export function solscanTxUrl(signature: string): string {
  return `https://solscan.io/tx/${signature}${clusterParam()}`;
}

export function solscanTokenUrl(mint: string): string {
  return `https://solscan.io/token/${mint}${clusterParam()}`;
}

export function solscanAccountUrl(address: string): string {
  return `https://solscan.io/account/${address}${clusterParam()}`;
}
