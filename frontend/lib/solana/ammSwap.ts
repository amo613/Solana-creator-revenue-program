/**
 * ammSwap.ts — Buy / Sell via creator-market-v2 own constant-product AMM.
 *
 * V2 buy(amount, max_sol_cost):
 *   amount       = SOL lamports to spend
 *   max_sol_cost = max SOL lamports allowed (slippage cap; must be >= amount)
 *
 * V2 sell(amount, min_sol_output):
 *   amount           = creator token units to sell
 *   min_sol_output   = min SOL lamports to receive (slippage floor)
 */

import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountInstruction,
} from "@solana/spl-token";
import { AnchorProvider, Program, BN, Wallet } from "@coral-xyz/anchor";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import idl from "../idl/creator_market_v2.json";
import { CREATOR_MARKET_V2_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "./constants";
import { confirmTransaction } from "./confirmTx";

const DEFAULT_SLIPPAGE_BPS = 100; // 1 %
const ZERO = BigInt(0);
const TEN_THOUSAND = BigInt(10000);

// Priority fee: 50_000 micro-lamports per compute unit (works on devnet + mainnet)
const PRIORITY_FEE_MICRO_LAMPORTS = 50_000;
const COMPUTE_UNIT_LIMIT = 200_000;

function buildPriorityFeeInstructions() {
  return [
    ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNIT_LIMIT }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_FEE_MICRO_LAMPORTS }),
  ];
}

// ─── helpers ────────────────────────────────────────────────────────────────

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

/** Read virtual reserves from pool state */
async function fetchPoolReserves(
  program: Program<any>,
  poolState: PublicKey
): Promise<{ vSol: bigint; vTok: bigint }> {
  const ps = await (program.account as any).poolState.fetch(poolState);
  return {
    vSol: BigInt(ps.virtualSolReserves.toString()),
    vTok: BigInt(ps.virtualTokenReserves.toString()),
  };
}

/** Constant-product out estimate: out = (in * outReserve) / (inReserve + in) */
function calcAmountOut(amtIn: bigint, inReserve: bigint, outReserve: bigint): bigint {
  if (inReserve === ZERO || outReserve === ZERO || amtIn === ZERO) return ZERO;
  return (amtIn * outReserve) / (inReserve + amtIn);
}

/** Build a throw-away Anchor provider backed by the user's wallet adapter. */
function makeProvider(connection: Connection, wallet: WalletContextState): AnchorProvider {
  const adapted = {
    publicKey: wallet.publicKey!,
    signTransaction: wallet.signTransaction!,
    signAllTransactions: wallet.signAllTransactions!,
  } as unknown as Wallet;
  return new AnchorProvider(connection, adapted, { commitment: "confirmed" });
}

// ─── buy ────────────────────────────────────────────────────────────────────

/**
 * Buy creator tokens with `solAmount` SOL via the V2 own AMM.
 *
 * @param solAmount   - SOL to spend (decimal, e.g. 0.5)
 * @param slippageBps - slippage tolerance in basis points (default 100 = 1%)
 */
