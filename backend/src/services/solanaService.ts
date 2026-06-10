import {
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  ComputeBudgetProgram,
  Connection,
  Keypair,
} from "@solana/web3.js";
import { AnchorProvider, Program, BN } from "@coral-xyz/anchor";
import {
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
} from "@solana/spl-token";
import logger from "../config/logger";
import { getAdminKeypair, getProvider } from "../config/solana";
import { lpThresholdFromPricePerShare } from "./valuationService";

function getTokenFactoryProgram(provider: AnchorProvider): Program {
  const idl = require("../idl/token_factory.json");
  return new Program(idl, provider);
}

export function getCreatorMarketProgram(provider: AnchorProvider): Program {
  const idl = require("../idl/creator_market.json");
  return new Program(idl, provider);
}

export function getCreatorMarketV2Program(provider: AnchorProvider): Program {
  const idl = require("../idl/creator_market_v2.json");
  return new Program(idl, provider);
}

function getDividendDistributorProgram(provider: AnchorProvider): Program {
  const idl = require("../idl/dividend_distributor.json");
  return new Program(idl, provider);
}

export function getVestingProgram(provider: AnchorProvider): Program {
  const idl = require("../idl/vesting.json");
  return new Program(idl, provider);
}

function getTfConfigPda(programId: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("tf_config")],
    programId
  );
  return pda;
}

export async function sendAndConfirmPolling(
  connection: Connection,
  tx: Transaction,
  signers: Keypair[],
  label: string,
  timeoutMs = 120_000
): Promise<string> {
  tx.feePayer = signers[0].publicKey;
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  for (const s of signers) tx.sign(s);
  const sig = await connection.sendRawTransaction(tx.serialize(), {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  logger.info(`[Solana] ${label} sent: ${sig}`);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 3000));
    const status = await connection.getSignatureStatus(sig, { searchTransactionHistory: true });
    const val = status?.value;
    if (!val) continue;
    if (val.err) throw new Error(`${label} failed on-chain: ${JSON.stringify(val.err)}`);
    if (val.confirmationStatus === "confirmed" || val.confirmationStatus === "finalized") return sig;
  }
  throw new Error(`${label} not confirmed within ${timeoutMs / 1000}s — sig: ${sig}`);
}

/**
 * Pays `amountLamports` SOL from the platform treasury to a referrer (referral claim).
 * The treasury == admin keypair wallet on this deployment (verified — ReferralProgram.md §2),
 * so we sign with getAdminKeypair(). Uses sendAndConfirmPolling per the Alchemy-HTTP rule
 * (CLAUDE.md §7 — never .rpc()). Pre-checks balance so a claim fails loudly, never half-pays.
 */
export async function payReferral(referrerWallet: string, amountLamports: bigint): Promise<string> {
  if (amountLamports <= 0n) throw new Error("payReferral: amount must be > 0");
  const provider = getProvider();
  const connection = provider.connection;
  const admin = getAdminKeypair();
  const to = new PublicKey(referrerWallet);

  const balance = await connection.getBalance(admin.publicKey, "confirmed");
  if (BigInt(balance) < amountLamports + 10_000n) {
    throw new Error(
      `payReferral: treasury balance ${balance} < payout ${amountLamports.toString()} (+fees)`
    );
  }

  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: admin.publicKey,
      toPubkey: to,
      // Pass the bigint directly (TransferParams.lamports is `number | bigint`) — no
      // Number() conversion, so no precision risk on this money-moving path.
      lamports: amountLamports,
    })
  );
  return sendAndConfirmPolling(connection, tx, [admin], `payReferral→${referrerWallet.slice(0, 6)}`);
}

function getDdConfigPda(programId: PublicKey): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("dd_config")],
    programId
  );
  return pda;
}

