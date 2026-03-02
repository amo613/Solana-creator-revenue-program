import * as anchor from "@coral-xyz/anchor";
import { Program, MethodsBuilder } from "@coral-xyz/anchor";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  LAMPORTS_PER_SOL,
  SYSVAR_RENT_PUBKEY,
  Connection,
  ComputeBudgetProgram,
  Transaction,
  sendAndConfirmTransaction,
  TransactionSignature,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  getAssociatedTokenAddressSync,
  getAccount,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  createInitializeMint2Instruction,
  createAssociatedTokenAccountInstruction,
  createMintToInstruction,
  MINT_SIZE,
  getMinimumBalanceForRentExemptMint,
} from "@solana/spl-token";
import BN from "bn.js";
import { keccak256 } from "js-sha3";
import { MerkleTree } from "merkletreejs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const marketIdl = JSON.parse(
  readFileSync(join(__dirname, "..", "target", "idl", "creator_market.json"), "utf-8"),
);
const tokenFactoryIdl = JSON.parse(
  readFileSync(join(__dirname, "..", "target", "idl", "token_factory.json"), "utf-8"),
);
const dividendIdl = JSON.parse(
  readFileSync(join(__dirname, "..", "target", "idl", "dividend_distributor.json"), "utf-8"),
);

const GLOBAL_SEED = Buffer.from("global");
const POOL_STATE_SEED = Buffer.from("pool_state");
const CREATOR_PROFILE_SEED = Buffer.from("creator_profile");
const MINT_SEED = Buffer.from("mint");

const RAYDIUM_CPMM_PROGRAM_ID = new PublicKey("CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW");
const RAYDIUM_AMM_CONFIG = new PublicKey("9zSzfkYy6awexsHvmggeH36pfVUdDGyCcwmjT3AQPBj6");
const RAYDIUM_FEE_RECEIVER = new PublicKey("G11FKBRaAkHAKuLCgLM6K6NUc9rTjPAznRCjZifrTQe2");

function deriveRaydiumPdas(ammConfig: PublicKey, token0Mint: PublicKey, token1Mint: PublicKey) {
  const [authority] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault_and_lp_mint_auth_seed")], RAYDIUM_CPMM_PROGRAM_ID);
  const [poolState] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool"), ammConfig.toBuffer(), token0Mint.toBuffer(), token1Mint.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID);
  const [lpMint] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_lp_mint"), poolState.toBuffer()], RAYDIUM_CPMM_PROGRAM_ID);
  const [token0Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_vault"), poolState.toBuffer(), token0Mint.toBuffer()], RAYDIUM_CPMM_PROGRAM_ID);
  const [token1Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_vault"), poolState.toBuffer(), token1Mint.toBuffer()], RAYDIUM_CPMM_PROGRAM_ID);
  const [observationState] = PublicKey.findProgramAddressSync(
    [Buffer.from("observation"), poolState.toBuffer()], RAYDIUM_CPMM_PROGRAM_ID);
  return { authority, poolState, lpMint, token0Vault, token1Vault, observationState };
}

const PRIORITY_FEE_IX = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 });

async function confirmWithRetry(
  connection: Connection,
  signature: string,
  maxRetries = 90,
  intervalMs = 3000,
): Promise<void> {
  for (let i = 0; i < maxRetries; i++) {
    const status = await connection.getSignatureStatus(signature);
    const value = status?.value;
    if (value?.err) throw new Error(`Transaction failed: ${JSON.stringify(value.err)}`);
    if (value?.confirmationStatus === "processed" || value?.confirmationStatus === "confirmed" || value?.confirmationStatus === "finalized") return;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Transaction ${signature} not confirmed after ${maxRetries * intervalMs / 1000}s`);
}

async function sendRpc(
  builder: any,
  connection: Connection,
  label: string,
  signers?: Keypair[],
): Promise<string> {
  try {
    const withPriority = builder.preInstructions([PRIORITY_FEE_IX]);
    const opts: any = { commitment: "confirmed" };
    if (signers?.length) opts.signers = signers;
    const sig = await withPriority.rpc(opts);
    console.log(`  TX: ${sig}`);
    console.log(`  https://explorer.solana.com/tx/${sig}?cluster=devnet`);
    return sig;
  } catch (err: any) {
    if (err?.signature && err.message?.includes("not confirmed")) {
      console.log(`  ${label}: timeout, polling...`);
      await confirmWithRetry(connection, err.signature);
      console.log(`  ${label} confirmed: ${err.signature}`);
      return err.signature;
    }
    throw err;
  }
}