export async function sendAmmBuyTx(
  connection: Connection,
  wallet: WalletContextState,
  creatorMint: string,
  poolStateAddress: string | null,
  solAmount: number,
  slippageBps: number = DEFAULT_SLIPPAGE_BPS
): Promise<string> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected");
  }

  const lamports = BigInt(Math.round(solAmount * 1e9));
  if (lamports <= ZERO) throw new Error("Amount must be greater than zero");

  const mintPk = new PublicKey(creatorMint);
  const provider = makeProvider(connection, wallet);
  const program = new Program(idl as any, provider) as Program<any>;

  const poolState = poolStateAddress
    ? new PublicKey(poolStateAddress)
    : getPoolStatePda(mintPk);

  const globalConfig = getGlobalConfigPda();

  const [globalCfg, ps] = await Promise.all([
    (program.account as any).globalConfig.fetch(globalConfig),
    (program.account as any).poolState.fetch(poolState),
  ]);
  const feeRecipient = new PublicKey(globalCfg.platformTreasury.toBase58());
  const creatorWallet = new PublicKey(ps.creatorWallet.toBase58());

  // max_sol_cost = lamports + slippage (must be >= amount for the on-chain check)
  const maxSolCost = (lamports * (TEN_THOUSAND + BigInt(slippageBps))) / TEN_THOUSAND;

  const poolVault = getAssociatedTokenAddressSync(
    mintPk, poolState, true, TOKEN_2022_PROGRAM_ID
  );
  const userTokenAccount = getAssociatedTokenAddressSync(
    mintPk, wallet.publicKey, true, TOKEN_2022_PROGRAM_ID
  );

  const tx = new Transaction();

  // Priority fee instructions first
  for (const pf of buildPriorityFeeInstructions()) tx.add(pf);

  const userAtaInfo = await connection.getAccountInfo(userTokenAccount);
  if (!userAtaInfo) {
    tx.add(
      createAssociatedTokenAccountInstruction(
        wallet.publicKey, userTokenAccount, wallet.publicKey,
        mintPk, TOKEN_2022_PROGRAM_ID
      )
    );
  }

  const lpVaultState = getLpVaultStatePda(poolState);

  const ix = await (program.methods as any)
    .buy(new BN(lamports.toString()), new BN(maxSolCost.toString()), new BN(0))
    .accounts({
      user: wallet.publicKey,
      globalConfig,
      feeRecipient,
      creatorWallet,
      poolState,
      lpVaultState,
      mint: mintPk,
      poolVault,
      userTokenAccount,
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

// ─── sell ───────────────────────────────────────────────────────────────────

/**
 * Sell `tokenAmount` creator token units back to SOL via the V2 own AMM.
 *
 * @param tokenAmount - integer number of token units (no decimals)
 * @param slippageBps - slippage tolerance in basis points (default 100 = 1%)
 */
export async function sendAmmSellTx(
  connection: Connection,
  wallet: WalletContextState,
  creatorMint: string,
  poolStateAddress: string | null,
  tokenAmount: number,
  slippageBps: number = DEFAULT_SLIPPAGE_BPS
): Promise<string> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected");
  }

  const amountTokens = BigInt(Math.floor(tokenAmount));
  if (amountTokens <= ZERO) throw new Error("Amount must be greater than zero");

  const mintPk = new PublicKey(creatorMint);
  const provider = makeProvider(connection, wallet);
  const program = new Program(idl as any, provider) as Program<any>;

  const poolState = poolStateAddress
    ? new PublicKey(poolStateAddress)
    : getPoolStatePda(mintPk);

  const globalConfig = getGlobalConfigPda();

  const [globalCfg, ps] = await Promise.all([
    (program.account as any).globalConfig.fetch(globalConfig),
    (program.account as any).poolState.fetch(poolState),
  ]);
  const feeRecipient = new PublicKey(globalCfg.platformTreasury.toBase58());
  const creatorWallet = new PublicKey(ps.creatorWallet.toBase58());

  const vSol = BigInt(ps.virtualSolReserves.toString());
  const vTok = BigInt(ps.virtualTokenReserves.toString());
  const rSol = BigInt(ps.realSolReserves.toString());

  // Guard: sol_out (from virtual reserves) must not exceed real_sol_reserves
  // Otherwise the on-chain checked_sub underflows → tx fails
  const estimatedSolOut = calcAmountOut(amountTokens, vTok, vSol);
  if (estimatedSolOut > rSol) {
    // Calculate max sellable tokens: tokens = (rSol * vTok) / (vSol - rSol)
    const maxSellable = vSol > rSol
      ? (rSol * vTok) / (vSol - rSol)
      : ZERO;
    throw new Error(
      `Pool has insufficient SOL liquidity. Max sellable: ${maxSellable.toString()} shares.`
    );
  }

  const estimatedSol = estimatedSolOut;
  const minSolOutput = (estimatedSol * (TEN_THOUSAND - BigInt(slippageBps))) / TEN_THOUSAND;

  const poolVault = getAssociatedTokenAddressSync(
    mintPk, poolState, true, TOKEN_2022_PROGRAM_ID
  );
  const userTokenAccount = getAssociatedTokenAddressSync(
    mintPk, wallet.publicKey, true, TOKEN_2022_PROGRAM_ID
  );

  // Balance check
  const userBalance = await connection.getTokenAccountBalance(userTokenAccount).catch(() => null);
  const balanceParsed = userBalance?.value?.uiAmount ?? 0;
  if (balanceParsed < tokenAmount) {
    throw new Error(
      `Insufficient balance. You have ${balanceParsed} shares; requested ${tokenAmount}.`
    );
  }

  const lpVaultState = getLpVaultStatePda(poolState);

  const ix = await (program.methods as any)
    .sell(new BN(amountTokens.toString()), new BN(minSolOutput.toString()))
    .accounts({
      user: wallet.publicKey,
      globalConfig,
      feeRecipient,
      creatorWallet,
      poolState,
      lpVaultState,
      mint: mintPk,
      poolVault,
      userTokenAccount,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const tx = new Transaction();
  for (const pf of buildPriorityFeeInstructions()) tx.add(pf);
  tx.add(ix);

  const sig = await wallet.sendTransaction(tx, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}
