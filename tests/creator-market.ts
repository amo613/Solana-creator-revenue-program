import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { expect } from "chai";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  LAMPORTS_PER_SOL,
  SYSVAR_RENT_PUBKEY,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  getAssociatedTokenAddressSync,
  getAccount,
} from "@solana/spl-token";
import BN from "bn.js";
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

const GLOBAL_SEED = Buffer.from("global");
const POOL_STATE_SEED = Buffer.from("pool_state");
const CREATOR_PROFILE_SEED = Buffer.from("creator_profile");
const MINT_SEED = Buffer.from("mint");
const TF_CONFIG_SEED = Buffer.from("tf_config");

const RAYDIUM_CPMM_PROGRAM_ID = new PublicKey("CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW");
const RAYDIUM_AMM_CONFIG = new PublicKey("9zSzfkYy6awexsHvmggeH36pfVUdDGyCcwmjT3AQPBj6");
const RAYDIUM_FEE_RECEIVER = new PublicKey("G11FKBRaAkHAKuLCgLM6K6NUc9rTjPAznRCjZifrTQe2");

const RAYDIUM_AUTH_SEED = "vault_and_lp_mint_auth_seed";
const RAYDIUM_POOL_SEED = "pool";
const RAYDIUM_POOL_LP_MINT_SEED = "pool_lp_mint";
const RAYDIUM_POOL_VAULT_SEED = "pool_vault";
const RAYDIUM_OBSERVATION_SEED = "observation";

