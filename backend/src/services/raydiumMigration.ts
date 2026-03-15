import {
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  ComputeBudgetProgram,
  LAMPORTS_PER_SOL,
  Transaction,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferInstruction,
  getAccount,
} from "@solana/spl-token";
import { Program as AnchorProgram, AnchorProvider } from "@coral-xyz/anchor";
import type { Program } from "@coral-xyz/anchor";
import BN from "bn.js";
import prisma from "../config/database";
import logger from "../config/logger";

// Devnet Raydium CPMM. Deploy creator-market with --features devnet for Devnet.
const RAYDIUM_CPMM_PROGRAM_ID = new PublicKey(
  "DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb"
);
const RAYDIUM_AMM_CONFIG = new PublicKey(
  "5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy"
);
const RAYDIUM_FEE_RECEIVER = new PublicKey(
  "3oE58BKVt8KuYkGxx8zBojugnymWmBiyafWgMrnb6eYy"
);

// Token-factory program ID (must match Anchor.toml)
const TOKEN_FACTORY_PROGRAM_ID = new PublicKey(
  process.env.TOKEN_FACTORY_PROGRAM_ID ??
    "GQMffNVUcTZRVuqDZJrpYdPWopN7qEZsBs5wiYjXRGc6"
);

function getTokenFactoryProgram(provider: AnchorProvider): Program {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const idl = require("../idl/token_factory.json");
  return new AnchorProgram(idl, provider);
}

/** Derive the TokenFactoryConfig PDA (tf_config) from the token-factory program */
function deriveTfConfigPda(): PublicKey {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("tf_config")],
    TOKEN_FACTORY_PROGRAM_ID
  );
  return pda;
}

/** Derive the Raydium reserve vault ATA: ATA(tf_config_pda, creator_mint, token_2022) */
function deriveRaydiumReserveVault(creatorMint: PublicKey): PublicKey {
  const tfConfig = deriveTfConfigPda();
  return getAssociatedTokenAddressSync(
    creatorMint,
    tfConfig,
    true,
    TOKEN_2022_PROGRAM_ID
  );
}

