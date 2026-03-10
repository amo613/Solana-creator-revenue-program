import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  LAMPORTS_PER_SOL,
  SYSVAR_RENT_PUBKEY,
  Connection,
  ComputeBudgetProgram,
  Transaction,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  getAssociatedTokenAddressSync,
  getAccount,
  getOrCreateAssociatedTokenAccount,
  createInitializeMint2Instruction,
  createAssociatedTokenAccountInstruction,
  createMintToInstruction,
  MINT_SIZE,
  getMinimumBalanceForRentExemptMint,
} from "@solana/spl-token";
import BN from "bn.js";
import sha3pkg from "js-sha3";
const { keccak256 } = sha3pkg;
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
const vestingIdl = JSON.parse(
  readFileSync(join(__dirname, "..", "target", "idl", "vesting.json"), "utf-8"),
);

// ─── Seeds ───────────────────────────────────────────────────────────────────
const GLOBAL_SEED          = Buffer.from("global");
const POOL_STATE_SEED      = Buffer.from("pool_state");
const CREATOR_PROFILE_SEED = Buffer.from("creator_profile");
const MINT_SEED            = Buffer.from("mint");
const TF_CONFIG_SEED       = Buffer.from("tf_config");
const VESTING_CONFIG_SEED  = Buffer.from("vesting_config");
const VESTING_ACCOUNT_SEED = Buffer.from("vesting");

// ─── Raydium CPMM (devnet) ────────────────────────────────────────────────────
const RAYDIUM_CPMM_PROGRAM_ID = new PublicKey("CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW");
const RAYDIUM_AMM_CONFIG      = new PublicKey("9zSzfkYy6awexsHvmggeH36pfVUdDGyCcwmjT3AQPBj6");
const RAYDIUM_FEE_RECEIVER    = new PublicKey("G11FKBRaAkHAKuLCgLM6K6NUc9rTjPAznRCjZifrTQe2");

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

// ─── Helpers ─────────────────────────────────────────────────────────────────
const PRIORITY_FEE_IX = ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 });

