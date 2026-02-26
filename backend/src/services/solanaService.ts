import {
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { AnchorProvider, Program, BN } from "@coral-xyz/anchor";
import {
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { getAdminKeypair, getProvider } from "../config/solana";

function getTokenFactoryProgram(provider: AnchorProvider): Program {
  // Path: backend/src/services → ../../../target/idl
  const idl = require("../../../target/idl/token_factory.json");
  return new Program(idl, provider);
}

export function getCreatorMarketProgram(provider: AnchorProvider): Program {
  const idl = require("../../../target/idl/creator_market.json");
  return new Program(idl, provider);
}

function getDividendDistributorProgram(provider: AnchorProvider): Program {
  const idl = require("../../../target/idl/dividend_distributor.json");
  return new Program(idl, provider);
}

export async function createCreatorToken(
  creatorWalletAddress: string,
  handle: string,
  symbol: string,
  offeredPct: number
): Promise<{ mint: string; creatorProfile: string }> {
  const provider = getProvider();
  const program = getTokenFactoryProgram(provider);
  const admin = getAdminKeypair();
  const creatorWallet = new PublicKey(creatorWalletAddress);
  const platformTreasury = new PublicKey(
    process.env.PLATFORM_TREASURY_WALLET!
  );

  const [mintPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("mint"), creatorWallet.toBuffer()],
    program.programId
  );

  const [creatorProfilePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("creator_profile"), creatorWallet.toBuffer()],
    program.programId
  );

  const creatorTreasury = getAssociatedTokenAddressSync(
    mintPda,
    creatorWallet,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  // Instruction args per IDL: handle, symbol, uri, offered_pct (u8)
  const tx = await program.methods
    .createCreatorToken(
      handle,
      symbol,
      "", // uri — metadata URI (optional placeholder)
      offeredPct
    )
    .accounts({
      admin: admin.publicKey,
      creatorWallet,
      mint: mintPda,
      platformTreasury,
      creatorTreasury,
      creatorProfile: creatorProfilePda,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .rpc();

  console.log(`[Solana] createCreatorToken TX: ${tx}`);

  return {
    mint: mintPda.toBase58(),
    creatorProfile: creatorProfilePda.toBase58(),
  };
}

export async function setIpoPrice(
  creatorWalletAddress: string,
  priceLamports: bigint
): Promise<string> {
  const provider = getProvider();
  const program = getTokenFactoryProgram(provider);
  const admin = getAdminKeypair();
  const creatorWallet = new PublicKey(creatorWalletAddress);

  const [creatorProfilePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("creator_profile"), creatorWallet.toBuffer()],
    program.programId
  );

  const tx = await program.methods
    .setIpoPrice(new BN(priceLamports.toString()))
    .accounts({
      admin: admin.publicKey,
      creatorProfile: creatorProfilePda,
    })
    .rpc();

  console.log(`[Solana] setIpoPrice TX: ${tx}`);
  return tx;
}

export async function launchIpo(
  creatorWalletAddress: string,
  startTs: number,
  endTs: number
): Promise<{ poolStatePda: string; tx: string }> {
  const provider = getProvider();
  const marketProgram = getCreatorMarketProgram(provider);
  const tokenProgram = getTokenFactoryProgram(provider);
  const admin = getAdminKeypair();
  const creatorWallet = new PublicKey(creatorWalletAddress);

  const [mintPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("mint"), creatorWallet.toBuffer()],
    tokenProgram.programId
  );

  const [creatorProfilePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("creator_profile"), creatorWallet.toBuffer()],
    tokenProgram.programId
  );

  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state"), mintPda.toBuffer()],
    marketProgram.programId
  );

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global")],
    marketProgram.programId
  );

  // pool_vault = ATA(mint, pool_state_pda) per creator-market initialize_creator
  const poolVault = getAssociatedTokenAddressSync(
    mintPda,
    poolStatePda,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  const ix1 = await marketProgram.methods
    .initializeCreator(new BN(startTs), new BN(endTs))
    .accounts({
      admin: admin.publicKey,
      globalConfig: globalConfigPda,
      creatorProfile: creatorProfilePda,
      mint: mintPda,
      poolState: poolStatePda,
      poolVault,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const ix2 = await tokenProgram.methods
    .mintOfferedShares()
    .accounts({
      admin: admin.publicKey,
      creatorProfile: creatorProfilePda,
      mint: mintPda,
      destination: poolVault,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
    })
    .instruction();

  const tx = new Transaction().add(ix1, ix2);
  const sig = await provider.sendAndConfirm(tx);

  console.log(`[Solana] launchIpo TX: ${sig}`);

  return {
    poolStatePda: poolStatePda.toBase58(),
    tx: sig,
  };
}