async function sendTxWithRetry(
  provider: anchor.AnchorProvider,
  connection: Connection,
  tx: Transaction,
  signers: Keypair[],
  label: string,
): Promise<string> {
  try {
    const sig = await provider.sendAndConfirm(tx, signers);
    console.log(`  ${label} TX: ${sig}`);
    return sig;
  } catch (err: any) {
    if (err?.signature && err.message?.includes("not confirmed")) {
      console.log(`  ${label}: timeout, polling...`);
      await confirmWithRetry(connection, err.signature);
      console.log(`  ${label} confirmed: ${err.signature}`);
      return err.signature;
    }
    throw err;
  }
}

async function main() {
  const connection = new Connection("https://solana-devnet.g.alchemy.com/v2/1dIpSNlkZhseMZozhg6xe", "confirmed");
  const wallet = anchor.Wallet.local();
  const provider = new anchor.AnchorProvider(connection, wallet, { commitment: "confirmed" });
  anchor.setProvider(provider);

  const marketProgram = new Program(marketIdl as any, provider);
  const tokenProgram = new Program(tokenFactoryIdl as any, provider);
  const dividendProgramId = new PublicKey("8t5iv74Uq9wRkFuEkC5tPrGkisRH4gYUqjEUbr9zxkYU");
  const dividendProgram = new Program(dividendIdl as any, provider);
  const admin = wallet;

  console.log("========================================");
  console.log("  DEVNET E2E TEST — Creator Economy");
  console.log("========================================");
  console.log(`Admin wallet: ${admin.publicKey.toString()}`);
  console.log(`Balance: ${(await connection.getBalance(admin.publicKey)) / LAMPORTS_PER_SOL} SOL`);
  console.log(`Token Factory:  ${tokenProgram.programId.toString()}`);
  console.log(`Creator Market: ${marketProgram.programId.toString()}`);
  console.log(`Dividend Distributor: ${dividendProgramId.toString()}`);
  console.log("");

  // --- Generate fresh keypairs for each run ---
  const creatorWallet = Keypair.generate();
  const platformTreasury = Keypair.generate();
  const buyer1 = Keypair.generate();

  console.log(`Creator wallet: ${creatorWallet.publicKey.toString()}`);
  console.log(`Buyer1 wallet:  ${buyer1.publicKey.toString()}`);
  console.log("");

  // --- Derive PDAs ---
  const [globalConfigPda] = PublicKey.findProgramAddressSync([GLOBAL_SEED], marketProgram.programId);
  const [tfConfigPda] = PublicKey.findProgramAddressSync([Buffer.from("tf_config")], tokenProgram.programId);
  const [ddConfigPda] = PublicKey.findProgramAddressSync([Buffer.from("dd_config")], dividendProgramId);
  const [creatorProfilePda] = PublicKey.findProgramAddressSync(
    [CREATOR_PROFILE_SEED, creatorWallet.publicKey.toBuffer()], tokenProgram.programId);
  const [mintPda] = PublicKey.findProgramAddressSync(
    [MINT_SEED, creatorWallet.publicKey.toBuffer()], tokenProgram.programId);
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [POOL_STATE_SEED, mintPda.toBuffer()], marketProgram.programId);
  const poolVaultAta = getAssociatedTokenAddressSync(mintPda, poolStatePda, true, TOKEN_2022_PROGRAM_ID);

  // --- Fund accounts ---
  console.log("Step 0: Funding test accounts...");
  const fundTx = new anchor.web3.Transaction()
    .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: buyer1.publicKey, lamports: 0.5 * LAMPORTS_PER_SOL }))
    .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: platformTreasury.publicKey, lamports: 0.01 * LAMPORTS_PER_SOL }))
    .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: creatorWallet.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL }));
  await sendTxWithRetry(provider, connection, fundTx, [], "fund");

  // --- Step 1: Initialize Global Config ---
  console.log("\nStep 1: Initialize Global Config...");
  let actualPlatformTreasury = platformTreasury.publicKey;
  const existingGlobal = await connection.getAccountInfo(globalConfigPda);
  if (existingGlobal) {
    console.log("  GlobalConfig already exists, reading...");
    const globalConfig = await marketProgram.account.globalConfig.fetch(globalConfigPda);
    actualPlatformTreasury = globalConfig.platformTreasury;
    console.log(`  platform_treasury: ${actualPlatformTreasury.toString()}`);
  } else {
    await sendRpc(
      marketProgram.methods
        .initializeGlobal(new BN(100), new BN(500_000_000))
        .accounts({
          admin: admin.publicKey,
          platformTreasury: actualPlatformTreasury,
          globalConfig: globalConfigPda,
          systemProgram: SystemProgram.programId,
        }),
      connection,
      "initializeGlobal",
    );
  }

  // --- Step 2: Create Creator Token ---
  console.log("\nStep 2: Create Creator Token (SPL Token-2022 with extensions)...");
  const creatorTreasuryAta = getAssociatedTokenAddressSync(
    mintPda, creatorWallet.publicKey, true, TOKEN_2022_PROGRAM_ID);
  await sendRpc(
    tokenProgram.methods
      .createCreatorToken("devnetcreator", "DVNT", "https://example.com/meta", 5)
      .accounts({
        admin: admin.publicKey,
        config: tfConfigPda,
        creatorWallet: creatorWallet.publicKey,
        platformTreasury: actualPlatformTreasury,
        mint: mintPda,
        creatorTreasury: creatorTreasuryAta,
        creatorProfile: creatorProfilePda,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      }),
    connection,
    "createCreatorToken",
  );
  console.log(`  Token Mint: ${mintPda.toString()}`);

  // --- Step 3: Set IPO Price ---
  console.log("\nStep 3: Set IPO Price (1 lamport/share for testing)...");
  await sendRpc(
    tokenProgram.methods
      .setIpoPrice(new BN(1))
      .accounts({ admin: admin.publicKey, config: tfConfigPda, creatorProfile: creatorProfilePda }),
    connection,
    "setIpoPrice",
  );

  // --- Step 4: Initialize Creator Market (IPO) ---
  console.log("\nStep 4: Initialize Creator Market (Presale window: 30s)...");
  const slot = await connection.getSlot();
  const clusterTime = await connection.getBlockTime(slot);
  if (!clusterTime) throw new Error("Could not fetch cluster block time");
  const now = clusterTime;
  await sendRpc(
    marketProgram.methods
      .initializeCreator(new BN(now - 60), new BN(now + 30))
      .accounts({
        admin: admin.publicKey,
        globalConfig: globalConfigPda,
        creatorProfile: creatorProfilePda,
        mint: mintPda,
        poolState: poolStatePda,
        poolVault: poolVaultAta,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      }),
    connection,
    "initializeCreator",
  );
  console.log(`  Pool State PDA: ${poolStatePda.toString()}`);

  // --- Step 5: Mint shares into pool vault ---
  console.log("\nStep 5: Mint offered shares into pool vault...");
  await sendRpc(
    tokenProgram.methods
      .mintOfferedShares()
      .accounts({
        admin: admin.publicKey,
        config: tfConfigPda,
        creatorProfile: creatorProfilePda,
        mint: mintPda,
        destination: poolVaultAta,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      }),
    connection,
    "mintOfferedShares",
  );
  const vault = await getAccount(connection, poolVaultAta, undefined, TOKEN_2022_PROGRAM_ID);
  console.log(`  Pool Vault Balance: ${vault.amount} shares`);

  // --- Step 6: Buyer purchases shares ---
  console.log("\nStep 6: Buyer1 purchases 25M shares (partial buy)...");
  const buyer1TokenAta = getAssociatedTokenAddressSync(mintPda, buyer1.publicKey, false, TOKEN_2022_PROGRAM_ID);
  await sendRpc(
    marketProgram.methods
      .buyPresale(new BN(25_000_000))
      .accounts({
        buyer: buyer1.publicKey,
        globalConfig: globalConfigPda,
        poolState: poolStatePda,
        mint: mintPda,
        poolVault: poolVaultAta,
        buyerTokenAccount: buyer1TokenAta,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([buyer1]),
    connection,
    "buyPresale",
    [buyer1],
  );
  console.log(`  Buyer1: ${buyer1.publicKey.toString()}`);

  // --- Step 7: Wait for presale expiry + end presale ---
  const presaleEndTs = now + 30;
  console.log(`\nStep 7: Waiting for cluster time to pass presale_end_ts (${presaleEndTs})...`);
  for (let attempt = 0; attempt < 120; attempt++) {
    const currentSlot = await connection.getSlot();
    const currentClusterTime = await connection.getBlockTime(currentSlot);
    if (currentClusterTime && currentClusterTime > presaleEndTs) {
      console.log(`  Cluster time ${currentClusterTime} > presale_end ${presaleEndTs}. OK`);
      break;
    }
    if (attempt % 5 === 0) console.log(`  [${attempt}] cluster=${currentClusterTime}, end=${presaleEndTs}`);
    await new Promise(r => setTimeout(r, 5000));
  }

  const creatorBalBefore = await connection.getBalance(creatorWallet.publicKey);
  const tx7 = await sendRpc(
    marketProgram.methods
      .endPresale()
      .accounts({
        caller: admin.publicKey,
        globalConfig: globalConfigPda,
        platformTreasury: actualPlatformTreasury,
        creatorWallet: creatorWallet.publicKey,
        poolState: poolStatePda,
        systemProgram: SystemProgram.programId,
      }),
    connection,
    "endPresale",
  );
  const creatorBalAfter = await connection.getBalance(creatorWallet.publicKey);
  console.log(`  Creator received: ${creatorBalAfter - creatorBalBefore} lamports`);

  const pool = await marketProgram.account.poolState.fetch(poolStatePda);
  console.log(`  Presale complete: ${pool.presaleComplete}`);
  console.log(`  Shares sold: ${pool.presaleSharesSold.toNumber()}`);
  console.log(`  SOL raised: ${pool.presaleSolRaised.toNumber()} lamports`);

  // --- Step 8: Raydium CPMM Migration ---
  console.log("\nStep 8: Raydium CPMM Migration...");
  const creatorMintKey = mintPda;
  const creatorIsToken0 = creatorMintKey.toBuffer().compare(NATIVE_MINT.toBuffer()) < 0;
  const token0Mint = creatorIsToken0 ? creatorMintKey : NATIVE_MINT;
  const token1Mint = creatorIsToken0 ? NATIVE_MINT : creatorMintKey;
  const raydiumPdas = deriveRaydiumPdas(RAYDIUM_AMM_CONFIG, token0Mint, token1Mint);

  const payerCreatorToken = getAssociatedTokenAddressSync(creatorMintKey, admin.publicKey, false, TOKEN_2022_PROGRAM_ID);
  const payerWsolAccount = getAssociatedTokenAddressSync(NATIVE_MINT, admin.publicKey, false, TOKEN_PROGRAM_ID);
  const creatorToken0 = creatorIsToken0 ? payerCreatorToken : payerWsolAccount;
  const creatorToken1 = creatorIsToken0 ? payerWsolAccount : payerCreatorToken;
  const creatorLpToken = getAssociatedTokenAddressSync(raydiumPdas.lpMint, admin.publicKey, false, TOKEN_PROGRAM_ID);
  const token0Program = creatorIsToken0 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const token1Program = creatorIsToken0 ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID;

  console.log(`  Token order: token_0=${creatorIsToken0 ? 'CREATOR' : 'WSOL'}, token_1=${creatorIsToken0 ? 'WSOL' : 'CREATOR'}`);
  console.log(`  Raydium Pool State: ${raydiumPdas.poolState.toString()}`);

  try {
    const migrateSig = await marketProgram.methods
      .migrateToRaydium(new BN(0.1 * LAMPORTS_PER_SOL), new BN(0))
      .preInstructions([PRIORITY_FEE_IX, ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 })])
      .accounts({
        payer: admin.publicKey,
        globalConfig: globalConfigPda,
        poolState: poolStatePda,
        creatorMint: creatorMintKey,
        wsolMint: NATIVE_MINT,
        poolTokenAccount: poolVaultAta,
        payerCreatorToken,
        payerWsolAccount,
        raydiumProgram: RAYDIUM_CPMM_PROGRAM_ID,
        ammConfig: RAYDIUM_AMM_CONFIG,
        raydiumAuthority: raydiumPdas.authority,
        raydiumPoolState: raydiumPdas.poolState,
        token0Mint, token1Mint,
        lpMint: raydiumPdas.lpMint,
        creatorToken0, creatorToken1, creatorLpToken,
        token0Vault: raydiumPdas.token0Vault,
        token1Vault: raydiumPdas.token1Vault,
        createPoolFee: RAYDIUM_FEE_RECEIVER,
        observationState: raydiumPdas.observationState,
        tokenProgram: TOKEN_PROGRAM_ID,
        token0Program, token1Program,
        token2022Program: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .rpc({ commitment: "confirmed" });
    console.log(`  TX: ${migrateSig}`);
    console.log(`  https://explorer.solana.com/tx/${migrateSig}?cluster=devnet`);
  } catch (err: any) {
    if (err?.signature && err.message?.includes("not confirmed")) {
      console.log(`  migrateToRaydium: timeout, polling...`);
      await confirmWithRetry(connection, err.signature);
      console.log(`  confirmed: ${err.signature}`);
    } else {
      throw err;
    }
  }

  const poolAfter = await marketProgram.account.poolState.fetch(poolStatePda);
  console.log(`  Migrated to Raydium: ${poolAfter.migratedToRaydium}`);
  console.log(`  Raydium Pool ID: ${poolAfter.raydiumPoolId?.toString()}`);

  if (!poolAfter.migratedToRaydium) {
    throw new Error("Migration verification failed: migratedToRaydium is false");
  }
  if (!poolAfter.raydiumPoolId) {
    throw new Error("Migration verification failed: raydiumPoolId is null");
  }
  console.log("  Migration verified successfully");

  // ========== Phase 3: Dividend Distributor ==========
  const round = 1;
  const year = 2025;
  const payoutAmountAtomic = 1000; // 0.001 USDC (6 decimals)

  // --- Step 9: Create test USDC mint and mint to creator ---
  console.log("\nStep 9: Create test USDC mint and mint to creator...");
  const testUsdcMintKeypair = Keypair.generate();
  const testUsdcMint = testUsdcMintKeypair.publicKey;
  const mintRent = await getMinimumBalanceForRentExemptMint(connection);
  const createMintTx = new anchor.web3.Transaction()
    .add(
      SystemProgram.createAccount({
        fromPubkey: admin.publicKey,
        newAccountPubkey: testUsdcMint,
        space: MINT_SIZE,
        lamports: mintRent,
        programId: TOKEN_PROGRAM_ID,
      }),
      createInitializeMint2Instruction(testUsdcMint, 6, admin.publicKey, null, TOKEN_PROGRAM_ID),
    );
  await sendTxWithRetry(provider, connection, createMintTx, [testUsdcMintKeypair], "createUsdcMint");

  const creatorUsdcAta = getAssociatedTokenAddressSync(testUsdcMint, creatorWallet.publicKey, false, TOKEN_PROGRAM_ID);
  const createCreatorUsdcAtaTx = new anchor.web3.Transaction().add(
    createAssociatedTokenAccountInstruction(
      admin.publicKey,
      creatorUsdcAta,
      creatorWallet.publicKey,
      testUsdcMint,
    ),
  );
  await sendTxWithRetry(provider, connection, createCreatorUsdcAtaTx, [], "createCreatorUsdcAta");
  const mintToCreatorTx = new anchor.web3.Transaction().add(
    createMintToInstruction(
      testUsdcMint,
      creatorUsdcAta,
      admin.publicKey,
      payoutAmountAtomic * 2,
      [],
      TOKEN_PROGRAM_ID,
    ),
  );
  await sendTxWithRetry(provider, connection, mintToCreatorTx, [], "mintUsdcToCreator");
  console.log(`  Test USDC Mint: ${testUsdcMint.toString()}`);
  console.log(`  Creator USDC ATA: ${creatorUsdcAta.toString()}`);

  // --- Build Merkle tree (must match on-chain leaf: keccak256(wallet || amount_le)) ---
  const hashFn = (data: Buffer): Buffer => Buffer.from(keccak256(data), "hex");
  function createLeaf(wallet: PublicKey, amount: number): Buffer {
    const walletBuf = wallet.toBuffer();
    const amountBuf = Buffer.alloc(8);
    amountBuf.writeBigUInt64LE(BigInt(amount));
    const combined = Buffer.concat([walletBuf, amountBuf]);
    return hashFn(combined);
  }
  const leaves = [createLeaf(buyer1.publicKey, payoutAmountAtomic)];
  const merkleTree = new MerkleTree(
    leaves,
    hashFn,
    { sortPairs: true },
  );
  const merkleRoot = Buffer.from(merkleTree.getRoot());
  const proofForBuyer1 = merkleTree.getProof(leaves[0]).map((p) => p.data as Buffer);

  // --- Step 10: New dividend distributor ---
  console.log("\nStep 10: New dividend distributor (Q1 2025)...");
  const yearBuf = Buffer.alloc(2);
  yearBuf.writeUInt16LE(year);
  const [distributorPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("dividend_distributor"), mintPda.toBuffer(), Buffer.from([round]), yearBuf],
    dividendProgramId,
  );
  const vaultUsdcAta = getAssociatedTokenAddressSync(testUsdcMint, distributorPda, true, TOKEN_PROGRAM_ID);

  await sendRpc(
    dividendProgram.methods
      .newDistributor(
        Array.from(merkleRoot),
        new BN(payoutAmountAtomic),
        new BN(1),
        round,
        year,
        new BN(now - 86400 * 90),
        new BN(now),
        new BN(10000),
        10,
      )
      .accounts({
        admin: admin.publicKey,
        config: ddConfigPda,
        creatorWallet: creatorWallet.publicKey,
        creatorMint: mintPda,
        usdcMint: testUsdcMint,
        distributor: distributorPda,
        systemProgram: SystemProgram.programId,
      }),
    connection,
    "newDistributor",
  );
  console.log(`  Distributor PDA: ${distributorPda.toString()}`);

  // Create vault ATA (owner = distributor PDA) so creator can fund it
  const createVaultTx = new anchor.web3.Transaction().add(
    createAssociatedTokenAccountInstruction(
      admin.publicKey,
      vaultUsdcAta,
      distributorPda,
      testUsdcMint,
    ),
  );
  await sendTxWithRetry(provider, connection, createVaultTx, [], "createVaultAta");
  console.log(`  Vault USDC ATA created: ${vaultUsdcAta.toString()}`);

  // --- Step 11: Creator funds distributor ---
  console.log("\nStep 11: Creator funds distributor...");
  await sendRpc(
    dividendProgram.methods
      .fundDistributor()
      .accounts({
        creator: creatorWallet.publicKey,
        distributor: distributorPda,
        creatorUsdcAta,
        vaultUsdcAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([creatorWallet]),
    connection,
    "fundDistributor",
    [creatorWallet],
  );

  // --- Step 12: Buyer1 claims dividend ---
  console.log("\nStep 12: Buyer1 claims dividend...");
  const buyer1UsdcAta = await getOrCreateAssociatedTokenAccount(
    connection,
    admin.payer,
    testUsdcMint,
    buyer1.publicKey,
    false,
    "confirmed",
  );
  await sendRpc(
    dividendProgram.methods
      .claim(new BN(payoutAmountAtomic), proofForBuyer1.map((p) => Array.from(p)))
      .accounts({
        claimant: buyer1.publicKey,
        distributor: distributorPda,
        claimStatus: PublicKey.findProgramAddressSync(
          [Buffer.from("claim_status"), distributorPda.toBuffer(), buyer1.publicKey.toBuffer()],
          dividendProgramId,
        )[0],
        from: vaultUsdcAta,
        to: buyer1UsdcAta.address,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([buyer1]),
    connection,
    "claimDividend",
    [buyer1],
  );

  const claimStatusAccount = await dividendProgram.account.claimStatus.fetch(
    PublicKey.findProgramAddressSync(
      [Buffer.from("claim_status"), distributorPda.toBuffer(), buyer1.publicKey.toBuffer()],
      dividendProgramId,
    )[0],
  );
  if (!claimStatusAccount.isClaimed || claimStatusAccount.amount.toNumber() !== payoutAmountAtomic) {
    throw new Error("Phase 3 claim verification failed");
  }
  console.log(`  Claimed amount: ${claimStatusAccount.amount.toNumber()} atomic USDC`);

  // --- Summary ---
  console.log("\n========================================");
  console.log("  E2E TEST COMPLETE — ALL STEPS PASSED (Phases 1–3)");
  console.log("========================================");
  console.log(`Token Mint:        ${mintPda.toString()}`);
  console.log(`Pool State:        ${poolStatePda.toString()}`);
  console.log(`Raydium Pool:      ${poolAfter.raydiumPoolId?.toString()}`);
  console.log(`Creator Profile:   ${creatorProfilePda.toString()}`);
  console.log(`Dividend Distributor: ${distributorPda.toString()}`);
  console.log(`Shares Sold:       ${poolAfter.presaleSharesSold.toNumber()}`);
  console.log(`SOL Raised:        ${poolAfter.presaleSolRaised.toNumber()} lamports`);
  console.log("");
  console.log("Solscan Links:");
  console.log(`  Token: https://solscan.io/token/${mintPda.toString()}?cluster=devnet`);
  console.log(`  Pool:  https://solscan.io/account/${poolStatePda.toString()}?cluster=devnet`);
  console.log(`  Raydium: https://solscan.io/account/${poolAfter.raydiumPoolId?.toString()}?cluster=devnet`);
  console.log(`  Dividend Distributor: https://solscan.io/account/${distributorPda.toString()}?cluster=devnet`);
  console.log(`  Balance: ${(await connection.getBalance(admin.publicKey)) / LAMPORTS_PER_SOL} SOL remaining`);
}

main().catch(err => {
  console.error("\n  E2E TEST FAILED:");
  console.error(err);
  process.exit(1);
});