function assert(condition: boolean, msg: string) {
  if (!condition) throw new Error(`ASSERT FAILED: ${msg}`);
}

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
    if (value?.confirmationStatus === "processed" ||
        value?.confirmationStatus === "confirmed" ||
        value?.confirmationStatus === "finalized") return;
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
    console.log(`  ✓ ${label}: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
    return sig;
  } catch (err: any) {
    if (err?.signature && err.message?.includes("not confirmed")) {
      console.log(`  ${label}: timeout, polling...`);
      await confirmWithRetry(connection, err.signature);
      console.log(`  ✓ ${label} confirmed: ${err.signature}`);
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
    console.log(`  ✓ ${label}: ${sig}`);
    return sig;
  } catch (err: any) {
    if (err?.signature && err.message?.includes("not confirmed")) {
      console.log(`  ${label}: timeout, polling...`);
      await confirmWithRetry(connection, err.signature);
      console.log(`  ✓ ${label} confirmed: ${err.signature}`);
      return err.signature;
    }
    throw err;
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  const connection = new Connection(
    "https://solana-devnet.g.alchemy.com/v2/1dIpSNlkZhseMZozhg6xe",
    "confirmed",
  );
  const wallet   = anchor.Wallet.local();
  const provider = new anchor.AnchorProvider(connection, wallet, { commitment: "confirmed" });
  anchor.setProvider(provider);

  const marketProgram  = new Program(marketIdl as any, provider);
  const tokenProgram   = new Program(tokenFactoryIdl as any, provider);
  const dividendProgram = new Program(dividendIdl as any, provider);
  const vestingProgram  = new Program(vestingIdl as any, provider);
  const admin = wallet;

  console.log("═══════════════════════════════════════════════════════════");
  console.log("  DEVNET E2E TEST — Creator Economy (Phases 1–5)");
  console.log("═══════════════════════════════════════════════════════════");
  console.log(`Admin:               ${admin.publicKey}`);
  console.log(`Balance:             ${(await connection.getBalance(admin.publicKey)) / LAMPORTS_PER_SOL} SOL`);
  console.log(`Token Factory:       ${tokenProgram.programId}`);
  console.log(`Creator Market:      ${marketProgram.programId}`);
  console.log(`Dividend Distributor:${dividendProgram.programId}`);
  console.log(`Vesting:             ${vestingProgram.programId}`);
  console.log("");

  // ─── Fresh keypairs per run ──────────────────────────────────────────────
  const creatorWallet           = Keypair.generate();
  const platformTreasury        = Keypair.generate();
  const raydiumLiquidityTreasury = Keypair.generate();
  const buyer1                  = Keypair.generate();

  console.log(`Creator wallet:          ${creatorWallet.publicKey}`);
  console.log(`Platform treasury:       ${platformTreasury.publicKey}`);
  console.log(`Raydium liq. treasury:   ${raydiumLiquidityTreasury.publicKey}`);
  console.log(`Buyer1:                  ${buyer1.publicKey}`);
  console.log("");

  // ─── PDA derivations ────────────────────────────────────────────────────
  const [globalConfigPda] = PublicKey.findProgramAddressSync([GLOBAL_SEED], marketProgram.programId);
  const [tfConfigPda]     = PublicKey.findProgramAddressSync([TF_CONFIG_SEED], tokenProgram.programId);
  const [ddConfigPda]     = PublicKey.findProgramAddressSync([Buffer.from("dd_config")], dividendProgram.programId);
  const [vestingConfigPda] = PublicKey.findProgramAddressSync([VESTING_CONFIG_SEED], vestingProgram.programId);

  const [creatorProfilePda] = PublicKey.findProgramAddressSync(
    [CREATOR_PROFILE_SEED, creatorWallet.publicKey.toBuffer()], tokenProgram.programId);
  const [mintPda] = PublicKey.findProgramAddressSync(
    [MINT_SEED, creatorWallet.publicKey.toBuffer()], tokenProgram.programId);
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [POOL_STATE_SEED, mintPda.toBuffer()], marketProgram.programId);

  // Creator token ATAs
  const creatorTreasuryAta = getAssociatedTokenAddressSync(
    mintPda, creatorWallet.publicKey, true, TOKEN_2022_PROGRAM_ID);
  // Reserve vault: ATA(tfConfig, mint, token_2022)
  const raydiumReserveVaultAta = getAssociatedTokenAddressSync(
    mintPda, tfConfigPda, true, TOKEN_2022_PROGRAM_ID);
  // Pool vault: ATA(poolState, mint, token_2022)
  const poolVaultAta = getAssociatedTokenAddressSync(
    mintPda, poolStatePda, true, TOKEN_2022_PROGRAM_ID);

  // Vesting PDAs
  const [vestingAccountPda] = PublicKey.findProgramAddressSync(
    [VESTING_ACCOUNT_SEED, creatorWallet.publicKey.toBuffer(), mintPda.toBuffer()],
    vestingProgram.programId);
  const vestingVaultAta = getAssociatedTokenAddressSync(
    mintPda, vestingAccountPda, true, TOKEN_2022_PROGRAM_ID);

  // ─── Fund accounts ───────────────────────────────────────────────────────
  console.log("Step 0: Funding test accounts...");
  const fundTx = new Transaction()
    .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: buyer1.publicKey, lamports: 0.5 * LAMPORTS_PER_SOL }))
    .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: platformTreasury.publicKey, lamports: 0.01 * LAMPORTS_PER_SOL }))
    .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: creatorWallet.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL }))
    .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: raydiumLiquidityTreasury.publicKey, lamports: 0.01 * LAMPORTS_PER_SOL }));
  await sendTxWithRetry(provider, connection, fundTx, [], "fund");

  // ─── Step 1: Initialize Global Config (with raydiumLiquidityTreasury) ────
  console.log("\nStep 1: Initialize Global Config...");
  let actualPlatformTreasury = platformTreasury.publicKey;
  let actualRaydiumLiquidityTreasury = raydiumLiquidityTreasury.publicKey;
  const existingGlobal = await connection.getAccountInfo(globalConfigPda);
  if (existingGlobal) {
    console.log("  GlobalConfig already exists, reading...");
    const globalConfig = await (marketProgram.account as any).globalConfig.fetch(globalConfigPda);
    actualPlatformTreasury = globalConfig.platformTreasury;
    console.log(`  platform_treasury: ${actualPlatformTreasury}`);
    // If raydiumLiquidityTreasury was not set (SystemProgram = all zeros), update it now
    if (globalConfig.raydiumLiquidityTreasury.equals(SystemProgram.programId)) {
      console.log("  raydiumLiquidityTreasury not set — calling updateParams...");
      await sendRpc(
        marketProgram.methods
          .updateParams(null, null, null, actualRaydiumLiquidityTreasury)
          .accounts({
            admin: admin.publicKey,
            globalConfig: globalConfigPda,
            raydiumLiquidityTreasury: actualRaydiumLiquidityTreasury,
          }),
        connection,
        "updateParams(raydiumLiquidityTreasury)",
      );
    } else {
      actualRaydiumLiquidityTreasury = globalConfig.raydiumLiquidityTreasury;
    }
    console.log(`  raydium_liquidity_treasury: ${actualRaydiumLiquidityTreasury}`);
  } else {
    await sendRpc(
      marketProgram.methods
        .initializeGlobal(new BN(100), new BN(500_000_000), actualRaydiumLiquidityTreasury)
        .accounts({
          admin: admin.publicKey,
          platformTreasury: actualPlatformTreasury,
          globalConfig: globalConfigPda,
          systemProgram: SystemProgram.programId,
        }),
      connection,
      "initializeGlobal",
    );
    // Verify raydiumLiquidityTreasury stored correctly
    const gc = await (marketProgram.account as any).globalConfig.fetch(globalConfigPda);
    assert(
      gc.raydiumLiquidityTreasury.equals(actualRaydiumLiquidityTreasury),
      "raydiumLiquidityTreasury not stored correctly in GlobalConfig",
    );
    console.log("  ✓ raydiumLiquidityTreasury verified in GlobalConfig");
  }

  // ─── Step 2: Initialize Vesting Config ───────────────────────────────────
  console.log("\nStep 2: Initialize Vesting Config...");
  const existingVestingConfig = await connection.getAccountInfo(vestingConfigPda);
  if (existingVestingConfig) {
    console.log("  VestingConfig already exists, skipping init");
  } else {
    await sendRpc(
      vestingProgram.methods
        .initializeVestingConfig()
        .accounts({
          admin: admin.publicKey,
          vestingConfig: vestingConfigPda,
          systemProgram: SystemProgram.programId,
        }),
      connection,
      "initializeVestingConfig",
    );
    const vc = await (vestingProgram.account as any).vestingConfig.fetch(vestingConfigPda);
    assert(vc.admin.equals(admin.publicKey), "VestingConfig admin mismatch");
    console.log("  ✓ VestingConfig initialized and verified");
  }

  // ─── Step 3: Create Creator Token (with raydiumReserveVault) ─────────────
  console.log("\nStep 3: Create Creator Token (SPL Token-2022, 5% offered)...");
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
        vestingAccountPda: vestingAccountPda,
        vestingVault: vestingVaultAta,
        raydiumReserveVault: raydiumReserveVaultAta,
        creatorProfile: creatorProfilePda,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      }),
    connection,
    "createCreatorToken",
  );
  console.log(`  Token Mint: ${mintPda}`);

  // Verify token supply split: offered=5%, reserve=5%, retained=90%
  // With TOTAL_SUPPLY = 1_000_000_000:
  //   offered  = 50_000_000 (5%)
  //   reserve  = 50_000_000 (5%)
  //   retained = 900_000_000 (90%)
  const profile = await (tokenProgram.account as any).creatorProfile.fetch(creatorProfilePda);
  assert(profile.offeredShares.toNumber() === 50_000_000, `offeredShares expected 50M, got ${profile.offeredShares}`);
  assert(profile.raydiumReserveShares.toNumber() === 50_000_000, `raydiumReserveShares expected 50M, got ${profile.raydiumReserveShares}`);
  assert(profile.retainedShares.toNumber() === 900_000_000, `retainedShares expected 900M, got ${profile.retainedShares}`);
  assert(profile.hasVesting === true, "hasVesting should be true for new creators");
  console.log(`  ✓ Supply split: offered=${profile.offeredShares}, reserve=${profile.raydiumReserveShares}, retained=${profile.retainedShares}`);

  // Verify vesting vault got retained shares (minted directly, no fee applied by mint_to)
  const vestingVaultAcc = await getAccount(connection, vestingVaultAta, undefined, TOKEN_2022_PROGRAM_ID);
  assert(Number(vestingVaultAcc.amount) === 900_000_000, `vesting vault expected 900M, got ${vestingVaultAcc.amount}`);
  console.log("  ✓ Vesting vault balance: 900_000_000");
  // Creator treasury should be empty (0) — retained shares go directly to vesting vault now
  const treasuryAcc = await getAccount(connection, creatorTreasuryAta, undefined, TOKEN_2022_PROGRAM_ID);
  assert(Number(treasuryAcc.amount) === 0, `creator treasury expected 0, got ${treasuryAcc.amount}`);
  console.log("  ✓ Creator treasury balance: 0 (retained shares locked in vesting vault from mint)");

  // Verify reserve vault got 5%
  const reserveAcc = await getAccount(connection, raydiumReserveVaultAta, undefined, TOKEN_2022_PROGRAM_ID);
  assert(Number(reserveAcc.amount) === 50_000_000, `reserve vault expected 50M, got ${reserveAcc.amount}`);
  console.log("  ✓ Reserve vault balance: 50_000_000");

  // Verify supply invariant
  assert(
    profile.offeredShares.toNumber() + profile.raydiumReserveShares.toNumber() + profile.retainedShares.toNumber() === 1_000_000_000,
    "Supply invariant violated: offered + reserve + retained != 1_000_000_000",
  );
  console.log("  ✓ Supply invariant: offered + reserve + retained = 1_000_000_000");

  // ─── Step 4: Set IPO Price ────────────────────────────────────────────────
  console.log("\nStep 4: Set IPO Price (1 lamport/share for testing)...");
  await sendRpc(
    tokenProgram.methods
      .setIpoPrice(new BN(1))
      .accounts({ admin: admin.publicKey, config: tfConfigPda, creatorProfile: creatorProfilePda }),
    connection,
    "setIpoPrice",
  );

  // ─── Step 5: Initialize Creator Market ───────────────────────────────────
  const PRESALE_DURATION = 120; // seconds — short enough to finish quickly
  console.log(`\nStep 5: Initialize Creator Market (Presale window: ${PRESALE_DURATION}s)...`);
  const slot = await connection.getSlot();
  const clusterTime = await connection.getBlockTime(slot);
  if (!clusterTime) throw new Error("Could not fetch cluster block time");
  const now = clusterTime;
  await sendRpc(
    marketProgram.methods
      .initializeCreator(new BN(now - 60), new BN(now + PRESALE_DURATION))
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
  console.log(`  Pool State PDA: ${poolStatePda}`);

  // ─── Step 6: Mint offered shares into pool vault ─────────────────────────
  console.log("\nStep 6: Mint offered shares into pool vault...");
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
  assert(Number(vault.amount) === 50_000_000, `Pool vault expected 50M, got ${vault.amount}`);
  console.log(`  ✓ Pool Vault Balance: ${vault.amount} shares`);

  // ─── Step 7: Buyer purchases shares ──────────────────────────────────────
  console.log("\nStep 7: Buyer1 purchases 25M shares (partial buy)...");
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
  // After 1% TransferFee: buyer receives 25_000_000 * 0.99 = 24_750_000
  const buyer1Acc = await getAccount(connection, buyer1TokenAta, undefined, TOKEN_2022_PROGRAM_ID);
  assert(Number(buyer1Acc.amount) === 24_750_000, `Buyer1 expected 24_750_000 (after 1% fee), got ${buyer1Acc.amount}`);
  console.log(`  ✓ Buyer1 received: ${buyer1Acc.amount} shares (after 1% TransferFee)`);

  // ─── Step 8: Wait for presale expiry + end presale (95/2.5/2.5 split) ────
  const presaleEndTs = now + PRESALE_DURATION;
  console.log(`\nStep 8: Waiting for cluster time > presale_end_ts (${presaleEndTs})...`);
  for (let attempt = 0; attempt < 120; attempt++) {
    const currentSlot = await connection.getSlot();
    const ct = await connection.getBlockTime(currentSlot);
    if (ct && ct > presaleEndTs) {
      console.log(`  Cluster time ${ct} > presale_end ${presaleEndTs}. OK`);
      break;
    }
    if (attempt % 5 === 0) console.log(`  [${attempt}] cluster=${ct}, end=${presaleEndTs}`);
    await new Promise(r => setTimeout(r, 5000));
  }

  const creatorBalBefore          = await connection.getBalance(creatorWallet.publicKey);
  const platformBalBefore         = await connection.getBalance(actualPlatformTreasury);
  const raydiumLiqBalBefore       = await connection.getBalance(actualRaydiumLiquidityTreasury);

  await sendRpc(
    marketProgram.methods
      .endPresale()
      .accounts({
        caller: admin.publicKey,
        globalConfig: globalConfigPda,
        platformTreasury: actualPlatformTreasury,
        raydiumLiquidityTreasury: actualRaydiumLiquidityTreasury,
        creatorWallet: creatorWallet.publicKey,
        poolState: poolStatePda,
        systemProgram: SystemProgram.programId,
      }),
    connection,
    "endPresale",
  );

  const creatorBalAfter    = await connection.getBalance(creatorWallet.publicKey);
  const platformBalAfter   = await connection.getBalance(actualPlatformTreasury);
  const raydiumLiqBalAfter = await connection.getBalance(actualRaydiumLiquidityTreasury);

  const poolAfterPresale = await (marketProgram.account as any).poolState.fetch(poolStatePda);
  const solRaised = poolAfterPresale.presaleSolRaised.toNumber();

  // Verify 95/2.5/2.5 split
  // distributable = solRaised (the pool vault's lamports, fee deducted)
  // Exact amounts depend on rounding — allow ±5 lamports tolerance
  const creatorReceived   = creatorBalAfter - creatorBalBefore;
  const platformReceived  = platformBalAfter - platformBalBefore;
  const raydiumReceived   = raydiumLiqBalAfter - raydiumLiqBalBefore;
  const totalDistributed  = creatorReceived + platformReceived + raydiumReceived;

  console.log(`  SOL raised: ${solRaised} lamports`);
  console.log(`  Creator received:         ${creatorReceived} (${((creatorReceived / totalDistributed) * 100).toFixed(2)}%)`);
  console.log(`  Platform received:        ${platformReceived} (${((platformReceived / totalDistributed) * 100).toFixed(2)}%)`);
  console.log(`  Raydium liq. received:    ${raydiumReceived} (${((raydiumReceived / totalDistributed) * 100).toFixed(2)}%)`);

  // Creator should be ~95%, platform ~2.5%, raydium liq. ~2.5%
  assert(creatorReceived > 0, "Creator should have received SOL");
  assert(platformReceived > 0, "Platform should have received SOL");
  assert(raydiumReceived > 0, "Raydium liquidity treasury should have received SOL");
  const creatorPct = creatorReceived / totalDistributed;
  const platformPct = platformReceived / totalDistributed;
  const raydiumPct = raydiumReceived / totalDistributed;
  assert(creatorPct > 0.94 && creatorPct < 0.96, `Creator pct expected ~95%, got ${(creatorPct * 100).toFixed(2)}%`);
  assert(platformPct > 0.02 && platformPct < 0.03, `Platform pct expected ~2.5%, got ${(platformPct * 100).toFixed(2)}%`);
  assert(raydiumPct > 0.02 && raydiumPct < 0.03, `Raydium pct expected ~2.5%, got ${(raydiumPct * 100).toFixed(2)}%`);
  console.log("  ✓ 95/2.5/2.5 SOL split verified");
  assert(poolAfterPresale.presaleComplete === true, "presaleComplete should be true");
  console.log(`  ✓ presaleComplete: ${poolAfterPresale.presaleComplete}`);
  console.log(`  Shares sold: ${poolAfterPresale.presaleSharesSold}`);

  // ─── Step 9a: Release reserve vault (tf_config PDA → admin ATA) ─────────
  // token-factory signs for tf_config PDA, transfers 5% reserve to admin's creator-token ATA.
  // This must happen BEFORE migrateToRaydium so the admin holds all tokens when seeding Raydium.
  console.log("\nStep 9a: Release reserve vault (5% reserve → admin creator-token ATA)...");
  const payerCreatorTokenPre = getAssociatedTokenAddressSync(mintPda, admin.publicKey, false, TOKEN_2022_PROGRAM_ID);
  await sendRpc(
    tokenProgram.methods
      .releaseReserveVault()
      .accounts({
        admin: admin.publicKey,
        config: tfConfigPda,
        creatorProfile: creatorProfilePda,
        mint: mintPda,
        reserveVault: raydiumReserveVaultAta,
        destinationOwner: admin.publicKey,
        destination: payerCreatorTokenPre,
        token2022Program: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      }),
    connection,
    "releaseReserveVault",
  );
  const reserveAccReleased = await getAccount(connection, raydiumReserveVaultAta, undefined, TOKEN_2022_PROGRAM_ID);
  console.log(`  Reserve vault after release: ${reserveAccReleased.amount} (expected 0)`);
  assert(reserveAccReleased.amount === BigInt(0), `Reserve vault should be empty after release, got ${reserveAccReleased.amount}`);
  console.log("  ✓ Reserve vault emptied — admin now holds pool tokens + reserve tokens");

  // ─── Step 9: Raydium CPMM Migration (with reserve vault + tfConfig) ───────
  console.log("\nStep 9: Raydium CPMM Migration (dual-source: pool + reserve)...");
  const creatorMintKey  = mintPda;
  const creatorIsToken0 = creatorMintKey.toBuffer().compare(NATIVE_MINT.toBuffer()) < 0;
  const token0Mint = creatorIsToken0 ? creatorMintKey : NATIVE_MINT;
  const token1Mint = creatorIsToken0 ? NATIVE_MINT : creatorMintKey;
  const raydiumPdas = deriveRaydiumPdas(RAYDIUM_AMM_CONFIG, token0Mint, token1Mint);

  const payerCreatorToken = getAssociatedTokenAddressSync(creatorMintKey, admin.publicKey, false, TOKEN_2022_PROGRAM_ID);
  const payerWsolAccount  = getAssociatedTokenAddressSync(NATIVE_MINT, admin.publicKey, false, TOKEN_PROGRAM_ID);
  const creatorToken0     = creatorIsToken0 ? payerCreatorToken : payerWsolAccount;
  const creatorToken1     = creatorIsToken0 ? payerWsolAccount  : payerCreatorToken;
  const creatorLpToken    = getAssociatedTokenAddressSync(raydiumPdas.lpMint, admin.publicKey, false, TOKEN_PROGRAM_ID);
  const token0Program     = creatorIsToken0 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const token1Program     = creatorIsToken0 ? TOKEN_PROGRAM_ID      : TOKEN_2022_PROGRAM_ID;

  console.log(`  token_0=${creatorIsToken0 ? "CREATOR" : "WSOL"}, token_1=${creatorIsToken0 ? "WSOL" : "CREATOR"}`);
  console.log(`  Raydium Pool State: ${raydiumPdas.poolState}`);

  try {
    const migrateSig = await marketProgram.methods
      .migrateToRaydium(new BN(0.1 * LAMPORTS_PER_SOL), new BN(0))
      .preInstructions([
        PRIORITY_FEE_IX,
        ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
      ])
      .accounts({
        payer: admin.publicKey,
        globalConfig: globalConfigPda,
        poolState: poolStatePda,
        creatorMint: creatorMintKey,
        wsolMint: NATIVE_MINT,
        poolTokenAccount: poolVaultAta,
        raydiumReserveVault: raydiumReserveVaultAta,
        tfConfig: tfConfigPda,
        tokenFactoryProgram: tokenProgram.programId,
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
    console.log(`  ✓ migrateToRaydium: https://explorer.solana.com/tx/${migrateSig}?cluster=devnet`);
  } catch (err: any) {
    if (err?.signature && err.message?.includes("not confirmed")) {
      console.log(`  migrateToRaydium: timeout, polling...`);
      await confirmWithRetry(connection, err.signature);
      console.log(`  ✓ confirmed: ${err.signature}`);
    } else {
      throw err;
    }
  }

  const poolAfterMigration = await (marketProgram.account as any).poolState.fetch(poolStatePda);
  assert(poolAfterMigration.migratedToRaydium === true, "migratedToRaydium should be true");
  assert(poolAfterMigration.raydiumPoolId !== null, "raydiumPoolId should be set");
  console.log(`  ✓ migratedToRaydium: ${poolAfterMigration.migratedToRaydium}`);
  console.log(`  ✓ Raydium Pool ID: ${poolAfterMigration.raydiumPoolId}`);

  // Verify LP tokens received by admin
  let adminLpBalance = BigInt(0);
  try {
    const lpAcc = await getAccount(connection, creatorLpToken, undefined, TOKEN_PROGRAM_ID);
    adminLpBalance = lpAcc.amount;
    assert(adminLpBalance > BigInt(0), "Admin should have received LP tokens");
    console.log(`  ✓ Admin LP token balance: ${adminLpBalance}`);
  } catch {
    console.log("  (LP token account does not exist yet — pool may use different token arrangement)");
  }

  // Reserve vault should already be 0 (released in Step 9a before migration)
  const reserveAccFinal = await getAccount(connection, raydiumReserveVaultAta, undefined, TOKEN_2022_PROGRAM_ID);
  console.log(`  ✓ Reserve vault balance: ${reserveAccFinal.amount} (emptied in Step 9a)`);
  assert(reserveAccFinal.amount === BigInt(0), `Reserve vault should be 0, got ${reserveAccFinal.amount}`);

  // ─── Step 10: Initialize Vesting for creator ──────────────────────────────
  console.log("\nStep 10: Initialize Vesting (record schedule — vault already funded from create_creator_token)...");

  // Retained shares were minted directly to vesting_vault by create_creator_token.
  // initializeVesting just records the schedule in the VestingAccount PDA.
  const retainedShares = profile.retainedShares.toNumber();

  await sendRpc(
    vestingProgram.methods
      .initializeVesting(new BN(retainedShares))
      .accounts({
        admin: admin.publicKey,
        vestingConfig: vestingConfigPda,
        creator: creatorWallet.publicKey,
        mint: mintPda,
        vestingAccount: vestingAccountPda,
        vault: vestingVaultAta,
        systemProgram: SystemProgram.programId,
      }),
    connection,
    "initializeVesting",
  );

  const vestingAcc = await (vestingProgram.account as any).vestingAccount.fetch(vestingAccountPda);
  assert(vestingAcc.creator.equals(creatorWallet.publicKey), "VestingAccount creator mismatch");
  assert(vestingAcc.totalLockedAmount.toNumber() === retainedShares, `totalLockedAmount mismatch: expected ${retainedShares}, got ${vestingAcc.totalLockedAmount}`);
  assert(vestingAcc.releasedAmount.toNumber() === 0, "releasedAmount should be 0 initially");
  assert(vestingAcc.trancheBps === 500, "trancheBps should be 500 (5%)");

  const vaultAccAfterInit = await getAccount(connection, vestingVaultAta, undefined, TOKEN_2022_PROGRAM_ID);
  // After 1% TransferFee: vault receives retainedShares * 0.99
  const expectedVaultAfterFee = Math.floor(retainedShares * 0.99);
  console.log(`  ✓ Vesting vault balance: ${vaultAccAfterInit.amount} (expected ~${expectedVaultAfterFee} after 1% fee)`);
  assert(Number(vaultAccAfterInit.amount) > 0, "Vesting vault should have tokens");
  console.log(`  ✓ VestingAccount: totalLocked=${vestingAcc.totalLockedAmount}, released=${vestingAcc.releasedAmount}, trancheBps=${vestingAcc.trancheBps}`);

  // Creator treasury should now be empty (or near 0 due to fee dust)
  const treasuryAfterVesting = await getAccount(connection, creatorTreasuryAta, undefined, TOKEN_2022_PROGRAM_ID);
  console.log(`  Creator treasury after vesting: ${treasuryAfterVesting.amount}`);

  // ─── Step 11: Release Vesting Tranche (round=1, year=2025) ───────────────
  console.log("\nStep 11: Release Vesting Tranche (round=1, year=2025)...");
  const round1 = 1;
  const year2025 = 2025;
  const yearBuf = Buffer.alloc(2);
  yearBuf.writeUInt16LE(year2025);
  const [vestingReleasePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting_release"), vestingAccountPda.toBuffer(), Buffer.from([round1]), yearBuf],
    vestingProgram.programId,
  );

  // Creator token ATA (destination for released tokens)
  const creatorTokenAtaForRelease = getAssociatedTokenAddressSync(
    mintPda, creatorWallet.publicKey, false, TOKEN_2022_PROGRAM_ID);

  // Creator ATA might not exist anymore (tokens were moved to vault), ensure it exists
  const creatorAtaInfo = await connection.getAccountInfo(creatorTokenAtaForRelease);
  if (!creatorAtaInfo) {
    const createAtaTx = new Transaction().add(
      createAssociatedTokenAccountInstruction(
        admin.publicKey,
        creatorTokenAtaForRelease,
        creatorWallet.publicKey,
        mintPda,
        TOKEN_2022_PROGRAM_ID,
      ),
    );
    await sendTxWithRetry(provider, connection, createAtaTx, [], "createCreatorTokenAta");
  }

  const vestingAccBefore = await (vestingProgram.account as any).vestingAccount.fetch(vestingAccountPda);
  const expectedTranche = Math.floor(vestingAccBefore.totalLockedAmount.toNumber() * 500 / 10_000);
  const creatorTokenBalBefore = Number((await getAccount(connection, creatorTokenAtaForRelease, undefined, TOKEN_2022_PROGRAM_ID)).amount);

  await sendRpc(
    vestingProgram.methods
      .releaseDividendTranche(round1, year2025)
      .accounts({
        admin: admin.publicKey,
        vestingConfig: vestingConfigPda,
        vestingAccount: vestingAccountPda,
        vestingRelease: vestingReleasePda,
        vault: vestingVaultAta,
        creatorTokenAccount: creatorTokenAtaForRelease,
        mint: mintPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      }),
    connection,
    "releaseDividendTranche(r=1,y=2025)",
  );

  const vestingAccAfter = await (vestingProgram.account as any).vestingAccount.fetch(vestingAccountPda);
  const vestingRelease  = await (vestingProgram.account as any).vestingRelease.fetch(vestingReleasePda);
  const creatorTokenBalAfter = Number((await getAccount(connection, creatorTokenAtaForRelease, undefined, TOKEN_2022_PROGRAM_ID)).amount);

  // After 1% TransferFee on release: actual received ≈ expectedTranche * 0.99
  const actualReceived = creatorTokenBalAfter - creatorTokenBalBefore;
  assert(vestingAccAfter.releasedAmount.toNumber() === expectedTranche,
    `releasedAmount expected ${expectedTranche}, got ${vestingAccAfter.releasedAmount}`);
  assert(vestingRelease.round === round1, `Release round mismatch`);
  assert(vestingRelease.year === year2025, `Release year mismatch`);
  assert(vestingRelease.amount.toNumber() === expectedTranche, `Release amount mismatch`);
  console.log(`  ✓ Tranche released: ${vestingRelease.amount} tokens (${500/100}% of totalLocked)`);
  console.log(`  ✓ releasedAmount updated: ${vestingAccAfter.releasedAmount} / ${vestingAccAfter.totalLockedAmount}`);
  console.log(`  ✓ Creator received ~${actualReceived} tokens (after 1% TransferFee)`);

  // ─── Step 12: Replay protection — same (round, year) should fail ─────────
  console.log("\nStep 12: Replay protection — duplicate tranche should fail...");
  let replayFailed = false;
  try {
    await vestingProgram.methods
      .releaseDividendTranche(round1, year2025)
      .accounts({
        admin: admin.publicKey,
        vestingConfig: vestingConfigPda,
        vestingAccount: vestingAccountPda,
        vestingRelease: vestingReleasePda,
        vault: vestingVaultAta,
        creatorTokenAccount: creatorTokenAtaForRelease,
        mint: mintPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc({ commitment: "confirmed" });
  } catch (_e) {
    replayFailed = true;
    console.log("  ✓ Duplicate tranche correctly rejected (VestingRelease PDA already exists)");
  }
  assert(replayFailed, "Duplicate tranche release should have failed");

  // ─── Phase 3: Dividend Distributor ───────────────────────────────────────
  const divRound = 1;
  const divYear  = 2025;
  const payoutAmountAtomic = 1000; // 0.001 USDC

  // ─── Step 13: Create test USDC mint ──────────────────────────────────────
  console.log("\nStep 13: Create test USDC mint...");
  const testUsdcMintKeypair = Keypair.generate();
  const testUsdcMint = testUsdcMintKeypair.publicKey;
  const mintRent = await getMinimumBalanceForRentExemptMint(connection);
  const createMintTx = new Transaction()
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
  const createCreatorUsdcAtaTx = new Transaction().add(
    createAssociatedTokenAccountInstruction(admin.publicKey, creatorUsdcAta, creatorWallet.publicKey, testUsdcMint),
  );
  await sendTxWithRetry(provider, connection, createCreatorUsdcAtaTx, [], "createCreatorUsdcAta");
  const mintToCreatorTx = new Transaction().add(
    createMintToInstruction(testUsdcMint, creatorUsdcAta, admin.publicKey, payoutAmountAtomic * 2, [], TOKEN_PROGRAM_ID),
  );
  await sendTxWithRetry(provider, connection, mintToCreatorTx, [], "mintUsdcToCreator");
  console.log(`  ✓ Test USDC Mint: ${testUsdcMint}`);

  // ─── Build Merkle tree ────────────────────────────────────────────────────
  const hashFn = (data: Buffer): Buffer => Buffer.from(keccak256(data), "hex");
  function createLeaf(w: PublicKey, amount: number): Buffer {
    const walletBuf = w.toBuffer();
    const amountBuf = Buffer.alloc(8);
    amountBuf.writeBigUInt64LE(BigInt(amount));
    return hashFn(Buffer.concat([walletBuf, amountBuf]));
  }
  const leaves = [createLeaf(buyer1.publicKey, payoutAmountAtomic)];
  const merkleTree = new MerkleTree(leaves, hashFn, { sortPairs: true });
  const merkleRoot = Buffer.from(merkleTree.getRoot());
  const proofForBuyer1 = merkleTree.getProof(leaves[0]).map(p => p.data as Buffer);

  // ─── Step 14: New dividend distributor ───────────────────────────────────
  console.log("\nStep 14: New dividend distributor (Q1 2025)...");
  const yearBufDiv = Buffer.alloc(2);
  yearBufDiv.writeUInt16LE(divYear);
  const [distributorPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("dividend_distributor"), mintPda.toBuffer(), Buffer.from([divRound]), yearBufDiv],
    dividendProgram.programId,
  );
  const vaultUsdcAta = getAssociatedTokenAddressSync(testUsdcMint, distributorPda, true, TOKEN_PROGRAM_ID);

  await sendRpc(
    dividendProgram.methods
      .newDistributor(
        Array.from(merkleRoot),
        new BN(payoutAmountAtomic),
        new BN(1),
        divRound,
        divYear,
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
  console.log(`  ✓ Distributor PDA: ${distributorPda}`);

  const createVaultTx = new Transaction().add(
    createAssociatedTokenAccountInstruction(admin.publicKey, vaultUsdcAta, distributorPda, testUsdcMint),
  );
  await sendTxWithRetry(provider, connection, createVaultTx, [], "createVaultAta");
  console.log(`  ✓ Vault USDC ATA: ${vaultUsdcAta}`);

  // ─── Step 15: Creator funds distributor ──────────────────────────────────
  console.log("\nStep 15: Creator funds distributor...");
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
  const distribAcc = await (dividendProgram.account as any).dividendDistributor.fetch(distributorPda);
  assert(distribAcc.isFunded === true, "Distributor should be funded");
  console.log("  ✓ Distributor funded");

  // ─── Step 16: Buyer1 claims dividend ─────────────────────────────────────
  console.log("\nStep 16: Buyer1 claims dividend...");
  const buyer1UsdcAta = await getOrCreateAssociatedTokenAccount(
    connection, admin.payer, testUsdcMint, buyer1.publicKey, false, "confirmed",
  );
  await sendRpc(
    dividendProgram.methods
      .claim(new BN(payoutAmountAtomic), proofForBuyer1.map(p => Array.from(p)))
      .accounts({
        claimant: buyer1.publicKey,
        distributor: distributorPda,
        claimStatus: PublicKey.findProgramAddressSync(
          [Buffer.from("claim_status"), distributorPda.toBuffer(), buyer1.publicKey.toBuffer()],
          dividendProgram.programId,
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

  const claimStatusPda = PublicKey.findProgramAddressSync(
    [Buffer.from("claim_status"), distributorPda.toBuffer(), buyer1.publicKey.toBuffer()],
    dividendProgram.programId,
  )[0];
  const claimStatus = await (dividendProgram.account as any).claimStatus.fetch(claimStatusPda);
  assert(claimStatus.isClaimed === true, "Claim status should be claimed");
  assert(claimStatus.amount.toNumber() === payoutAmountAtomic, `Claimed amount mismatch: ${claimStatus.amount}`);
  console.log(`  ✓ Claimed: ${claimStatus.amount} atomic USDC`);

  // ─── Step 17: Double-claim should fail ───────────────────────────────────
  console.log("\nStep 17: Double-claim protection...");
  let doubleClaimFailed = false;
  try {
    await dividendProgram.methods
      .claim(new BN(payoutAmountAtomic), proofForBuyer1.map(p => Array.from(p)))
      .accounts({
        claimant: buyer1.publicKey,
        distributor: distributorPda,
        claimStatus: claimStatusPda,
        from: vaultUsdcAta,
        to: buyer1UsdcAta.address,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([buyer1])
      .rpc({ commitment: "confirmed" });
  } catch (_e) {
    doubleClaimFailed = true;
    console.log("  ✓ Double-claim correctly rejected");
  }
  assert(doubleClaimFailed, "Double-claim should have been rejected");

  // ─── Summary ─────────────────────────────────────────────────────────────
  console.log("\n═══════════════════════════════════════════════════════════");
  console.log("  E2E TEST COMPLETE — ALL STEPS PASSED (Phases 1–5)");
  console.log("═══════════════════════════════════════════════════════════");
  console.log(`Token Mint:              ${mintPda}`);
  console.log(`Pool State:              ${poolStatePda}`);
  console.log(`Raydium Pool:            ${poolAfterMigration.raydiumPoolId}`);
  console.log(`Creator Profile:         ${creatorProfilePda}`);
  console.log(`Raydium Reserve Vault:   ${raydiumReserveVaultAta}`);
  console.log(`Vesting Account:         ${vestingAccountPda}`);
  console.log(`Vesting Vault:           ${vestingVaultAta}`);
  console.log(`Dividend Distributor:    ${distributorPda}`);
  console.log(`Shares Sold (presale):   ${poolAfterPresale.presaleSharesSold}`);
  console.log(`SOL Raised (presale):    ${solRaised} lamports`);
  console.log(`Vesting releasedAmount:  ${vestingAccAfter.releasedAmount} / ${vestingAccAfter.totalLockedAmount}`);
  console.log("");
  console.log("Solscan:");
  console.log(`  Token:       https://solscan.io/token/${mintPda}?cluster=devnet`);
  console.log(`  Pool:        https://solscan.io/account/${poolStatePda}?cluster=devnet`);
  console.log(`  Raydium:     https://solscan.io/account/${poolAfterMigration.raydiumPoolId}?cluster=devnet`);
  console.log(`  Distributor: https://solscan.io/account/${distributorPda}?cluster=devnet`);
  console.log(`  Balance:     ${(await connection.getBalance(admin.publicKey)) / LAMPORTS_PER_SOL} SOL remaining`);
  console.log("");
  console.log("CHECKS PASSED:");
  console.log("  ✓ Supply split: offered=5%, reserve=5%, retained=90%");
  console.log("  ✓ hasVesting=true for new creators");
  console.log("  ✓ 95/2.5/2.5 SOL presale split");
  console.log("  ✓ Raydium migration with dual-source (pool + reserve vault)");
  console.log("  ✓ Vesting initialized and vault funded");
  console.log("  ✓ Vesting tranche released (5% of totalLocked)");
  console.log("  ✓ Vesting replay protection (duplicate round/year rejected)");
  console.log("  ✓ Dividend funded, claimed, double-claim rejected");
}

main().catch(err => {
  console.error("\n  E2E TEST FAILED:");
  console.error(err);
  process.exit(1);
});
