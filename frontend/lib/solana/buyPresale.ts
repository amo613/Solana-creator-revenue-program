import { ComputeBudgetProgram, Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { AnchorProvider, Program, BN } from "@coral-xyz/anchor";
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountInstruction } from "@solana/spl-token";
import { CREATOR_MARKET_PROGRAM_ID, CREATOR_MARKET_V2_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, getPlatformTreasuryPubkey } from "./constants";
import { confirmTransaction } from "./confirmTx";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import creatorMarketIdl from "@/lib/idl/creator_market.json";
import creatorMarketV2Idl from "@/lib/idl/creator_market_v2.json";

const IDL = creatorMarketIdl as any;
const IDL_V2 = creatorMarketV2Idl as any;

/** Returns on-chain remaining presale shares for a V2 pool. */
export async function fetchPresaleRemainingV2(
  connection: Connection,
  mintAddress: string
): Promise<{ remaining: number; total: number; sold: number }> {
  const mint = new PublicKey(mintAddress);
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state_v2"), mint.toBuffer()],
    CREATOR_MARKET_V2_PROGRAM_ID
  );
  const provider = new AnchorProvider(connection, { publicKey: PublicKey.default } as any, { commitment: "confirmed" });
  const program = new Program(IDL_V2, provider) as any;
  const pool = await program.account.poolState.fetch(poolStatePda);
  const total = Number(pool.presaleTotalShares);
  const sold = Number(pool.presaleSharesSold);
  return { remaining: Math.max(0, total - sold), total, sold };
}

export function getCreatorMarketProgram(connection: Connection, wallet: WalletContextState) {
  if (!wallet.publicKey) throw new Error("Wallet not connected");
  if (!wallet.signTransaction) throw new Error("Wallet does not support signTransaction");
  const provider = new AnchorProvider(connection, wallet as any, {
    commitment: "confirmed",
  });
  // Program(idl, provider) — programId comes from idl.address
  return new Program(IDL, provider);
}

export async function buildBuyPresaleInstruction(
  connection: Connection,
  wallet: WalletContextState,
  mintAddress: string,
  tokensToBuy: number
): Promise<TransactionInstruction> {
  if (!wallet.publicKey) throw new Error("Wallet not connected");
  const mint = new PublicKey(mintAddress);
  const buyer = wallet.publicKey;

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global")],
    CREATOR_MARKET_PROGRAM_ID
  );
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state"), mint.toBuffer()],
    CREATOR_MARKET_PROGRAM_ID
  );
  const poolVault = getAssociatedTokenAddressSync(
    mint,
    poolStatePda,
    true,
    TOKEN_2022_PROGRAM_ID
  );
  const buyerTokenAccount = getAssociatedTokenAddressSync(
    mint,
    buyer,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  const program = getCreatorMarketProgram(connection, wallet) as any;
  const ix = await program.methods
    .buyPresale(new BN(tokensToBuy))
    .accounts({
      buyer,
      globalConfig: globalConfigPda,
      poolState: poolStatePda,
      mint,
      poolVault,
      buyerTokenAccount,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: new PublicKey("11111111111111111111111111111111"),
    })
    .instruction();

  return ix;
}

export async function sendBuyPresaleTx(
  connection: Connection,
  wallet: WalletContextState,
  mintAddress: string,
  tokensToBuy: number
): Promise<string> {
  if (!wallet.publicKey) throw new Error("Wallet not connected");
  if (!wallet.sendTransaction) throw new Error("Wallet does not support sendTransaction");
  const ix = await buildBuyPresaleInstruction(connection, wallet, mintAddress, tokensToBuy);
  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }));
  tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }));
  tx.add(ix);
  // Explicitly set feePayer + recentBlockhash so Solflare can correctly
  // identify the network and avoid a false "mainnet mismatch" error.
  tx.feePayer = wallet.publicKey;
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  const sig = await wallet.sendTransaction!(tx, connection, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
  await confirmTransaction(connection, sig);
  return sig;
}

// ── V2 variant ───────────────────────────────────────────────────────────────

function getCreatorMarketV2Program(connection: Connection, wallet: WalletContextState) {
  if (!wallet.publicKey) throw new Error("Wallet not connected");
  if (!wallet.signTransaction) throw new Error("Wallet does not support signTransaction");
  const provider = new AnchorProvider(connection, wallet as any, { commitment: "confirmed" });
  return new Program(IDL_V2, provider);
}

