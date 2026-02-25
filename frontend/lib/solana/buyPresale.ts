import { Connection, PublicKey, Transaction, TransactionInstruction } from "@solana/web3.js";
import { AnchorProvider, Program, BN } from "@coral-xyz/anchor";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { CREATOR_MARKET_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from "./constants";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import creatorMarketIdl from "@/lib/idl/creator_market.json";

const IDL = creatorMarketIdl as any;

export function getCreatorMarketProgram(connection: Connection, wallet: WalletContextState) {
  if (!wallet.publicKey) throw new Error("Wallet not connected");
  const provider = new AnchorProvider(
    connection,
    { publicKey: wallet.publicKey, signTransaction: wallet.signTransaction!.bind(wallet), signAllTransactions: wallet.signAllTransactions?.bind(wallet) },
    { commitment: "confirmed" }
  );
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

  const program = getCreatorMarketProgram(connection, wallet);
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
