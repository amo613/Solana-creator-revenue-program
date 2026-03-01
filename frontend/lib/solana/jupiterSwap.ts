import { Connection, VersionedTransaction } from "@solana/web3.js";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import { confirmTransaction } from "./confirmTx";

const WSOL_MINT = "So11111111111111111111111111111111111111112";
// Jupiter: use public lite API (quote-api.jup.ag no longer resolves)
const JUPITER_API_BASE = "https://lite-api.jup.ag/swap/v1";
const SLIPPAGE_BPS = 100; // 1%

export type JupiterQuote = Record<string, unknown>;

/**
 * Get a swap quote from Jupiter.
 * amountRaw: amount in smallest units of the input token (lamports for SOL, token base units for tokens).
 */
export async function getJupiterQuote(
  inputMint: string,
  outputMint: string,
  amountRaw: string,
  slippageBps: number = SLIPPAGE_BPS
): Promise<JupiterQuote | null> {
  const params = new URLSearchParams({
    inputMint,
    outputMint,
    amount: amountRaw,
    slippageBps: String(slippageBps),
  });
  const res = await fetch(`${JUPITER_API_BASE}/quote?${params}`);
  if (!res.ok) return null;
  const data = await res.json();
  if (!data || data.error) return null;
  return data as JupiterQuote;
}

/**
 * Get serialized swap transaction from Jupiter.
 */
export async function getJupiterSwapTx(
  quote: JupiterQuote,
  userPublicKey: string
): Promise<string | null> {
  const res = await fetch(`${JUPITER_API_BASE}/swap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  const txBase64 = data?.swapTransaction;
  return typeof txBase64 === "string" ? txBase64 : null;
}

/**
 * Buy creator token with SOL (Jupiter swap: SOL → creator mint).
 * solAmount: SOL amount as number (e.g. 0.1).
 */
/**
 * @param slippageBps — slippage in basis points. Pass null for "max" (49%).
 */
export async function sendJupiterBuyTx(
  connection: Connection,
  wallet: WalletContextState,
  creatorMint: string,
  solAmount: number,
  slippageBps: number | null = SLIPPAGE_BPS
): Promise<string> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected or cannot send");
  }
  const lamports = Math.floor(solAmount * 1e9);
  if (lamports <= 0) throw new Error("Amount must be greater than zero");

  const effectiveSlippage = slippageBps === null ? 4900 : slippageBps;
  const quote = await getJupiterQuote(WSOL_MINT, creatorMint, String(lamports), effectiveSlippage);
  if (!quote) {
    throw new Error(
      "No route for this token (e.g. on Devnet). Use the “Trade on Raydium” button below."
    );
  }

  const txBase64 = await getJupiterSwapTx(quote, wallet.publicKey.toBase58());
  if (!txBase64) {
    throw new Error("Failed to build swap transaction");
  }

  const txBuf = Buffer.from(txBase64, "base64");
  const tx = VersionedTransaction.deserialize(txBuf);
  const sig = await wallet.sendTransaction!(tx as any, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}

const TOKEN_DECIMALS = 6;

/**
 * Sell creator token for SOL (Jupiter swap: creator mint → SOL).
 * sharesAmount: number of shares (human form, e.g. 1000).
 */
/**
 * @param slippageBps — slippage in basis points. Pass null for "max" (49%).
 */
export async function sendJupiterSellTx(
  connection: Connection,
  wallet: WalletContextState,
  creatorMint: string,
  sharesAmount: number,
  slippageBps: number | null = SLIPPAGE_BPS
): Promise<string> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected or cannot send");
  }
  const amountRaw = Math.floor(sharesAmount * 10 ** TOKEN_DECIMALS);
  if (amountRaw <= 0) throw new Error("Amount must be greater than zero");

  const effectiveSlippage = slippageBps === null ? 4900 : slippageBps;
  const quote = await getJupiterQuote(creatorMint, WSOL_MINT, String(amountRaw), effectiveSlippage);
  if (!quote) {
    throw new Error(
      "No route for this token (e.g. on Devnet). Use the “Trade on Raydium” button below."
    );
  }

  const txBase64 = await getJupiterSwapTx(quote, wallet.publicKey.toBase58());
  if (!txBase64) {
    throw new Error("Failed to build swap transaction");
  }

  const txBuf = Buffer.from(txBase64, "base64");
  const tx = VersionedTransaction.deserialize(txBuf);
  const sig = await wallet.sendTransaction!(tx as any, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}