function deriveRaydiumPdas(
  ammConfig: PublicKey,
  token0Mint: PublicKey,
  token1Mint: PublicKey
) {
  const [authority] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault_and_lp_mint_auth_seed")],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [poolState] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("pool"),
      ammConfig.toBuffer(),
      token0Mint.toBuffer(),
      token1Mint.toBuffer(),
    ],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [lpMint] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_lp_mint"), poolState.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [token0Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_vault"), poolState.toBuffer(), token0Mint.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [token1Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_vault"), poolState.toBuffer(), token1Mint.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [observationState] = PublicKey.findProgramAddressSync(
    [Buffer.from("observation"), poolState.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  return {
    authority,
    poolState,
    lpMint,
    token0Vault,
    token1Vault,
    observationState,
  };
}

/**
 * Calls token-factory::release_reserve_vault to transfer the 5% reserve tokens
 * from the tf_config PDA's ATA into the admin's creator-token ATA (payerCreatorToken).
 * Must be called BEFORE runMigrateToRaydium so the Raydium pool receives all tokens.
 * Idempotent: if the reserve vault is already empty the on-chain handler returns Ok.
 */
async function releaseReserveVaultForMigration(
  creatorMint: PublicKey,
  creatorWallet: PublicKey,
  provider: AnchorProvider
): Promise<void> {
  const tokenProgram = getTokenFactoryProgram(provider);
  const payer = provider.wallet.publicKey;

  const [tfConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("tf_config")],
    TOKEN_FACTORY_PROGRAM_ID
  );
  const [creatorProfilePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("creator_profile"), creatorWallet.toBuffer()],
    TOKEN_FACTORY_PROGRAM_ID
  );

  const reserveVault = getAssociatedTokenAddressSync(
    creatorMint,
    tfConfigPda,
    true,
    TOKEN_2022_PROGRAM_ID
  );
  // Destination: admin's ATA for the creator token (same as payerCreatorToken in migrate)
  const destination = getAssociatedTokenAddressSync(
    creatorMint,
    payer,
    false,
    TOKEN_2022_PROGRAM_ID
  );

  try {
    await (tokenProgram.methods as any)
      .releaseReserveVault()
      .accounts({
        admin: payer,
        config: tfConfigPda,
        creatorProfile: creatorProfilePda,
        mint: creatorMint,
        reserveVault: reserveVault,
        destinationOwner: payer,
        destination: destination,
        token2022Program: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .rpc({ commitment: "confirmed" });
    logger.info(
      "[RaydiumMigration] Released reserve vault for mint %s → destination %s",
      creatorMint.toBase58(),
      destination.toBase58()
    );
  } catch (err: any) {
    // If already empty the on-chain handler returns Ok (no throw).
    // Log and continue so migration can proceed.
    logger.warn(
      { err },
      "[RaydiumMigration] releaseReserveVault call failed (may be empty or legacy), continuing"
    );
  }
}

/**
 * Calls migrateToRaydium for a creator pool after presale has ended.
 * First releases the 5% reserve vault so all creator tokens land in payerCreatorToken,
 * then seeds the Raydium CPMM pool with both IPO remainder + reserve tokens.
 * Uses same account derivation as tests/devnet-e2e.ts (Step 8).
 */
export async function runMigrateToRaydium(
  creatorMint: PublicKey,
  poolStatePda: PublicKey,
  marketProgram: Program,
  provider: AnchorProvider,
  creatorWallet: PublicKey
): Promise<string> {
  const payer = provider.wallet.publicKey;

  // Step 0: Release the 5% reserve vault tokens into payer's creator-token ATA first.
  // This ensures the Raydium pool receives both IPO-remainder + reserve tokens.
  await releaseReserveVaultForMigration(creatorMint, creatorWallet, provider);

  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global")],
    marketProgram.programId
  );

  const poolVaultAta = getAssociatedTokenAddressSync(
    creatorMint,
    poolStatePda,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  const creatorIsToken0 =
    creatorMint.toBuffer().compare(NATIVE_MINT.toBuffer()) < 0;
  const token0Mint = creatorIsToken0 ? creatorMint : NATIVE_MINT;
  const token1Mint = creatorIsToken0 ? NATIVE_MINT : creatorMint;
  const raydiumPdas = deriveRaydiumPdas(
    RAYDIUM_AMM_CONFIG,
    token0Mint,
    token1Mint
  );

  const payerCreatorToken = getAssociatedTokenAddressSync(
    creatorMint,
    payer,
    false,
    TOKEN_2022_PROGRAM_ID
  );
  const payerWsolAccount = getAssociatedTokenAddressSync(
    NATIVE_MINT,
    payer,
    false,
    TOKEN_PROGRAM_ID
  );
  const creatorToken0 = creatorIsToken0 ? payerCreatorToken : payerWsolAccount;
  const creatorToken1 = creatorIsToken0 ? payerWsolAccount : payerCreatorToken;
  const creatorLpToken = getAssociatedTokenAddressSync(
    raydiumPdas.lpMint,
    payer,
    false,
    TOKEN_PROGRAM_ID
  );
  const token0Program = creatorIsToken0
    ? TOKEN_2022_PROGRAM_ID
    : TOKEN_PROGRAM_ID;
  const token1Program = creatorIsToken0
    ? TOKEN_PROGRAM_ID
    : TOKEN_2022_PROGRAM_ID;

  // Reserve vault: ATA(tf_config_pda, creator_mint, token_2022)
  const raydiumReserveVault = deriveRaydiumReserveVault(creatorMint);
  const tfConfigPda = deriveTfConfigPda();

  const solForLiquidity = new BN(0.1 * LAMPORTS_PER_SOL);
  const openTime = new BN(0);

  const tx = await (marketProgram.methods as any)
    .migrateToRaydium(solForLiquidity, openTime)
    .preInstructions([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
    ])
    .accounts({
      payer,
      globalConfig: globalConfigPda,
      poolState: poolStatePda,
      creatorMint,
      wsolMint: NATIVE_MINT,
      poolTokenAccount: poolVaultAta,
      payerCreatorToken,
      payerWsolAccount,
      raydiumProgram: RAYDIUM_CPMM_PROGRAM_ID,
      ammConfig: RAYDIUM_AMM_CONFIG,
      raydiumAuthority: raydiumPdas.authority,
      raydiumPoolState: raydiumPdas.poolState,
      token0Mint,
      token1Mint,
      lpMint: raydiumPdas.lpMint,
      creatorToken0,
      creatorToken1,
      creatorLpToken,
      token0Vault: raydiumPdas.token0Vault,
      token1Vault: raydiumPdas.token1Vault,
      createPoolFee: RAYDIUM_FEE_RECEIVER,
      observationState: raydiumPdas.observationState,
      tokenProgram: TOKEN_PROGRAM_ID,
      token0Program,
      token1Program,
      token2022Program: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
      // New: dual-source reserve vault accounts
      raydiumReserveVault,
      tfConfig: tfConfigPda,
      tokenFactoryProgram: TOKEN_FACTORY_PROGRAM_ID,
    })
    .rpc({ commitment: "confirmed" });

  return tx;
}

/**
 * Transfers 50% of LP tokens from admin/payer ATA to creator's LP ATA.
 * Called as a post-step after runMigrateToRaydium confirms on-chain.
 * Idempotent: skips if creator.lpSplitDone is already true in DB.
 */
export async function splitLpTokens(
  creatorMint: PublicKey,
  creatorWallet: PublicKey,
  creatorId: string,
  provider: AnchorProvider
): Promise<void> {
  // Idempotency check
  const creator = await prisma.creator.findUnique({
    where: { id: creatorId },
    select: { lpSplitDone: true },
  });
  if (creator?.lpSplitDone) {
    logger.info("[LpSplit] Already done for creator %s, skipping", creatorId);
    return;
  }

  const payer = provider.wallet.publicKey;
  const connection = provider.connection;

  const creatorIsToken0 =
    creatorMint.toBuffer().compare(NATIVE_MINT.toBuffer()) < 0;
  const token0Mint = creatorIsToken0 ? creatorMint : NATIVE_MINT;
  const token1Mint = creatorIsToken0 ? NATIVE_MINT : creatorMint;
  const { lpMint } = deriveRaydiumPdas(RAYDIUM_AMM_CONFIG, token0Mint, token1Mint);

  // Admin's LP ATA (source)
  const adminLpAta = getAssociatedTokenAddressSync(lpMint, payer, false, TOKEN_PROGRAM_ID);

  // Creator's LP ATA (destination — may not exist yet)
  const creatorLpAta = getAssociatedTokenAddressSync(lpMint, creatorWallet, false, TOKEN_PROGRAM_ID);

  // Read admin LP balance
  let adminLpAccount;
  try {
    adminLpAccount = await getAccount(connection, adminLpAta, "confirmed", TOKEN_PROGRAM_ID);
  } catch (err) {
    logger.error({ err }, "[LpSplit] Admin LP ATA not found for creator %s", creatorId);
    return;
  }

  const totalLp = adminLpAccount.amount;
  if (totalLp === 0n) {
    logger.warn("[LpSplit] Admin LP balance is 0 for creator %s, skipping", creatorId);
    return;
  }

  const creatorShare = totalLp / 2n; // integer floor — admin retains remainder (1 token max)

  const tx = new Transaction();

  // Create creator LP ATA if it doesn't exist (admin pays rent)
  tx.add(
    createAssociatedTokenAccountIdempotentInstruction(
      payer,
      creatorLpAta,
      creatorWallet,
      lpMint,
      TOKEN_PROGRAM_ID
    )
  );

  // Transfer 50% LP tokens to creator (SPL Token path — LP is not Token-2022)
  tx.add(
    createTransferInstruction(
      adminLpAta,
      creatorLpAta,
      payer,
      creatorShare,
      [],
      TOKEN_PROGRAM_ID
    )
  );

  const sig = await provider.sendAndConfirm(tx, [], { commitment: "confirmed" });

  // Mark idempotency flag in DB
  await prisma.creator.update({
    where: { id: creatorId },
    data: { lpSplitDone: true },
  });

  logger.info(
    "[LpSplit] Transferred %s LP tokens to creator %s (tx: %s)",
    creatorShare.toString(),
    creatorId,
    sig
  );
}
