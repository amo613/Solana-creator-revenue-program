import { Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { AnchorProvider, Program, BN } from "@coral-xyz/anchor";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { CREATOR_MARKET_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, getPlatformTreasuryPubkey } from "./constants";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import creatorMarketIdl from "@/lib/idl/creator_market.json";

const IDL = creatorMarketIdl as any;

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
  const ix = await buildBuyPresaleInstruction(connection, wallet, mintAddress, tokensToBuy);
  const tx = new Transaction().add(ix);
  const sig = await wallet.sendTransaction!(tx, connection, { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 3 });
  return sig;
}

export async function sendBuyAmmTx(
  connection: Connection,
  wallet: WalletContextState,
  mintAddress: string,
  creatorWalletAddress: string,
  sharesToBuy: number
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
  // For now, use a very large max_sol_cost to avoid slippage rejections in dev.
  const maxSolCost = new BN("18446744073709551615"); // u64::MAX
  const feeRecipient = getPlatformTreasuryPubkey();

  const ix = await program.methods
    .buy(amount, maxSolCost)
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
  return sig;
}

export async function sendSellAmmTx(
  connection: Connection,
  wallet: WalletContextState,
  mintAddress: string,
  creatorWalletAddress: string,
  sharesToSell: number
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
  const minSolOutput = new BN(0); // accept any SOL output for now (no min slippage guard)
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
  return sig;
}
