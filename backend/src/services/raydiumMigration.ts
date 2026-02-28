import {
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  ComputeBudgetProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import type { AnchorProvider, Program } from "@coral-xyz/anchor";
import BN from "bn.js";

// Devnet Raydium CPMM. Deploy creator-market with --features devnet for Devnet.
const RAYDIUM_CPMM_PROGRAM_ID = new PublicKey(
  "CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW"
);
const RAYDIUM_AMM_CONFIG = new PublicKey(
  "9zSzfkYy6awexsHvmggeH36pfVUdDGyCcwmjT3AQPBj6"
);
const RAYDIUM_FEE_RECEIVER = new PublicKey(
  "G11FKBRaAkHAKuLCgLM6K6NUc9rTjPAznRCjZifrTQe2"
);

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
 * Calls migrateToRaydium for a creator pool after presale has ended.
 * Uses same account derivation as tests/devnet-e2e.ts (Step 8).
 */
export async function runMigrateToRaydium(
  creatorMint: PublicKey,
  poolStatePda: PublicKey,
  marketProgram: Program,
  provider: AnchorProvider
): Promise<string> {
  const payer = provider.wallet.publicKey;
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

  const solForLiquidity = new BN(0.1 * LAMPORTS_PER_SOL);
  const openTime = new BN(0);

  const tx = await (marketProgram.methods as any)
    .migrateToRaydium(solForLiquidity, openTime)
    .preInstructions([
      ComputeBudgetProgram.setComputeUnitLimit({ units: 500_000 }),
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
    })
    .rpc({ commitment: "confirmed" });

  return tx;
}