/**
 * Buy creator shares during the V2 presale/IPO at fixed price.
 * Uses pool_state_v2 / global_v2 seeds and the V2 program ID.
 */
export async function sendBuyPresaleTxV2(
  connection: Connection,
  wallet: WalletContextState,
  mintAddress: string,
  tokensToBuy: number
): Promise<string> {
  if (!wallet.publicKey) throw new Error("Wallet not connected");
  if (!wallet.sendTransaction) throw new Error("Wallet does not support sendTransaction");

  const mint = new PublicKey(mintAddress);
  const buyer = wallet.publicKey;

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_v2")],
    CREATOR_MARKET_V2_PROGRAM_ID
  );
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state_v2"), mint.toBuffer()],
    CREATOR_MARKET_V2_PROGRAM_ID
  );
  const poolVault = getAssociatedTokenAddressSync(
    mint,
    poolStatePda,
    true,
    TOKEN_2022_PROGRAM_ID
  );
  const buyerTokenAccount = getAssociatedTokenAddressSync(
    mint,
    buyer,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  // Check if buyer's ATA exists — this getAccountInfo call also gives Solflare
  // the devnet RPC context it needs to correctly identify the network.
  const buyerAtaInfo = await connection.getAccountInfo(buyerTokenAccount);

  const program = getCreatorMarketV2Program(connection, wallet) as any;
  const ix = await program.methods
    .buyPresale(new BN(tokensToBuy))
    .accounts({
      buyer,
      globalConfig: globalConfigPda,
      poolState: poolStatePda,
      mint,
      poolVault,
      buyerTokenAccount,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: new PublicKey("11111111111111111111111111111111"),
    })
    .instruction();

  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }));
  tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }));
  if (!buyerAtaInfo) {
    tx.add(
      createAssociatedTokenAccountInstruction(
        buyer, buyerTokenAccount, buyer, mint, TOKEN_2022_PROGRAM_ID
      )
    );
  }
  tx.add(ix);
  tx.feePayer = buyer;
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  const sig = await wallet.sendTransaction!(tx, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}

/**
 * Reclaim SOL from a FAILED presale (NEW-IPO.md). Returns `tokensToReturn` presale tokens
 * to the pool and receives tokens × presale_price SOL back. Only valid when the IPO failed
 * its soft cap (the program enforces this; the UI only shows the button for IPO_FAILED).
 */
export async function sendRefundPresaleTxV2(
  connection: Connection,
  wallet: WalletContextState,
  mintAddress: string,
  tokensToReturn: number
): Promise<string> {
  if (!wallet.publicKey) throw new Error("Wallet not connected");
  if (!wallet.sendTransaction) throw new Error("Wallet does not support sendTransaction");

  const mint = new PublicKey(mintAddress);
  const buyer = wallet.publicKey;

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_v2")],
    CREATOR_MARKET_V2_PROGRAM_ID
  );
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state_v2"), mint.toBuffer()],
    CREATOR_MARKET_V2_PROGRAM_ID
  );
  const poolVault = getAssociatedTokenAddressSync(mint, poolStatePda, true, TOKEN_2022_PROGRAM_ID);
  const buyerTokenAccount = getAssociatedTokenAddressSync(mint, buyer, true, TOKEN_2022_PROGRAM_ID);

  const program = getCreatorMarketV2Program(connection, wallet) as any;
  const ix = await program.methods
    .refundPresale(new BN(tokensToReturn))
    .accounts({
      buyer,
      globalConfig: globalConfigPda,
      poolState: poolStatePda,
      mint,
      poolVault,
      buyerTokenAccount,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      systemProgram: new PublicKey("11111111111111111111111111111111"),
    })
    .instruction();

  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }));
  tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }));
  tx.add(ix);
  tx.feePayer = buyer;
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  const sig = await wallet.sendTransaction!(tx, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}

/**
 * @param slippageBps — slippage in basis points (e.g. 100 = 1%). Pass null for "max" (no protection).
 */
