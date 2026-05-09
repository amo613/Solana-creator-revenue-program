/**
 * lpOperations.ts — LP Provider on-chain transactions for creator-market-v2.
 *
 * deposit_liquidity(sol_amount): fresh NFT keypair required as signer
 * claim_lp_fees(): no args, ownership proven via NFT ATA balance
 * withdraw_liquidity(): auto-claims pending fees, burns NFT, returns SOL
 */

import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { getAssociatedTokenAddressSync, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { AnchorProvider, Program, BN, Wallet } from "@coral-xyz/anchor";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import idl from "../idl/creator_market_v2.json";
import { CREATOR_MARKET_V2_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "./constants";
import { confirmTransaction } from "./confirmTx";

export const LP_MIN_DEPOSIT_SOL = 0.1;
export const LP_MIN_DEPOSIT_LAMPORTS = 100_000_000; // 0.1 SOL in lamports
export const LP_LOCK_DAYS = 7;

const PRIORITY_FEE_MICRO_LAMPORTS = 50_000;
const COMPUTE_UNIT_LIMIT = 350_000;

function buildPriorityFeeInstructions() {
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNIT_LIMIT }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICRO_LAMPORTS }),
  ];
}

function makeProvider(connection: Connection, wallet: WalletContextState): AnchorProvider {
  const adapted = {
    publicKey: wallet.publicKey!,
    signTransaction: wallet.signTransaction!,
    signAllTransactions: wallet.signAllTransactions!,
  } as unknown as Wallet;
  return new AnchorProvider(connection, adapted, { commitment: "confirmed" });
}

function getPoolStatePda(mint: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state_v2"), mint.toBuffer()],
    CREATOR_MARKET_V2_PROGRAM_ID
  );
  return pda;
}

function getGlobalConfigPda(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_v2")],
    CREATOR_MARKET_V2_PROGRAM_ID
  );
  return pda;
}

function getLpVaultStatePda(poolState: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("lp_vault_v2"), poolState.toBuffer()],
    CREATOR_MARKET_V2_PROGRAM_ID
  );
  return pda;
}

function getLpNftPositionPda(nftMint: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("lp_pos_v2"), nftMint.toBuffer()],
    CREATOR_MARKET_V2_PROGRAM_ID
  );
  return pda;
}

/**
 * Deposit SOL into the LP pool.
 * Generates a fresh keypair for the LP NFT mint — each deposit gets a unique NFT.
 */