export async function createCreatorToken(
  creatorWalletAddress: string,
  handle: string,
  symbol: string,
  offeredPct: number,
  metadataUri: string = ""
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

  const tfConfigPda = getTfConfigPda(program.programId);

  const raydiumReserveVault = getAssociatedTokenAddressSync(
    mintPda,
    tfConfigPda,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  // Derive vesting_account PDA (vesting program) and its vault ATA
  const vestingProgramIdStr = process.env.VESTING_PROGRAM_ID;
  if (!vestingProgramIdStr) throw new Error("VESTING_PROGRAM_ID env var not set");
  const vestingProgramId = new PublicKey(vestingProgramIdStr);
  const [vestingAccountPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting"), creatorWallet.toBuffer(), mintPda.toBuffer()],
    vestingProgramId
  );
  const vestingVault = getAssociatedTokenAddressSync(
    mintPda,
    vestingAccountPda,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  // Idempotency guard (#14A): a prior attempt may have landed `create_creator_token`
  // on-chain while the JS .rpc() falsely timed out (Alchemy HTTP can't signatureSubscribe,
  // #14 / CLAUDE.md §7) — leaving creator_profile created but DB.tokenMint never written.
  // Re-running would re-allocate the existing PDA → System Program "already in use" / 0x0.
  // So if the profile already exists the token is done: skip create and return the PDAs,
  // letting the caller finish vesting + the DB write (self-heal on a re-click).
  const existingProfile = await provider.connection.getAccountInfo(creatorProfilePda);
  if (existingProfile) {
    logger.info(
      `[Solana] createCreatorToken: creator_profile ${creatorProfilePda.toBase58()} already exists on-chain — skipping create (idempotent)`
    );
    return {
      mint: mintPda.toBase58(),
      creatorProfile: creatorProfilePda.toBase58(),
    };
  }

  const ix = await program.methods
    .createCreatorToken(
      handle,
      symbol,
      metadataUri, // ipfs:// URI from Pinata, or "" if not configured
      offeredPct
    )
    .accounts({
      admin: admin.publicKey,
      config: tfConfigPda,
      creatorWallet,
      mint: mintPda,
      platformTreasury,
      creatorTreasury,
      vestingAccountPda,
      vestingVault,
      raydiumReserveVault,
      creatorProfile: creatorProfilePda,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .instruction();

  // #14: confirm via polling, never .rpc() (Alchemy HTTP, CLAUDE.md §7).
  const txObj = new Transaction();
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(
    provider.connection,
    txObj,
    [admin],
    "createCreatorToken"
  );

  logger.info(`[Solana] createCreatorToken TX: ${tx}`);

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

  const ix = await program.methods
    .setIpoPrice(new BN(priceLamports.toString()))
    .accounts({
      admin: admin.publicKey,
      config: getTfConfigPda(program.programId),
      creatorProfile: creatorProfilePda,
    })
    .instruction();

  // #14: confirm via polling, never .rpc() (Alchemy HTTP, CLAUDE.md §7).
  const txObj = new Transaction();
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(provider.connection, txObj, [admin], "setIpoPrice");

  logger.info(`[Solana] setIpoPrice TX: ${tx}`);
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
      config: getTfConfigPda(tokenProgram.programId),
      creatorProfile: creatorProfilePda,
      mint: mintPda,
      destination: poolVault,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
    })
    .instruction();

  const tx = new Transaction().add(ix1, ix2);
  const sig = await provider.sendAndConfirm(tx);

  logger.info(`[Solana] launchIpo TX: ${sig}`);

  return {
    poolStatePda: poolStatePda.toBase58(),
    tx: sig,
  };
}


export function getUsdcMint(): PublicKey {
  const mintStr = process.env.USDC_MINT!;
  if (!mintStr) {
        throw new Error("USDC_MINT environment variable is not set");
      }
  return new PublicKey(mintStr);
}

export async function createDividendDistributor(params: {
  creatorMint: string;
  creatorWallet: string;
  round: number;
  year: number;
  periodStart: Date;
  periodEnd: Date;
  verifiedRevenueUsdc: bigint;
  payoutPct: number;
  totalPayoutUsdc: bigint;
  maxNumNodes: number;
  merkleRootHex: string;
  /** Payout mint. Defaults to USDC. Pass wSOL for default (creator-didn't-pay) rounds. */
  mint?: string;
  /** 0 = creator-USDC (default), 1 = default-SOL/wSOL. */
  fundingSource?: number;
}): Promise<{ distributorPda: string; tx: string }> {
  const provider = getProvider();
  const connection = provider.connection;
  const program = getDividendDistributorProgram(provider);
  const admin = getAdminKeypair();

  const creatorMintPk = new PublicKey(params.creatorMint);
  const creatorWalletPk = new PublicKey(params.creatorWallet);

  const payoutMintPk = params.mint ? new PublicKey(params.mint) : getUsdcMint();
  const fundingSource = params.fundingSource ?? 0;

  const yearBuf = Buffer.alloc(2);
  yearBuf.writeUInt16LE(params.year);

  const [distributorPda] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("dividend_distributor"),
      creatorMintPk.toBuffer(),
      Buffer.from([params.round]),
      yearBuf,
    ],
    program.programId
  );

  const merkleRootBuf = Buffer.from(params.merkleRootHex, "hex");
  if (merkleRootBuf.length !== 32) {
    throw new Error("Invalid Merkle root length, expected 32 bytes");
  }

  const periodStartSec = Math.floor(params.periodStart.getTime() / 1000);
  const periodEndSec = Math.floor(params.periodEnd.getTime() / 1000);

  const existingAccount = await connection.getAccountInfo(distributorPda);

  let txSig: string;
  if (existingAccount) {
    // Finding-1: a distributor already exists at the canonical PDA. Branch on its state
    // instead of silently reusing it (which would leave a USDC mint on a default round).
    const acct = await (program.account as any).dividendDistributor.fetch(distributorPda);
    const alreadyFunded = (acct.isFunded ?? acct.is_funded ?? false) as boolean;
    const existingSource = Number(acct.fundingSource ?? acct.funding_source ?? 0);

    if (alreadyFunded) {
      throw new Error(
        `Distributor for round ${params.round}/${params.year} is already funded — cannot (re)create`
      );
    }

    if (fundingSource === 1 && existingSource === 0) {
      // Unfunded USDC distributor (round was /prepared) → repurpose it to a wSOL default distributor.
      const ix = await (program.methods as any)
        .repurposeToDefault(
          Array.from(merkleRootBuf),
          new BN(params.totalPayoutUsdc.toString()),
          new BN(params.maxNumNodes)
        )
        .accounts({
          admin: admin.publicKey,
          config: getDdConfigPda(program.programId),
          distributor: distributorPda,
          newMint: payoutMintPk,
        })
        .instruction();
      const txObj = new Transaction();
      txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
      txObj.add(ix);
      txSig = await sendAndConfirmPolling(connection, txObj, [admin], "repurposeToDefault");
      logger.info(`[Solana] repurpose_to_default TX: ${txSig}`);
    } else if (fundingSource === existingSource) {
      // Same kind re-run (idempotent retry) → reuse the existing PDA.
      logger.info(
        `[Solana] Distributor PDA ${distributorPda.toBase58()} already exists (source=${existingSource}), reusing`
      );
      txSig = "reused-existing-pda";
    } else {
      // Mismatch we don't handle (e.g. USDC requested but a wSOL default distributor exists from a
      // half-completed default). Never silently reuse a mismatched-currency distributor.
      throw new Error(
        `Distributor for round ${params.round}/${params.year} exists with funding_source=${existingSource} but ${fundingSource} was requested — refusing to reuse a mismatched-currency distributor`
      );
    }
  } else {
    const ix = await (program.methods as any)
      .newDistributor(
        Array.from(merkleRootBuf),
        new BN(params.totalPayoutUsdc.toString()),
        new BN(params.maxNumNodes),
        params.round,
        params.year,
        new BN(periodStartSec),
        new BN(periodEndSec),
        new BN(params.verifiedRevenueUsdc.toString()),
        params.payoutPct,
        fundingSource
      )
      .accounts({
        admin: admin.publicKey,
        config: getDdConfigPda(program.programId),
        creatorWallet: creatorWalletPk,
        creatorMint: creatorMintPk,
        usdcMint: payoutMintPk,
        distributor: distributorPda,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    const txObj = new Transaction();
    txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
    txObj.add(ix);
    txSig = await sendAndConfirmPolling(connection, txObj, [admin], "newDistributor");
    logger.info(`[Solana] new_distributor TX: ${txSig}`);
  }

  // Ensure the payout-mint vault ATA (USDC or wSOL — both on the regular SPL Token program).
  const vaultAta = getAssociatedTokenAddressSync(
    payoutMintPk,
    distributorPda,
    true,
    TOKEN_PROGRAM_ID
  );

  const vaultAccount = await connection.getAccountInfo(vaultAta);
  if (!vaultAccount) {
    const vaultIx = createAssociatedTokenAccountInstruction(
      admin.publicKey,
      vaultAta,
      distributorPda,
      payoutMintPk,
      TOKEN_PROGRAM_ID
    );
    const txObj = new Transaction();
    txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
    txObj.add(vaultIx);
    await sendAndConfirmPolling(connection, txObj, [admin], "createDistributorVaultAta");
    logger.info("[Solana] Created vault ATA for distributor");
  } else {
    logger.info("[Solana] Vault ATA already exists, skipping creation");
  }

  logger.info(`[Solana] Distributor ready: PDA ${distributorPda.toBase58()}`);

  return {
    distributorPda: distributorPda.toBase58(),
    tx: txSig,
  };
}

export async function buildClaimInstruction(params: {
  distributorPda: string;
  claimant: string;
  amount: bigint;
  proofHex: string[];
  /** Payout mint. Defaults to USDC; pass wSOL for default (SOL) rounds. */
  mint?: string;
}): Promise<{
  programId: string;
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
}> {
  const provider = getProvider();
  const program = getDividendDistributorProgram(provider);

  const distributorPk = new PublicKey(params.distributorPda);
  const claimantPk = new PublicKey(params.claimant);
  // For default (SOL) rounds the payout mint is wSOL; otherwise USDC.
  const usdcMintPk = params.mint ? new PublicKey(params.mint) : getUsdcMint();

  const vaultUsdcAta = getAssociatedTokenAddressSync(
    usdcMintPk,
    distributorPk,
    true,
    TOKEN_PROGRAM_ID
  );
  const userUsdcAta = getAssociatedTokenAddressSync(
    usdcMintPk,
    claimantPk,
    false,
    TOKEN_PROGRAM_ID
  );

  const [claimStatusPda] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("claim_status"),
      distributorPk.toBuffer(),
      claimantPk.toBuffer(),
    ],
    program.programId
  );

  const proofArray = params.proofHex.map((hex) => {
    const buf = Buffer.from(hex, "hex");
    if (buf.length !== 32) {
      throw new Error("Invalid Merkle proof node length");
    }
    return Array.from(buf);
  });

  const ix: TransactionInstruction = await (program as any).methods
    .claim(new BN(params.amount.toString()), proofArray)
    .accounts({
      claimant: claimantPk,
      distributor: distributorPk,
      claimStatus: claimStatusPda,
      from: vaultUsdcAta,
      to: userUsdcAta,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  return {
    programId: ix.programId.toBase58(),
    keys: ix.keys.map((k) => ({
      pubkey: k.pubkey.toBase58(),
      isSigner: k.isSigner,
      isWritable: k.isWritable,
    })),
    data: Buffer.from(ix.data).toString("base64"),
  };
}

export async function buildFundDistributorInstruction(params: {
  distributorPda: string;
  creatorWallet: string;
}): Promise<{
  programId: string;
  keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[];
  data: string;
}> {
  const provider = getProvider();
  const program = getDividendDistributorProgram(provider);

  const distributorPk = new PublicKey(params.distributorPda);
  const creatorPk = new PublicKey(params.creatorWallet);
  const usdcMintPk = getUsdcMint();

  const creatorUsdcAta = getAssociatedTokenAddressSync(
    usdcMintPk,
    creatorPk,
    false,
    TOKEN_PROGRAM_ID
  );
  const vaultUsdcAta = getAssociatedTokenAddressSync(
    usdcMintPk,
    distributorPk,
    true,
    TOKEN_PROGRAM_ID
  );

  const ix: TransactionInstruction = await (program as any).methods
    .fundDistributor()
    .accounts({
      creator: creatorPk,
      distributor: distributorPk,
      creatorUsdcAta,
      vaultUsdcAta,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();

  return {
    programId: ix.programId.toBase58(),
    keys: ix.keys.map((k) => ({
      pubkey: k.pubkey.toBase58(),
      isSigner: k.isSigner,
      isWritable: k.isWritable,
    })),
    data: Buffer.from(ix.data).toString("base64"),
  };
}

export async function releaseVestingTranche(params: {
  creatorWallet: string;
  creatorMint: string;
  vestingAccountPda: string;
  round: number;
  year: number;
}): Promise<string> {
  const provider = getProvider();
  const connection = provider.connection;
  const program = getVestingProgram(provider);
  const admin = getAdminKeypair();

  const creatorPk = new PublicKey(params.creatorWallet);
  const mintPk = new PublicKey(params.creatorMint);
  const vestingAccountPk = new PublicKey(params.vestingAccountPda);

  const yearLE = (() => { const b = Buffer.alloc(2); b.writeUInt16LE(params.year); return b; })();

  const [vestingReleasePda] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("vesting_release"),
      vestingAccountPk.toBuffer(),
      Buffer.from([params.round]),
      yearLE,
    ],
    program.programId
  );

  const [vestingConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting_config")],
    program.programId
  );

  // A4 gate: the vesting program now requires the dividend distributor for (mint, round, year)
  // and only releases when it is funded by the creator in USDC (is_funded && funding_source == 0).
  const ddProgramId = getDividendDistributorProgram(provider).programId;
  const [distributorPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("dividend_distributor"), mintPk.toBuffer(), Buffer.from([params.round]), yearLE],
    ddProgramId
  );

  const vault = getAssociatedTokenAddressSync(
    mintPk,
    vestingAccountPk,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  const creatorTokenAccount = getAssociatedTokenAddressSync(
    mintPk,
    creatorPk,
    false,
    TOKEN_2022_PROGRAM_ID
  );

  const ix = await (program.methods as any)
    .releaseDividendTranche(params.round, params.year)
    .accounts({
      admin: admin.publicKey,
      vestingConfig: vestingConfigPda,
      vestingAccount: vestingAccountPk,
      distributor: distributorPda,
      vestingRelease: vestingReleasePda,
      vault,
      creatorTokenAccount,
      mint: mintPk,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const txObj = new Transaction();
  txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(connection, txObj, [admin], "releaseVestingTranche");

  logger.info(
    "[Vesting] Released tranche for creator %s round=%d year=%d tx=%s",
    params.creatorWallet,
    params.round,
    params.year,
    tx
  );

  return tx;
}

/**
 * Release a vesting tranche as a MILESTONE reward — NOT dividend-gated (no distributor account).
 * Mirrors releaseVestingTranche but calls vesting.release_milestone_tranche. Milestones use
 * year=0 as a dedicated namespace so they never collide with dividend rounds.
 */
export async function releaseMilestoneTranche(params: {
  creatorWallet: string;
  creatorMint: string;
  vestingAccountPda: string;
  round: number;
  year: number;
}): Promise<string> {
  const provider = getProvider();
  const connection = provider.connection;
  const program = getVestingProgram(provider);
  const admin = getAdminKeypair();

  const creatorPk = new PublicKey(params.creatorWallet);
  const mintPk = new PublicKey(params.creatorMint);
  const vestingAccountPk = new PublicKey(params.vestingAccountPda);

  const yearLE = (() => { const b = Buffer.alloc(2); b.writeUInt16LE(params.year); return b; })();

  const [vestingReleasePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting_release"), vestingAccountPk.toBuffer(), Buffer.from([params.round]), yearLE],
    program.programId
  );

  const [vestingConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting_config")],
    program.programId
  );

  const vault = getAssociatedTokenAddressSync(mintPk, vestingAccountPk, true, TOKEN_2022_PROGRAM_ID);
  const creatorTokenAccount = getAssociatedTokenAddressSync(mintPk, creatorPk, false, TOKEN_2022_PROGRAM_ID);

  const ix = await (program.methods as any)
    .releaseMilestoneTranche(params.round, params.year)
    .accounts({
      admin: admin.publicKey,
      vestingConfig: vestingConfigPda,
      vestingAccount: vestingAccountPk,
      vestingRelease: vestingReleasePda,
      vault,
      creatorTokenAccount,
      mint: mintPk,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const txObj = new Transaction();
  txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(connection, txObj, [admin], "releaseMilestoneTranche");

  logger.info(
    "[Vesting] Released MILESTONE tranche for creator %s round=%d year=%d tx=%s",
    params.creatorWallet,
    params.round,
    params.year,
    tx
  );

  return tx;
}

// ─── Vesting setup helpers ───────────────────────────────────────────────────

async function ensureVestingConfig(program: Program, adminKeypair: any): Promise<void> {
  const [vestingConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting_config")],
    program.programId
  );
  // Proactive idempotency check (#14): replaces the old "init-and-catch-0x0" dance. If the
  // single global vesting_config already exists there is nothing to do — and this removes
  // the dependency on the .rpc() error-message shape the old catch relied on.
  const connection = program.provider.connection;
  if (await connection.getAccountInfo(vestingConfigPda)) {
    logger.debug("[Vesting] VestingConfig already exists, skipping init");
    return;
  }
  try {
    const ix = await (program.methods as any)
      .initializeVestingConfig()
      .accounts({
        admin: adminKeypair.publicKey,
        vestingConfig: vestingConfigPda,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    // #14: confirm via polling, never .rpc() (Alchemy HTTP, CLAUDE.md §7).
    const txObj = new Transaction();
    txObj.add(ix);
    await sendAndConfirmPolling(connection, txObj, [adminKeypair], "initializeVestingConfig");
    logger.info("[Vesting] VestingConfig initialized");
  } catch (err: any) {
    // Defensive: if it was created in a race between the check and the send, treat as done.
    const msg: string = err?.message ?? "";
    if (
      msg.includes("already in use") ||
      msg.includes("already initialized") ||
      msg.includes("0x0")
    ) {
      logger.debug("[Vesting] VestingConfig already exists, skipping init");
      return;
    }
    throw err;
  }
}

export async function initializeVesting(
  creatorWalletAddress: string,
  mintAddress: string,
  retainedSharesAmount: bigint
): Promise<string> {
  const provider = getProvider();
  const program = getVestingProgram(provider);
  const admin = getAdminKeypair();

  await ensureVestingConfig(program, admin);

  const creatorWallet = new PublicKey(creatorWalletAddress);
  const mintPk = new PublicKey(mintAddress);

  const [vestingConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting_config")],
    program.programId
  );

  const [vestingAccountPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting"), creatorWallet.toBuffer(), mintPk.toBuffer()],
    program.programId
  );

  const vault = getAssociatedTokenAddressSync(
    mintPk,
    vestingAccountPda,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  // Idempotency guard (#14A): if a prior run already created the vesting account (e.g. the
  // .rpc() falsely timed out per #14), skip — re-init would fail "already in use". Makes the
  // create→vesting→DB chain safe to re-run after a partial failure (TEST_NO108 recovery).
  if (await provider.connection.getAccountInfo(vestingAccountPda)) {
    logger.info(
      "[Vesting] vesting account %s already exists — skipping init (idempotent)",
      vestingAccountPda.toBase58()
    );
    return vestingAccountPda.toBase58();
  }

  const ix = await (program.methods as any)
    .initializeVesting(new BN(retainedSharesAmount.toString()))
    .accounts({
      admin: admin.publicKey,
      vestingConfig: vestingConfigPda,
      creator: creatorWallet,
      mint: mintPk,
      vestingAccount: vestingAccountPda,
      vault,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  // #14: confirm via polling, never .rpc() (Alchemy HTTP, CLAUDE.md §7).
  const txObj = new Transaction();
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(provider.connection, txObj, [admin], "initializeVesting");

  logger.info(
    "[Vesting] Initialized vesting for creator %s mint=%s pda=%s tx=%s",
    creatorWalletAddress,
    mintAddress,
    vestingAccountPda.toBase58(),
    tx
  );

  return vestingAccountPda.toBase58();
}

/**
 * Launch IPO using creator-market-v2 (own AMM, no Raydium).
 * Identical to launchIpo but uses V2 seeds (pool_state_v2, global_v2) and V2 program.
 */
export async function launchIpoV2(
  creatorWalletAddress: string,
  startTs: number,
  endTs: number
): Promise<{ poolStatePda: string; tx: string }> {
  const provider = getProvider();
  const marketProgram = getCreatorMarketV2Program(provider);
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
    [Buffer.from("pool_state_v2"), mintPda.toBuffer()],
    marketProgram.programId
  );

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_v2")],
    marketProgram.programId
  );

  const poolVault = getAssociatedTokenAddressSync(
    mintPda,
    poolStatePda,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  // LP vault state PDA — initialized together with pool state in initialize_creator
  const [lpVaultStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("lp_vault_v2"), poolStatePda.toBuffer()],
    marketProgram.programId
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
      lpVaultState: lpVaultStatePda,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const ix2 = await tokenProgram.methods
    .mintOfferedShares()
    .accounts({
      admin: admin.publicKey,
      config: getTfConfigPda(tokenProgram.programId),
      creatorProfile: creatorProfilePda,
      mint: mintPda,
      destination: poolVault,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
    })
    .instruction();

  const tx = new Transaction().add(ix1, ix2);
  // #14: confirm via polling, never provider.sendAndConfirm (.rpc under the hood — Alchemy HTTP, CLAUDE.md §7).
  const sig = await sendAndConfirmPolling(provider.connection, tx, [admin], "launchIpoV2");

  logger.info(`[Solana] launchIpoV2 TX: ${sig}`);

  return {
    poolStatePda: poolStatePda.toBase58(),
    tx: sig,
  };
}

/**
 * Wrapper around launchIpoV2 that retries on InvalidPresaleTimestamps (Anchor error 6014).
 * The check on-chain (`presale_start_ts >= clock.unix_timestamp`) can flip if the cluster
 * vote-aggregated clock advances past the wall-clock `Date.now()` capture before the TX
 * lands — recompute `startTs` with a fresh `Date.now()` each attempt. Only retries on 6014;
 * any other error surfaces immediately.
 */
export async function launchIpoV2WithRetry(
  creatorWalletAddress: string,
  durationSeconds: number,
  maxAttempts = 5
): Promise<{ poolStatePda: string; tx: string; startTs: number; endTs: number; attempts: number }> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const startTs = Math.floor(Date.now() / 1000);
    const endTs = startTs + durationSeconds;
    try {
      const result = await launchIpoV2(creatorWalletAddress, startTs, endTs);
      if (attempt > 1) {
        logger.info(`[Solana] launchIpoV2WithRetry succeeded on attempt ${attempt}/${maxAttempts}`);
      }
      return { ...result, startTs, endTs, attempts: attempt };
    } catch (err: unknown) {
      lastErr = err;
      const msg = (err as { message?: string })?.message ?? String(err);
      const is6014 =
        msg.includes('"Custom":6014') ||
        msg.includes("InvalidPresaleTimestamps") ||
        msg.includes("0x177e");
      logger.warn(
        `[Solana] launchIpoV2WithRetry attempt ${attempt}/${maxAttempts} failed: ${msg.split("\n")[0]}`
      );
      if (!is6014) throw err;
      if (attempt < maxAttempts) await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw lastErr;
}

/**
 * Set the per-pool LP weight-curve threshold (inflection point) on-chain.
 * Admin-only instruction. Must run before the first LP deposit (lp_count == 0),
 * otherwise the on-chain guard rejects it with LpThresholdLocked.
 * Uses manual TX polling so devnet latency never causes a false timeout.
 */
// Just an addon because railway fucks everything up their service is down I need to redeloy - they're morons 
export async function setLpThreshold(
  poolStatePda: string,
  thresholdLamports: bigint
): Promise<string> {
  const provider = getProvider();
  const connection = provider.connection;
  const marketProgram = getCreatorMarketV2Program(provider);
  const admin = getAdminKeypair();
  const poolStatePk = new PublicKey(poolStatePda);

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_v2")],
    marketProgram.programId
  );
  const [lpVaultStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("lp_vault_v2"), poolStatePk.toBuffer()],
    marketProgram.programId
  );

  const ix = await marketProgram.methods
    .setLpThreshold(new BN(thresholdLamports.toString()))
    .accounts({
      admin: admin.publicKey,
      globalConfig: globalConfigPda,
      poolState: poolStatePk,
      lpVaultState: lpVaultStatePda,
    })
    .instruction();

  const txObj = new Transaction();
  txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(connection, txObj, [admin], "setLpThreshold");
  logger.info(`[Solana] setLpThreshold TX: ${tx} (threshold=${thresholdLamports} lamports)`);
  return tx;
}

/**
 * End presale on V2 pool and activate the own AMM.
 * Called by ipoMonitorJob after presale ends.
 * Uses manual TX polling so devnet latency never causes a false timeout.
 */
export async function endPresaleAndActivateAmmV2(
  creatorWalletAddress: string,
  poolStatePda: string,
  retainedLamports: bigint = 0n
): Promise<{ endTx: string; activateTx: string }> {
  const provider = getProvider();
  const connection = provider.connection;
  const marketProgram = getCreatorMarketV2Program(provider);
  const admin = getAdminKeypair();
  const creatorWallet = new PublicKey(creatorWalletAddress);
  const poolStatePk = new PublicKey(poolStatePda);

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_v2")],
    marketProgram.programId
  );

  // Read platform treasury from on-chain global config
  const globalConfig = await (marketProgram.account as any).globalConfig.fetch(globalConfigPda) as any;
  const ptRaw = globalConfig.platformTreasury ?? globalConfig.platform_treasury;
  const platformTreasury = new PublicKey(
    typeof ptRaw === "string" ? ptRaw : (ptRaw as any).toBase58()
  );

  // Read pool state to get mint and current status
  const poolState = await (marketProgram.account as any).poolState.fetch(poolStatePk) as any;
  const mintPk = new PublicKey((poolState.mint as any).toBase58 ? (poolState.mint as any).toBase58() : poolState.mint);
  const alreadyComplete = poolState.presaleComplete ?? poolState.presale_complete ?? false;
  const alreadyLive = poolState.ammLive ?? poolState.amm_live ?? false;

  // end_presale — skip if already done (e.g. TX landed but confirmation timed out previously)
  let endTx: string;
  if (alreadyComplete) {
    logger.info(`[Solana] endPresaleV2 already complete for ${poolStatePda}, skipping`);
    endTx = "already_complete";
  } else {
    const endIx = await marketProgram.methods
      .endPresale(new BN(retainedLamports.toString()))
      .accounts({
        caller: admin.publicKey,
        globalConfig: globalConfigPda,
        platformTreasury,
        creatorWallet,
        poolState: poolStatePk,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    const endTxObj = new Transaction();
    endTxObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
    endTxObj.add(endIx);
    endTx = await sendAndConfirmPolling(connection, endTxObj, [admin], "endPresaleV2");
    logger.info(`[Solana] endPresaleV2 TX: ${endTx}`);
  }

  // pool_vault = ATA(mint, pool_state_v2)
  const poolVault = getAssociatedTokenAddressSync(
    mintPk,
    poolStatePk,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  // Release reserve tokens: reserve_vault (tf_config PDA) → pool_vault
  try {
    const tokenProgram = getTokenFactoryProgram(provider);
    const tfConfigPda = getTfConfigPda(tokenProgram.programId);
    const [creatorProfilePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("creator_profile"), creatorWallet.toBuffer()],
      tokenProgram.programId
    );
    const reserveVault = getAssociatedTokenAddressSync(
      mintPk,
      tfConfigPda,
      true,
      TOKEN_2022_PROGRAM_ID
    );
    const releaseIx = await tokenProgram.methods
      .releaseReserveVault()
      .accounts({
        admin: admin.publicKey,
        config: tfConfigPda,
        creatorProfile: creatorProfilePda,
        mint: mintPk,
        reserveVault,
        destinationOwner: poolStatePk,
        destination: poolVault,
        token2022Program: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .instruction();
    const releaseTxObj = new Transaction();
    releaseTxObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
    releaseTxObj.add(releaseIx);
    const releaseTx = await sendAndConfirmPolling(connection, releaseTxObj, [admin], "releaseReserveVault");
    logger.info(`[Solana] releaseReserveVault TX: ${releaseTx}`);
  } catch (err: any) {
    logger.warn(`[Solana] releaseReserveVault skipped: ${err?.message}`);
  }

  // Set per-pool LP threshold from FDV (10% of price × 1B supply), BEFORE the AMM
  // goes live so lp_count == 0 is guaranteed (set_lp_threshold rejects otherwise).
  // Resilient: on failure the pool keeps lp_threshold_lam = 0 → 40 SOL default curve.
  try {
    const presalePriceLamports = BigInt(
      (poolState.presalePriceLamports ?? poolState.presale_price_lamports ?? 0).toString()
    );
    const thresholdLamports = lpThresholdFromPricePerShare(presalePriceLamports);
    const thrTx = await setLpThreshold(poolStatePda, thresholdLamports);
    logger.info(
      `[Solana] LP threshold set for ${poolStatePda}: ${thresholdLamports} lamports (TX ${thrTx})`
    );
  } catch (err: any) {
    logger.warn(`[Solana] setLpThreshold skipped: ${err?.message}`);
  }

  // activate_amm — skip if already live. On a slow-devnet re-run the prior tick's TX may have
  // landed on-chain (amm_live = true) even though its confirmation timed out; without this skip
  // the re-run throws AmmAlreadyLive, the caller never reaches the DB update (status = LISTED +
  // retainedIpoTotalLamports), and the creator gets stuck IPO_ACTIVE with retention unpersisted.
  let activateTx: string;
  if (alreadyLive) {
    logger.info(`[Solana] activateAmmV2 already live for ${poolStatePda}, skipping`);
    activateTx = "already_live";
  } else {
    const activateIx = await marketProgram.methods
      .activateAmm()
      .accounts({
        caller: admin.publicKey,
        poolState: poolStatePk,
        poolVault,
      })
      .instruction();
    const activateTxObj = new Transaction();
    activateTxObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
    activateTxObj.add(activateIx);
    activateTx = await sendAndConfirmPolling(connection, activateTxObj, [admin], "activateAmmV2");
    logger.info(`[Solana] activateAmmV2 TX: ${activateTx}`);
  }

  return { endTx, activateTx };
}

/**
 * Reads on-chain PoolState for a creator's mint and returns fee earnings.
 * Tries V2 seeds first (pool_state_v2, V2 program — real trading fees).
 * Falls back to V1 seeds (pool_state, V1 program — tradingFeesEarned always 0
 * because Raydium collectCreatorFee never worked).
 * Returns 0 for both if no PoolState exists yet (pre-IPO creator).
 */
export async function getPoolStateEarnings(
  mintAddress: string
): Promise<{
  presaleSolRaised: number;
  tradingFeesEarned: number;
  feeEscrowSol: number;
  retainedRemainingSol: number;
}> {
  const provider = getProvider();
  const mintPk = new PublicKey(mintAddress);

  // Try V2 first — these creators have real on-chain trading fee accumulation
  try {
    const v2Program = getCreatorMarketV2Program(provider);
    const [poolStatePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("pool_state_v2"), mintPk.toBuffer()],
      v2Program.programId
    );
    const poolState = await (v2Program.account as any).poolState.fetch(poolStatePda);
    return {
      presaleSolRaised: Number(poolState.presaleSolRaised) / 1e9,
      // Lifetime counter (informational) — NOT what the creator holds anymore.
      tradingFeesEarned: Number(poolState.creatorRevenueAccumulated) / 1e9,
      // A1: trade fees now accrue in escrow instead of paying out; retained_ipo is the
      // high-trust IPO SOL still held. Both are released to the creator on a paid dividend.
      feeEscrowSol:
        Number(poolState.creatorFeeEscrowLamports ?? poolState.creator_fee_escrow_lamports ?? 0) / 1e9,
      retainedRemainingSol:
        Number(poolState.retainedIpoLamports ?? poolState.retained_ipo_lamports ?? 0) / 1e9,
    };
  } catch {
    // Not a V2 creator — fall through to V1
  }

  // V1 fallback — Raydium fees never worked; no escrow/retention on V1 either
  try {
    const v1Program = getCreatorMarketProgram(provider);
    const [poolStatePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("pool_state"), mintPk.toBuffer()],
      v1Program.programId
    );
    const poolState = await (v1Program.account as any).poolState.fetch(poolStatePda);
    return {
      presaleSolRaised: Number(poolState.presaleSolRaised) / 1e9,
      tradingFeesEarned: 0,
      feeEscrowSol: 0,
      retainedRemainingSol: 0,
    };
  } catch {
    // Account doesn't exist yet (pre-IPO)
    return { presaleSolRaised: 0, tradingFeesEarned: 0, feeEscrowSol: 0, retainedRemainingSol: 0 };
  }
}

/**
 * One-time bootstrap: initialize the V2 GlobalConfig PDA on-chain.
 * Must be called once before any creator can launch on V2.
 */
export async function initializeGlobalV2(
  platformTreasuryAddress: string,
  feeBasisPoints: number = 100
): Promise<string> {
  const provider = getProvider();
  const marketProgram = getCreatorMarketV2Program(provider);
  const admin = getAdminKeypair();

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_v2")],
    marketProgram.programId
  );

  const platformTreasury = new PublicKey(platformTreasuryAddress);

  const ix = await marketProgram.methods
    .initializeGlobal(new BN(feeBasisPoints))
    .accounts({
      admin: admin.publicKey,
      platformTreasury,
      globalConfig: globalConfigPda,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  // #14: confirm via polling, never .rpc() (Alchemy HTTP, CLAUDE.md §7).
  const txObj = new Transaction();
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(provider.connection, txObj, [admin], "initializeGlobalV2");

  logger.info(`[Solana] initializeGlobalV2 TX: ${tx}`);
  return tx;
}

// ─── Dividend-enforcement (New-Distribution) ─────────────────────────────────

export const WSOL_MINT = new PublicKey("So11111111111111111111111111111111111111112");

function ddDistributorPda(
  creatorMint: PublicKey,
  round: number,
  year: number,
  ddProgramId: PublicKey
): PublicKey {
  const yearLE = Buffer.alloc(2);
  yearLE.writeUInt16LE(year);
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("dividend_distributor"), creatorMint.toBuffer(), Buffer.from([round]), yearLE],
    ddProgramId
  );
  return pda;
}

/**
 * A2 + A4: on a paid USDC dividend round, release the creator's fee escrow (+ one IPO retention
 * tranche) from pool_state to their wallet. creator-market-v2.release_creator_funds.
 */
export async function releaseCreatorFunds(params: {
  creatorWallet: string;
  creatorMint: string;
  round: number;
  year: number;
  trancheLamports: bigint;
}): Promise<string> {
  const provider = getProvider();
  const connection = provider.connection;
  const marketProgram = getCreatorMarketV2Program(provider);
  const admin = getAdminKeypair();

  const mintPk = new PublicKey(params.creatorMint);
  const creatorWalletPk = new PublicKey(params.creatorWallet);
  const yearLE = Buffer.alloc(2);
  yearLE.writeUInt16LE(params.year);

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_v2")],
    marketProgram.programId
  );
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state_v2"), mintPk.toBuffer()],
    marketProgram.programId
  );
  const [releaseRecordPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("creator_release_v2"), mintPk.toBuffer(), Buffer.from([params.round]), yearLE],
    marketProgram.programId
  );

  // #14C: a prior attempt may have landed on-chain (releaseRecord created, lamports
  // transferred) while the backend confirmation timed out — re-running would re-allocate
  // the existing PDA → System Program "Allocate: already in use" / 0x0. Detect existence
  // and return a sentinel so the caller can clear the failed-flag without retrying forever.
  const existing = await connection.getAccountInfo(releaseRecordPda);
  if (existing) {
    logger.info(
      "[Solana] releaseCreatorFunds already done for round=%d year=%d (releaseRecord %s exists), skipping",
      params.round,
      params.year,
      releaseRecordPda.toBase58()
    );
    return "already_released";
  }

  const ddProgramId = getDividendDistributorProgram(provider).programId;
  const distributorPda = ddDistributorPda(mintPk, params.round, params.year, ddProgramId);

  const ix = await (marketProgram.methods as any)
    .releaseCreatorFunds(params.round, params.year, new BN(params.trancheLamports.toString()))
    .accounts({
      caller: admin.publicKey,
      globalConfig: globalConfigPda,
      poolState: poolStatePda,
      creatorWallet: creatorWalletPk,
      distributor: distributorPda,
      releaseRecord: releaseRecordPda,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const txObj = new Transaction();
  txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(connection, txObj, [admin], "releaseCreatorFunds");
  logger.info("[Solana] releaseCreatorFunds TX: %s (round=%d year=%d)", tx, params.round, params.year);
  return tx;
}

/** Default path: sweep fee escrow (+ IPO tranche) into the default wSOL distributor vault. */
export async function sweepDefaultToDistributor(params: {
  creatorMint: string;
  round: number;
  year: number;
  trancheLamports: bigint;
}): Promise<string> {
  const provider = getProvider();
  const connection = provider.connection;
  const marketProgram = getCreatorMarketV2Program(provider);
  const admin = getAdminKeypair();

  const mintPk = new PublicKey(params.creatorMint);
  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global_v2")],
    marketProgram.programId
  );
  const [poolStatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_state_v2"), mintPk.toBuffer()],
    marketProgram.programId
  );
  const ddProgramId = getDividendDistributorProgram(provider).programId;
  const distributorPda = ddDistributorPda(mintPk, params.round, params.year, ddProgramId);
  const vaultWsolAta = getAssociatedTokenAddressSync(WSOL_MINT, distributorPda, true, TOKEN_PROGRAM_ID);

  const ix = await (marketProgram.methods as any)
    .sweepDefaultToDistributor(params.round, params.year, new BN(params.trancheLamports.toString()))
    .accounts({
      caller: admin.publicKey,
      globalConfig: globalConfigPda,
      poolState: poolStatePda,
      distributor: distributorPda,
      vaultWsolAta,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const txObj = new Transaction();
  txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(connection, txObj, [admin], "sweepDefaultToDistributor");
  logger.info("[Solana] sweepDefaultToDistributor TX: %s", tx);
  return tx;
}

/** Open the claim window on a default (wSOL) distributor. dividend_distributor.mark_funded. */
export async function markDistributorFunded(params: {
  creatorMint: string;
  round: number;
  year: number;
}): Promise<string> {
  const provider = getProvider();
  const connection = provider.connection;
  const program = getDividendDistributorProgram(provider);
  const admin = getAdminKeypair();

  const mintPk = new PublicKey(params.creatorMint);
  const distributorPda = ddDistributorPda(mintPk, params.round, params.year, program.programId);
  const vaultWsolAta = getAssociatedTokenAddressSync(WSOL_MINT, distributorPda, true, TOKEN_PROGRAM_ID);

  const ix = await (program.methods as any)
    .markFunded()
    .accounts({
      caller: admin.publicKey,
      distributor: distributorPda,
      vault: vaultWsolAta,
    })
    .instruction();

  const txObj = new Transaction();
  txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(connection, txObj, [admin], "markDistributorFunded");
  logger.info("[Solana] markDistributorFunded TX: %s", tx);
  return tx;
}

/** Burn a vesting tranche on default. full=true burns ALL remaining (A5, after 3 defaults). */
export async function burnVestingTranche(params: {
  creatorMint: string;
  vestingAccountPda: string;
  round: number;
  year: number;
  full?: boolean;
}): Promise<string> {
  const provider = getProvider();
  const connection = provider.connection;
  const program = getVestingProgram(provider);
  const admin = getAdminKeypair();

  const mintPk = new PublicKey(params.creatorMint);
  const vestingAccountPk = new PublicKey(params.vestingAccountPda);
  const yearLE = Buffer.alloc(2);
  yearLE.writeUInt16LE(params.year);

  const [vestingConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting_config")],
    program.programId
  );
  const [vestingBurnPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("vesting_burn"), vestingAccountPk.toBuffer(), Buffer.from([params.round]), yearLE],
    program.programId
  );
  const ddProgramId = getDividendDistributorProgram(provider).programId;
  const distributorPda = ddDistributorPda(mintPk, params.round, params.year, ddProgramId);
  const vault = getAssociatedTokenAddressSync(mintPk, vestingAccountPk, true, TOKEN_2022_PROGRAM_ID);

  const method = params.full ? "burnRemaining" : "burnTranche";
  const ix = await (program.methods as any)
    [method](params.round, params.year)
    .accounts({
      admin: admin.publicKey,
      vestingConfig: vestingConfigPda,
      vestingAccount: vestingAccountPk,
      distributor: distributorPda,
      vestingBurn: vestingBurnPda,
      vault,
      mint: mintPk,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();

  const txObj = new Transaction();
  txObj.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 100_000 }));
  txObj.add(ix);
  const tx = await sendAndConfirmPolling(connection, txObj, [admin], method);
  logger.info("[Vesting] %s TX: %s (round=%d year=%d)", method, tx, params.round, params.year);
  return tx;
}
