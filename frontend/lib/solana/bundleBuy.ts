/**
 * bundleBuy.ts — Execute a bundle purchase via signAllTransactions.
 *
 * Builds one AMM buy transaction per creator, then:
 *   • If wallet.signAllTransactions is available → ONE popup for all txs
 *   • Fallback: sequential sendTransaction (one popup per tx, fresh blockhash each)
 *
 * Only supports V2 own AMM creators (not legacy Raydium).
 */

import {
  Connection,
  Transaction,
  PublicKey,
  SystemProgram,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountInstruction,
} from "@solana/spl-token";
import { AnchorProvider, Program, BN, Wallet } from "@coral-xyz/anchor";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import idl from "../idl/creator_market_v2.json";
import { CREATOR_MARKET_V2_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "./constants";

const DEFAULT_SLIPPAGE_BPS = 100; // 1%
const ZERO = BigInt(0);
const TEN_THOUSAND = BigInt(10000);
const PRIORITY_FEE_MICRO_LAMPORTS = 50_000;
const COMPUTE_UNIT_LIMIT = 200_000;

// ── Types ────────────────────────────────────────────────────────────────────

export interface BundleBuyItem {
  handle: string;
  creatorMint: string;
  poolStateAddress: string | null;
  solAmount: number; // proportional SOL allocation
}

export type ItemStatus =
  | "pending"
  | "signing"
  | "sending"
  | "confirming"
  | "success"
  | "failed";

export interface BundleItemResult {
  handle: string;
  solAmount: number;
  status: ItemStatus;
  signature?: string;
  error?: string;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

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

function makeProvider(connection: Connection, wallet: WalletContextState): AnchorProvider {
  const adapted = {
    publicKey: wallet.publicKey!,
    signTransaction: wallet.signTransaction!,
    signAllTransactions: wallet.signAllTransactions!,
  } as unknown as Wallet;
  return new AnchorProvider(connection, adapted, { commitment: "confirmed" });
}

// ── Transaction builder ──────────────────────────────────────────────────────

/**
 * Build a single AMM buy transaction without sending it.
 * Uses pre-fetched globalConfig data to avoid redundant RPC calls.
 */
async function buildSingleBuyTx(
  connection: Connection,
  wallet: WalletContextState,
  program: Program<any>,
  globalConfig: PublicKey,
  feeRecipient: PublicKey,
  item: BundleBuyItem,
  blockhash: string
): Promise<Transaction> {
  const lamports = BigInt(Math.round(item.solAmount * 1e9));
  if (lamports <= ZERO) throw new Error(`Invalid amount for @${item.handle}`);

  const mintPk = new PublicKey(item.creatorMint);
  const poolState = item.poolStateAddress
    ? new PublicKey(item.poolStateAddress)
    : getPoolStatePda(mintPk);

  const ps = await (program.account as any).poolState.fetch(poolState);
  const creatorWallet = new PublicKey(ps.creatorWallet.toBase58());

  // Input slippage: max SOL we're willing to pay (1% over requested)
  const maxSolCost = (lamports * (TEN_THOUSAND + BigInt(DEFAULT_SLIPPAGE_BPS))) / TEN_THOUSAND;

  // Output slippage: min tokens we expect back (constant-product estimate)
  const vSol = BigInt(ps.virtualSolReserves.toString());
  const vTok = BigInt(ps.virtualTokenReserves.toString());
  const expectedTokensOut =
    vSol > ZERO && vTok > ZERO ? (lamports * vTok) / (vSol + lamports) : ZERO;
  const minTokensOut =
    (expectedTokensOut * (TEN_THOUSAND - BigInt(DEFAULT_SLIPPAGE_BPS))) / TEN_THOUSAND;

  const poolVault = getAssociatedTokenAddressSync(mintPk, poolState, true, TOKEN_2022_PROGRAM_ID);
  const userTokenAccount = getAssociatedTokenAddressSync(
    mintPk, wallet.publicKey!, true, TOKEN_2022_PROGRAM_ID
  );

  const tx = new Transaction();
  tx.feePayer = wallet.publicKey!;
  tx.recentBlockhash = blockhash;

  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNIT_LIMIT }));
  tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICRO_LAMPORTS }));

  const userAtaInfo = await connection.getAccountInfo(userTokenAccount);
  if (!userAtaInfo) {
    tx.add(
      createAssociatedTokenAccountInstruction(
        wallet.publicKey!, userTokenAccount, wallet.publicKey!,
        mintPk, TOKEN_2022_PROGRAM_ID
      )
    );
  }

  const ix = await (program.methods as any)
    .buy(new BN(lamports.toString()), new BN(maxSolCost.toString()), new BN(minTokensOut.toString()))
    .accounts({
      user: wallet.publicKey!,
      globalConfig,
      feeRecipient,
      creatorWallet,
      poolState,
      mint: mintPk,
      poolVault,
      userTokenAccount,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  tx.add(ix);
  return tx;
}

// ── Main export ──────────────────────────────────────────────────────────────

/**
 * Execute a bundle purchase.
 *
 * @param onProgress  Called after each status change so the UI can re-render.
 */
export async function executeBundleBuy(
  connection: Connection,
  wallet: WalletContextState,
  items: BundleBuyItem[],
  onProgress: (results: BundleItemResult[]) => void
): Promise<BundleItemResult[]> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected");
  }

  const results: BundleItemResult[] = items.map((item) => ({
    handle: item.handle,
    solAmount: item.solAmount,
    status: "pending",
  }));
  onProgress([...results]);

  // Shared setup: globalConfig + program (used by both paths)
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const globalConfigPda = getGlobalConfigPda();
  const provider = makeProvider(connection, wallet);
  const program = new Program(idl as any, provider) as Program<any>;
  const globalCfg = await (program.account as any).globalConfig.fetch(globalConfigPda);
  const feeRecipient = new PublicKey(globalCfg.platformTreasury.toBase58());

  const supportsSignAll = typeof wallet.signAllTransactions === "function";

  // ── Path A: signAllTransactions (one popup) ─────────────────────────────
  if (supportsSignAll) {
    // Build all transactions in parallel; use Promise.allSettled so one failure
    // doesn't abort the entire bundle.
    const buildResults = await Promise.allSettled(
      items.map((item) =>
        buildSingleBuyTx(connection, wallet, program, globalConfigPda, feeRecipient, item, blockhash)
      )
    );

    // Map build results — mark failures immediately
    const transactions: (Transaction | null)[] = buildResults.map((r, i) => {
      if (r.status === "rejected") {
        results[i].status = "failed";
        results[i].error = (r.reason as Error)?.message ?? "Failed to build transaction";
        return null;
      }
      return r.value;
    });
    onProgress([...results]);

    // Only sign transactions that built successfully
    const validPairs = transactions
      .map((tx, i) => ({ tx, i }))
      .filter((p): p is { tx: Transaction; i: number } => p.tx !== null);

    if (validPairs.length === 0) return results;

    validPairs.forEach(({ i }) => (results[i].status = "signing"));
    onProgress([...results]);

    let signedTxs: Transaction[];
    try {
      signedTxs = await wallet.signAllTransactions!(validPairs.map((p) => p.tx));
    } catch (err: any) {
      validPairs.forEach(({ i }) => {
        results[i].status = "failed";
        results[i].error = "Rejected by wallet";
      });
      onProgress([...results]);
      return results;
    }

    // Send all signed transactions and confirm in parallel
    await Promise.all(
      signedTxs.map(async (tx, j) => {
        const i = validPairs[j].i;
        try {
          results[i].status = "sending";
          onProgress([...results]);

          const sig = await connection.sendRawTransaction(tx.serialize(), {
            skipPreflight: false,
            maxRetries: 3,
          });

          results[i].status = "confirming";
          onProgress([...results]);

          const confirmation = await connection.confirmTransaction(
            { signature: sig, blockhash, lastValidBlockHeight },
            "confirmed"
          );

          if (confirmation.value.err) {
            throw new Error(`On-chain error: ${JSON.stringify(confirmation.value.err)}`);
          }

          results[i].status = "success";
          results[i].signature = sig;
        } catch (err: any) {
          results[i].status = "failed";
          results[i].error = err?.message ?? "Unknown error";
        }
        onProgress([...results]);
      })
    );

    return results;
  }

  // ── Path B: sequential sendTransaction (one popup per tx) ───────────────
  // Build each transaction fresh right before signing so blockhashes never expire.
  for (let i = 0; i < items.length; i++) {
    results[i].status = "signing";
    onProgress([...results]);

    try {
      // Fresh blockhash per transaction to avoid expiry during a long sequence
      const { blockhash: freshBlockhash, lastValidBlockHeight: freshLastValid } =
        await connection.getLatestBlockhash("confirmed");

      const tx = await buildSingleBuyTx(
        connection,
        wallet,
        program,
        globalConfigPda,
        feeRecipient,
        items[i],
        freshBlockhash
      );

      const sig = await wallet.sendTransaction(tx, connection, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });

      results[i].status = "confirming";
      onProgress([...results]);

      const confirmation = await connection.confirmTransaction(
        { signature: sig, blockhash: freshBlockhash, lastValidBlockHeight: freshLastValid },
        "confirmed"
      );

      if (confirmation.value.err) {
        throw new Error(`On-chain error: ${JSON.stringify(confirmation.value.err)}`);
      }

      results[i].status = "success";
      results[i].signature = sig;
    } catch (err: any) {
      results[i].status = "failed";
      results[i].error = err?.message ?? "Unknown error";
    }

    onProgress([...results]);
  }

  return results;
}