export async function depositLiquidity(
  connection: Connection,
  wallet: WalletContextState,
  creatorMint: string,
  poolStateAddress: string | null,
  solAmount: number
): Promise<{ sig: string; nftMint: string }> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected");
  }

  const lamports = Math.round(solAmount * 1e9);
  if (lamports < LP_MIN_DEPOSIT_LAMPORTS) throw new Error("Minimum deposit is 0.1 SOL");

  const mintPk = new PublicKey(creatorMint);
  const provider = makeProvider(connection, wallet);
  const program = new Program(idl as any, provider) as Program<any>;

  const poolState = poolStateAddress
    ? new PublicKey(poolStateAddress)
    : getPoolStatePda(mintPk);

  const globalConfig = getGlobalConfigPda();
  const lpVaultState = getLpVaultStatePda(poolState);

  // lp_vault_state is created lazily on the first buy/sell (init_if_needed).
  // deposit_liquidity requires it to already exist — fail early with a clear message.
  const vaultInfo = await connection.getAccountInfo(lpVaultState);
  if (!vaultInfo) {
    throw new Error(
      "LP vault not initialized yet. Complete at least one buy or sell on this token first, then you can deposit liquidity."
    );
  }

  // Fresh keypair — becomes the LP NFT mint (supply = 1, non-transferable proof of position)
  const nftMintKeypair = Keypair.generate();
  const nftMint = nftMintKeypair.publicKey;
  const lpNftPosition = getLpNftPositionPda(nftMint);
  const depositorNftAta = getAssociatedTokenAddressSync(
    nftMint, wallet.publicKey, true, TOKEN_2022_PROGRAM_ID
  );

  const tx = new Transaction();
  for (const pf of buildPriorityFeeInstructions()) tx.add(pf);

  const ix = await (program.methods as any)
    .depositLiquidity(new BN(lamports))
    .accounts({
      depositor: wallet.publicKey,
      nftMint,
      globalConfig,
      poolState,
      lpVaultState,
      lpNftPosition,
      depositorNftAta,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  tx.add(ix);

  // The Standard Wallet Adapter fetches a fresh blockhash inside sendTransaction,
  // which invalidates any pre-signature we add with partialSign.
  // Instead: set blockhash ourselves → wallet signs → we add nftMintKeypair sig → send raw.
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = wallet.publicKey;

  const signedTx = await wallet.signTransaction!(tx);
  signedTx.partialSign(nftMintKeypair);

  const rawTx = signedTx.serialize();
  const sig = await connection.sendRawTransaction(rawTx, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  return { sig, nftMint: nftMint.toBase58() };
}

/**
 * Claim pending LP fee rewards for a position.
 * Caller must hold the LP NFT (proved via ATA balance check on-chain).
 */
export async function claimLpFees(
  connection: Connection,
  wallet: WalletContextState,
  creatorMint: string,
  poolStateAddress: string | null,
  nftMint: string
): Promise<string> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected");
  }

  const mintPk = new PublicKey(creatorMint);
  const nftMintPk = new PublicKey(nftMint);
  const provider = makeProvider(connection, wallet);
  const program = new Program(idl as any, provider) as Program<any>;

  const poolState = poolStateAddress
    ? new PublicKey(poolStateAddress)
    : getPoolStatePda(mintPk);

  const globalConfig = getGlobalConfigPda();
  const lpNftPosition = getLpNftPositionPda(nftMintPk);
  const claimantNftAta = getAssociatedTokenAddressSync(
    nftMintPk, wallet.publicKey, true, TOKEN_2022_PROGRAM_ID
  );

  const tx = new Transaction();
  for (const pf of buildPriorityFeeInstructions()) tx.add(pf);

  const ix = await (program.methods as any)
    .claimLpFees()
    .accounts({
      claimant: wallet.publicKey,
      globalConfig,
      poolState,
      lpNftPosition,
      claimantNftAta,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  tx.add(ix);

  const sig = await wallet.sendTransaction(tx, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}

/**
 * Withdraw deposited SOL and auto-claim pending fees. Burns the LP NFT.
 * Only callable after the 7-day lock period.
 */
export async function withdrawLiquidity(
  connection: Connection,
  wallet: WalletContextState,
  creatorMint: string,
  poolStateAddress: string | null,
  nftMint: string
): Promise<string> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected");
  }

  const mintPk = new PublicKey(creatorMint);
  const nftMintPk = new PublicKey(nftMint);
  const provider = makeProvider(connection, wallet);
  const program = new Program(idl as any, provider) as Program<any>;

  const poolState = poolStateAddress
    ? new PublicKey(poolStateAddress)
    : getPoolStatePda(mintPk);

  const globalConfig = getGlobalConfigPda();
  const lpVaultState = getLpVaultStatePda(poolState);
  const lpNftPosition = getLpNftPositionPda(nftMintPk);
  const withdrawerNftAta = getAssociatedTokenAddressSync(
    nftMintPk, wallet.publicKey, true, TOKEN_2022_PROGRAM_ID
  );

  const tx = new Transaction();
  for (const pf of buildPriorityFeeInstructions()) tx.add(pf);

  const ix = await (program.methods as any)
    .withdrawLiquidity()
    .accounts({
      withdrawer: wallet.publicKey,
      globalConfig,
      poolState,
      lpVaultState,
      lpNftPosition,
      withdrawerNftAta,
      nftMint: nftMintPk,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  tx.add(ix);

  const sig = await wallet.sendTransaction(tx, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}