export async function sendBuyAmmTx(
  connection: Connection,
  wallet: WalletContextState,
  mintAddress: string,
  creatorWalletAddress: string,
  sharesToBuy: number,
  slippageBps: number | null = 500
): Promise<string> {
  if (!wallet.publicKey) throw new Error("Wallet not connected");
  if (sharesToBuy <= 0) throw new Error("Amount must be greater than zero");

  const mint = new PublicKey(mintAddress);
  const user = wallet.publicKey;
  const creatorWallet = new PublicKey(creatorWalletAddress);

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global")],
    CREATOR_MARKET_PROGRAM_ID
  );
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state"), mint.toBuffer()],
    CREATOR_MARKET_PROGRAM_ID
  );

  const poolVault = getAssociatedTokenAddressSync(
    mint,
    poolStatePda,
    true,
    TOKEN_2022_PROGRAM_ID
  );
  const userTokenAccount = getAssociatedTokenAddressSync(
    mint,
    user,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  const program = getCreatorMarketProgram(connection, wallet) as any;
  const amount = new BN(sharesToBuy);

  let maxSolCost: BN;
  if (slippageBps === null) {
    // "Max" mode — no slippage protection
    maxSolCost = new BN("18446744073709551615"); // u64::MAX
  } else {
    try {
      const poolStateAccount = await (program.account as any).poolState.fetch(poolStatePda);
      const virtualSolReserves = new BN(poolStateAccount.virtualSolReserves.toString());
      const virtualTokenReserves = new BN(poolStateAccount.virtualTokenReserves.toString());
      const denominator = virtualTokenReserves.sub(amount);
      if (denominator.lten(0)) throw new Error("Insufficient pool liquidity");
      const estimatedCost = amount.mul(virtualSolReserves).div(denominator);
      maxSolCost = estimatedCost.muln(10000 + slippageBps).divn(10000);
    } catch {
      maxSolCost = new BN(2_000_000_000);
    }
  }
  const feeRecipient = getPlatformTreasuryPubkey();

  const ix = await program.methods
    .buy(amount, maxSolCost, new BN(0))
    .accounts({
      user,
      globalConfig: globalConfigPda,
      feeRecipient,
      creatorWallet,
      poolState: poolStatePda,
      mint,
      poolVault,
      userTokenAccount,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      systemProgram: new PublicKey("11111111111111111111111111111111"),
    })
    .instruction();

  const tx = new Transaction().add(ix);
  const sig = await wallet.sendTransaction!(tx, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}

/**
 * @param slippageBps — slippage in basis points (e.g. 100 = 1%). Pass null for "max" (no protection).
 */
export async function sendSellAmmTx(
  connection: Connection,
  wallet: WalletContextState,
  mintAddress: string,
  creatorWalletAddress: string,
  sharesToSell: number,
  slippageBps: number | null = 500
): Promise<string> {
  if (!wallet.publicKey) throw new Error("Wallet not connected");
  if (sharesToSell <= 0) throw new Error("Amount must be greater than zero");

  const mint = new PublicKey(mintAddress);
  const user = wallet.publicKey;
  const creatorWallet = new PublicKey(creatorWalletAddress);

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global")],
    CREATOR_MARKET_PROGRAM_ID
  );
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state"), mint.toBuffer()],
    CREATOR_MARKET_PROGRAM_ID
  );

  const poolVault = getAssociatedTokenAddressSync(
    mint,
    poolStatePda,
    true,
    TOKEN_2022_PROGRAM_ID
  );
  const userTokenAccount = getAssociatedTokenAddressSync(
    mint,
    user,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  const program = getCreatorMarketProgram(connection, wallet) as any;
  const amount = new BN(sharesToSell);

  let minSolOutput: BN;
  if (slippageBps === null) {
    minSolOutput = new BN(0);
  } else {
    try {
      const poolStateAccount = await (program.account as any).poolState.fetch(poolStatePda);
      const virtualSolReserves = new BN(poolStateAccount.virtualSolReserves.toString());
      const virtualTokenReserves = new BN(poolStateAccount.virtualTokenReserves.toString());
      const denominator = virtualTokenReserves.add(amount);
      const estimatedOutput = amount.mul(virtualSolReserves).div(denominator);
      minSolOutput = estimatedOutput.muln(10000 - slippageBps).divn(10000);
    } catch {
      minSolOutput = new BN(0);
    }
  }
  const feeRecipient = getPlatformTreasuryPubkey();

  const ix = await program.methods
    .sell(amount, minSolOutput)
    .accounts({
      user,
      globalConfig: globalConfigPda,
      feeRecipient,
      creatorWallet,
      poolState: poolStatePda,
      mint,
      poolVault,
      userTokenAccount,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      systemProgram: new PublicKey("11111111111111111111111111111111"),
    })
    .instruction();

  const tx = new Transaction().add(ix);
  const sig = await wallet.sendTransaction!(tx, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}