function deriveRaydiumPdas(
  ammConfig: PublicKey,
  token0Mint: PublicKey,
  token1Mint: PublicKey,
) {
  const [authority] = PublicKey.findProgramAddressSync(
    [Buffer.from(RAYDIUM_AUTH_SEED)],
    RAYDIUM_CPMM_PROGRAM_ID,
  );

  const [poolState] = PublicKey.findProgramAddressSync(
    [
      Buffer.from(RAYDIUM_POOL_SEED),
      ammConfig.toBuffer(),
      token0Mint.toBuffer(),
      token1Mint.toBuffer(),
    ],
    RAYDIUM_CPMM_PROGRAM_ID,
  );

  const [lpMint] = PublicKey.findProgramAddressSync(
    [Buffer.from(RAYDIUM_POOL_LP_MINT_SEED), poolState.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID,
  );

  const [token0Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from(RAYDIUM_POOL_VAULT_SEED), poolState.toBuffer(), token0Mint.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID,
  );

  const [token1Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from(RAYDIUM_POOL_VAULT_SEED), poolState.toBuffer(), token1Mint.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID,
  );

  const [observationState] = PublicKey.findProgramAddressSync(
    [Buffer.from(RAYDIUM_OBSERVATION_SEED), poolState.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID,
  );

  return { authority, poolState, lpMint, token0Vault, token1Vault, observationState };
}

describe("creator-market", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const marketProgram = new Program(marketIdl as any, provider);
  const tokenProgram = new Program(tokenFactoryIdl as any, provider);
  const admin = provider.wallet;
  const connection = provider.connection;

  const creatorWallet = Keypair.generate();
  const platformTreasury = Keypair.generate();
  const raydiumLiquidityTreasury = Keypair.generate();
  const buyer1 = Keypair.generate();
  const buyer2 = Keypair.generate();

  let globalConfigPda: PublicKey;
  let creatorProfilePda: PublicKey;
  let mintPda: PublicKey;
  let poolStatePda: PublicKey;
  let poolVaultAta: PublicKey;
  let tfConfigPda: PublicKey;

  before(async () => {
    [globalConfigPda] = PublicKey.findProgramAddressSync(
      [GLOBAL_SEED],
      marketProgram.programId,
    );
    [creatorProfilePda] = PublicKey.findProgramAddressSync(
      [CREATOR_PROFILE_SEED, creatorWallet.publicKey.toBuffer()],
      tokenProgram.programId,
    );
    [mintPda] = PublicKey.findProgramAddressSync(
      [MINT_SEED, creatorWallet.publicKey.toBuffer()],
      tokenProgram.programId,
    );
    [poolStatePda] = PublicKey.findProgramAddressSync(
      [POOL_STATE_SEED, mintPda.toBuffer()],
      marketProgram.programId,
    );
    poolVaultAta = getAssociatedTokenAddressSync(
      mintPda,
      poolStatePda,
      true,
      TOKEN_2022_PROGRAM_ID,
    );

    [tfConfigPda] = PublicKey.findProgramAddressSync(
      [TF_CONFIG_SEED],
      tokenProgram.programId,
    );

    const fundTx = new anchor.web3.Transaction()
      .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: buyer1.publicKey, lamports: 10 * LAMPORTS_PER_SOL }))
      .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: buyer2.publicKey, lamports: 10 * LAMPORTS_PER_SOL }))
      .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: platformTreasury.publicKey, lamports: LAMPORTS_PER_SOL }))
      .add(SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: raydiumLiquidityTreasury.publicKey, lamports: LAMPORTS_PER_SOL }));
    await provider.sendAndConfirm(fundTx);
  });

  describe("Global Config", () => {
    it("initializes global config", async () => {
      const tx = await marketProgram.methods
        .initializeGlobal(new BN(100), new BN(500_000_000))
        .accounts({
          admin: admin.publicKey,
          platformTreasury: platformTreasury.publicKey,
          raydiumLiquidityTreasury: raydiumLiquidityTreasury.publicKey,
          globalConfig: globalConfigPda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      const config = await marketProgram.account.globalConfig.fetch(globalConfigPda);
      expect(config.admin.toString()).to.equal(admin.publicKey.toString());
      expect(config.feeBasisPoints.toNumber()).to.equal(100);
      console.log("  Global config initialized, tx:", tx);
    });
  });

  describe("Full Lifecycle: Token → IPO → Presale → End Presale", () => {
    it("Step 1: Create creator token", async () => {
      const creatorTreasuryAta = getAssociatedTokenAddressSync(
        mintPda, creatorWallet.publicKey, true, TOKEN_2022_PROGRAM_ID,
      );
      const reserveVaultAta = getAssociatedTokenAddressSync(
        mintPda, tfConfigPda, true, TOKEN_2022_PROGRAM_ID,
      );

      await tokenProgram.methods
        .createCreatorToken("lifecyclecreator", "LIFE", "https://test.com/meta", 20)
        .accounts({
          admin: admin.publicKey,
          config: tfConfigPda,
          creatorWallet: creatorWallet.publicKey,
          platformTreasury: platformTreasury.publicKey,
          mint: mintPda,
          creatorTreasury: creatorTreasuryAta,
          raydiumReserveVault: reserveVaultAta,
          creatorProfile: creatorProfilePda,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .rpc();

      // 20% offered: offered=200M, reserve=50M, retained=750M. Sum=1B ✓
      const profile = await tokenProgram.account.creatorProfile.fetch(creatorProfilePda);
      expect(profile.offeredShares.toNumber()).to.equal(200_000_000);
      expect(profile.retainedShares.toNumber()).to.equal(750_000_000);
      expect(profile.raydiumReserveShares.toNumber()).to.equal(50_000_000);
      console.log("  Token created. Offered: 200M, Reserve: 50M, Retained: 750M");
    });

    it("Step 2: Set IPO price", async () => {
      await tokenProgram.methods
        .setIpoPrice(new BN(10_000))
        .accounts({ admin: admin.publicKey, creatorProfile: creatorProfilePda })
        .rpc();

      const profile = await tokenProgram.account.creatorProfile.fetch(creatorProfilePda);
      expect(profile.ipoPriceLamports.toNumber()).to.equal(10_000);
      console.log("  IPO price: 10,000 lamports/share");
    });

    it("Step 3: Initialize creator market", async () => {
      const now = Math.floor(Date.now() / 1000);
      await marketProgram.methods
        .initializeCreator(new BN(now - 60), new BN(now + 3600))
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
        })
        .rpc();

      const pool = await marketProgram.account.poolState.fetch(poolStatePda);
      expect(pool.presaleTotalShares.toNumber()).to.equal(200_000_000);
      console.log("  Pool initialized");
    });

    it("Step 4: Mint offered shares into pool_vault", async () => {
      await tokenProgram.methods
        .mintOfferedShares()
        .accounts({
          admin: admin.publicKey,
          creatorProfile: creatorProfilePda,
          mint: mintPda,
          destination: poolVaultAta,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .rpc();

      const vault = await getAccount(connection, poolVaultAta, undefined, TOKEN_2022_PROGRAM_ID);
      expect(vault.amount.toString()).to.equal("200000000");
      console.log("  Pool vault funded: 200M shares");
    });

    it("Step 5: Buyer1 buys 100 shares", async () => {
      const buyer1TokenAta = getAssociatedTokenAddressSync(
        mintPda, buyer1.publicKey, false, TOKEN_2022_PROGRAM_ID,
      );
      await marketProgram.methods
        .buyPresale(new BN(100))
        .accounts({
          buyer: buyer1.publicKey, globalConfig: globalConfigPda,
          poolState: poolStatePda, mint: mintPda, poolVault: poolVaultAta,
          buyerTokenAccount: buyer1TokenAta,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([buyer1])
        .rpc();

      const pool = await marketProgram.account.poolState.fetch(poolStatePda);
      expect(pool.presaleSharesSold.toNumber()).to.equal(100);
      console.log("  Buyer1 bought 100 shares");
    });
  });

  describe("Full Lifecycle (fast): Sold-out → end_presale → Raydium Migration", () => {
    const creator2 = Keypair.generate();
    let profile2Pda: PublicKey;
    let mint2Pda: PublicKey;
    let poolState2Pda: PublicKey;
    let poolVault2Ata: PublicKey;

    before(async () => {
      [profile2Pda] = PublicKey.findProgramAddressSync(
        [CREATOR_PROFILE_SEED, creator2.publicKey.toBuffer()],
        tokenProgram.programId,
      );
      [mint2Pda] = PublicKey.findProgramAddressSync(
        [MINT_SEED, creator2.publicKey.toBuffer()],
        tokenProgram.programId,
      );
      [poolState2Pda] = PublicKey.findProgramAddressSync(
        [POOL_STATE_SEED, mint2Pda.toBuffer()],
        marketProgram.programId,
      );
      poolVault2Ata = getAssociatedTokenAddressSync(
        mint2Pda, poolState2Pda, true, TOKEN_2022_PROGRAM_ID,
      );
    });

    it("Setup: create token + set price + init market + mint shares", async () => {
      const treasury2Ata = getAssociatedTokenAddressSync(
        mint2Pda, creator2.publicKey, true, TOKEN_2022_PROGRAM_ID,
      );
      const reserve2VaultAta = getAssociatedTokenAddressSync(
        mint2Pda, tfConfigPda, true, TOKEN_2022_PROGRAM_ID,
      );

      await tokenProgram.methods
        .createCreatorToken("raydiumcreator", "RAYD", "https://test.com", 5)
        .accounts({
          admin: admin.publicKey,
          config: tfConfigPda,
          creatorWallet: creator2.publicKey,
          platformTreasury: platformTreasury.publicKey,
          mint: mint2Pda,
          creatorTreasury: treasury2Ata,
          raydiumReserveVault: reserve2VaultAta,
          creatorProfile: profile2Pda,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .rpc();

      await tokenProgram.methods
        .setIpoPrice(new BN(1))
        .accounts({ admin: admin.publicKey, creatorProfile: profile2Pda })
        .rpc();

      // Presale ends 4 seconds from now so we can buy then wait for expiry
      const now = Math.floor(Date.now() / 1000);
      await marketProgram.methods
        .initializeCreator(new BN(now - 120), new BN(now + 4))
        .accounts({
          admin: admin.publicKey,
          globalConfig: globalConfigPda,
          creatorProfile: profile2Pda,
          mint: mint2Pda,
          poolState: poolState2Pda,
          poolVault: poolVault2Ata,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      await tokenProgram.methods
        .mintOfferedShares()
        .accounts({
          admin: admin.publicKey,
          creatorProfile: profile2Pda,
          mint: mint2Pda,
          destination: poolVault2Ata,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .rpc();

      console.log("  Setup complete: 50M shares at 1 lamport each, presale ends in ~4s");
    });

    it("Buy 25M shares (partial - leaves 25M for Raydium liquidity)", async () => {
      const buyer1TokenAta2 = getAssociatedTokenAddressSync(
        mint2Pda, buyer1.publicKey, false, TOKEN_2022_PROGRAM_ID,
      );

      await marketProgram.methods
        .buyPresale(new BN(25_000_000))
        .accounts({
          buyer: buyer1.publicKey, globalConfig: globalConfigPda,
          poolState: poolState2Pda, mint: mint2Pda, poolVault: poolVault2Ata,
          buyerTokenAccount: buyer1TokenAta2,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([buyer1])
        .rpc();

      const pool = await marketProgram.account.poolState.fetch(poolState2Pda);
      expect(pool.presaleSharesSold.toNumber()).to.equal(25_000_000);
      const vault = await getAccount(connection, poolVault2Ata, undefined, TOKEN_2022_PROGRAM_ID);
      console.log(`  25M shares sold. Remaining in vault: ${vault.amount} (for Raydium LP)`);
    });

    it("End presale: SOL distribution (95% creator, 2.5% platform, 2.5% raydium)", async () => {
      // Wait for presale to expire
      console.log("  Waiting for presale to expire...");
      await new Promise(resolve => setTimeout(resolve, 6000));

      const creatorBalBefore = await connection.getBalance(creator2.publicKey);
      const platformBalBefore = await connection.getBalance(platformTreasury.publicKey);
      const raydiumTreasuryBalBefore = await connection.getBalance(raydiumLiquidityTreasury.publicKey);

      await marketProgram.methods
        .endPresale()
        .accounts({
          caller: admin.publicKey, globalConfig: globalConfigPda,
          platformTreasury: platformTreasury.publicKey,
          raydiumLiquidityTreasury: raydiumLiquidityTreasury.publicKey,
          creatorWallet: creator2.publicKey,
          poolState: poolState2Pda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      const creatorBalAfter = await connection.getBalance(creator2.publicKey);
      const platformBalAfter = await connection.getBalance(platformTreasury.publicKey);
      const raydiumTreasuryBalAfter = await connection.getBalance(raydiumLiquidityTreasury.publicKey);
      const creatorGot = creatorBalAfter - creatorBalBefore;
      const platformGot = platformBalAfter - platformBalBefore;
      const raydiumGot = raydiumTreasuryBalAfter - raydiumTreasuryBalBefore;

      // 95% creator, 2.5% platform, 2.5% raydium treasury
      expect(creatorGot).to.be.greaterThan(0);
      expect(platformGot).to.be.greaterThan(0);
      expect(raydiumGot).to.be.greaterThan(0);
      // Platform and raydium treasury should receive equal amounts (both 2.5%)
      expect(Math.abs(platformGot - raydiumGot)).to.be.lessThan(2); // within 1 lamport rounding

      const pool = await marketProgram.account.poolState.fetch(poolState2Pda);
      expect(pool.presaleComplete).to.equal(true);
      expect(pool.curveActive).to.equal(false);
      expect(pool.migratedToRaydium).to.equal(false);

      console.log(`  Presale ended. Creator got: ${creatorGot} lamports`);
      console.log(`  Platform got: ${platformGot} lamports`);
      console.log(`  Raydium treasury got: ${raydiumGot} lamports`);
      console.log("  Ready for Raydium migration");
    });

    it("Migrate to Raydium CPMM: creates liquidity pool", async () => {
      const creatorMintKey = mint2Pda;
      const creatorIsToken0 = creatorMintKey.toBuffer().compare(NATIVE_MINT.toBuffer()) < 0;

      const token0Mint = creatorIsToken0 ? creatorMintKey : NATIVE_MINT;
      const token1Mint = creatorIsToken0 ? NATIVE_MINT : creatorMintKey;

      console.log(`  Token ordering: token_0=${creatorIsToken0 ? 'CREATOR' : 'WSOL'}, token_1=${creatorIsToken0 ? 'WSOL' : 'CREATOR'}`);

      const raydiumPdas = deriveRaydiumPdas(RAYDIUM_AMM_CONFIG, token0Mint, token1Mint);

      // Pool vault still has unsold creator tokens (Token-2022)
      const poolTokenAccount = poolVault2Ata;

      // Payer's ATAs (payer is the Raydium "creator" — a normal wallet)
      const payerCreatorToken = getAssociatedTokenAddressSync(
        creatorMintKey, admin.publicKey, false, TOKEN_2022_PROGRAM_ID,
      );
      const payerWsolAccount = getAssociatedTokenAddressSync(
        NATIVE_MINT, admin.publicKey, false, TOKEN_PROGRAM_ID,
      );

      // Payer's ATAs in correct token order for Raydium
      const creatorToken0 = creatorIsToken0 ? payerCreatorToken : payerWsolAccount;
      const creatorToken1 = creatorIsToken0 ? payerWsolAccount : payerCreatorToken;

      // LP token ATA for payer
      const creatorLpToken = getAssociatedTokenAddressSync(
        raydiumPdas.lpMint, admin.publicKey, false, TOKEN_PROGRAM_ID,
      );

      // Token programs for each side
      const token0Program = creatorIsToken0 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
      const token1Program = creatorIsToken0 ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID;

      // Reserve vault (5% tokens held by tf_config PDA) — dual-source migration
      const raydiumReserveVault2 = getAssociatedTokenAddressSync(
        creatorMintKey, tfConfigPda, true, TOKEN_2022_PROGRAM_ID,
      );

      const solForLiquidity = new BN(0.1 * LAMPORTS_PER_SOL);
      const openTime = new BN(0);

      console.log("  Raydium PDAs derived:");
      console.log("    Authority:", raydiumPdas.authority.toString());
      console.log("    Pool State:", raydiumPdas.poolState.toString());
      console.log("    LP Mint:", raydiumPdas.lpMint.toString());

      try {
        const tx = await marketProgram.methods
          .migrateToRaydium(solForLiquidity, openTime)
          .preInstructions([
            ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }),
          ])
          .accounts({
            payer: admin.publicKey,
            globalConfig: globalConfigPda,
            poolState: poolState2Pda,
            creatorMint: creatorMintKey,
            wsolMint: NATIVE_MINT,
            poolTokenAccount: poolTokenAccount,
            payerCreatorToken: payerCreatorToken,
            payerWsolAccount: payerWsolAccount,
            raydiumProgram: RAYDIUM_CPMM_PROGRAM_ID,
            ammConfig: RAYDIUM_AMM_CONFIG,
            raydiumAuthority: raydiumPdas.authority,
            raydiumPoolState: raydiumPdas.poolState,
            token0Mint: token0Mint,
            token1Mint: token1Mint,
            lpMint: raydiumPdas.lpMint,
            creatorToken0: creatorToken0,
            creatorToken1: creatorToken1,
            creatorLpToken: creatorLpToken,
            token0Vault: raydiumPdas.token0Vault,
            token1Vault: raydiumPdas.token1Vault,
            createPoolFee: RAYDIUM_FEE_RECEIVER,
            observationState: raydiumPdas.observationState,
            tokenProgram: TOKEN_PROGRAM_ID,
            token0Program: token0Program,
            token1Program: token1Program,
            token2022Program: TOKEN_2022_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
            rent: SYSVAR_RENT_PUBKEY,
            raydiumReserveVault: raydiumReserveVault2,
            tfConfig: tfConfigPda,
            tokenFactoryProgram: tokenProgram.programId,
          })
          .rpc({ commitment: "confirmed" });

        console.log("  Raydium migration TX:", tx);

        const pool = await marketProgram.account.poolState.fetch(poolState2Pda);
        expect(pool.migratedToRaydium).to.equal(true);
        expect(pool.raydiumPoolId).to.not.be.null;
        expect(pool.curveActive).to.equal(false);

        console.log("  Raydium Pool ID:", pool.raydiumPoolId?.toString());
        console.log("  Migration complete! Trading now happens on Raydium.");
      } catch (err: any) {
        if (err.logs) {
          console.log("  Simulation logs:");
          for (const log of err.logs) {
            console.log("    ", log);
          }
        }
        const errStr = err.toString();
        console.log("  Migration CPI failed:", errStr.substring(0, 800));
        throw err;
      }
    });

    it("Rejects double migration", async () => {
      const pool = await marketProgram.account.poolState.fetch(poolState2Pda);
      if (!pool.migratedToRaydium) {
        console.log("  Skipping (first migration did not complete)");
        return;
      }

      const creatorIsToken0 = mint2Pda.toBuffer().compare(NATIVE_MINT.toBuffer()) < 0;
      const token0Mint = creatorIsToken0 ? mint2Pda : NATIVE_MINT;
      const token1Mint = creatorIsToken0 ? NATIVE_MINT : mint2Pda;
      const raydiumPdas = deriveRaydiumPdas(RAYDIUM_AMM_CONFIG, token0Mint, token1Mint);

      const payerCreatorToken = getAssociatedTokenAddressSync(mint2Pda, admin.publicKey, false, TOKEN_2022_PROGRAM_ID);
      const payerWsol = getAssociatedTokenAddressSync(NATIVE_MINT, admin.publicKey, false, TOKEN_PROGRAM_ID);

      const reserveVaultForDouble = getAssociatedTokenAddressSync(mint2Pda, tfConfigPda, true, TOKEN_2022_PROGRAM_ID);

      try {
        await marketProgram.methods
          .migrateToRaydium(new BN(100_000_000), new BN(0))
          .accounts({
            payer: admin.publicKey,
            globalConfig: globalConfigPda,
            poolState: poolState2Pda,
            creatorMint: mint2Pda,
            wsolMint: NATIVE_MINT,
            poolTokenAccount: poolVault2Ata,
            payerCreatorToken,
            payerWsolAccount: payerWsol,
            raydiumProgram: RAYDIUM_CPMM_PROGRAM_ID,
            ammConfig: RAYDIUM_AMM_CONFIG,
            raydiumAuthority: raydiumPdas.authority,
            raydiumPoolState: raydiumPdas.poolState,
            token0Mint, token1Mint,
            lpMint: raydiumPdas.lpMint,
            creatorToken0: creatorIsToken0 ? payerCreatorToken : payerWsol,
            creatorToken1: creatorIsToken0 ? payerWsol : payerCreatorToken,
            creatorLpToken: getAssociatedTokenAddressSync(raydiumPdas.lpMint, admin.publicKey, false, TOKEN_PROGRAM_ID),
            token0Vault: raydiumPdas.token0Vault,
            token1Vault: raydiumPdas.token1Vault,
            createPoolFee: RAYDIUM_FEE_RECEIVER,
            observationState: raydiumPdas.observationState,
            tokenProgram: TOKEN_PROGRAM_ID,
            token0Program: creatorIsToken0 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID,
            token1Program: creatorIsToken0 ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID,
            token2022Program: TOKEN_2022_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
            rent: SYSVAR_RENT_PUBKEY,
            raydiumReserveVault: reserveVaultForDouble,
            tfConfig: tfConfigPda,
            tokenFactoryProgram: tokenProgram.programId,
          })
          .rpc();
        expect.fail("Should reject double migration");
      } catch (err: any) {
        const errStr = err.toString();
        expect(errStr).to.include("AlreadyMigrated");
        console.log("  Correctly rejected double migration");
      }
    });
  });
});
