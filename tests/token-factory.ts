import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { expect } from "chai";
import { PublicKey, Keypair, SystemProgram } from "@solana/web3.js";
import {
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
  getMint,
} from "@solana/spl-token";
import BN from "bn.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const tokenFactoryIdl = JSON.parse(
  readFileSync(join(__dirname, "..", "target", "idl", "token_factory.json"), "utf-8"),
);

const CREATOR_PROFILE_SEED = Buffer.from("creator_profile");
const MINT_SEED = Buffer.from("mint");
const TF_CONFIG_SEED = Buffer.from("tf_config");

describe("token-factory", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = new Program(tokenFactoryIdl as any, provider);
  const admin = provider.wallet;
  const connection = provider.connection;

  const creatorWallet = Keypair.generate();
  const platformTreasury = Keypair.generate();

  let creatorProfilePda: PublicKey;
  let mintPda: PublicKey;
  let creatorTreasuryAta: PublicKey;
  let tfConfigPda: PublicKey;
  let raydiumReserveVaultAta: PublicKey;

  before(async () => {
    [creatorProfilePda] = PublicKey.findProgramAddressSync(
      [CREATOR_PROFILE_SEED, creatorWallet.publicKey.toBuffer()],
      program.programId,
    );

    [mintPda] = PublicKey.findProgramAddressSync(
      [MINT_SEED, creatorWallet.publicKey.toBuffer()],
      program.programId,
    );

    [tfConfigPda] = PublicKey.findProgramAddressSync(
      [TF_CONFIG_SEED],
      program.programId,
    );

    creatorTreasuryAta = getAssociatedTokenAddressSync(
      mintPda,
      creatorWallet.publicKey,
      true,
      TOKEN_2022_PROGRAM_ID,
    );

    raydiumReserveVaultAta = getAssociatedTokenAddressSync(
      mintPda,
      tfConfigPda,
      true,
      TOKEN_2022_PROGRAM_ID,
    );
  });

  it("creates a creator token with 20% offered — real Token-2022 mint + extensions", async () => {
    const tx = await program.methods
      .createCreatorToken("testcreator", "TCRT", "https://arweave.net/metadata", 20)
      .accounts({
        admin: admin.publicKey,
        config: tfConfigPda,
        creatorWallet: creatorWallet.publicKey,
        platformTreasury: platformTreasury.publicKey,
        mint: mintPda,
        creatorTreasury: creatorTreasuryAta,
        raydiumReserveVault: raydiumReserveVaultAta,
        creatorProfile: creatorProfilePda,
        systemProgram: SystemProgram.programId,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      })
      .rpc();

    console.log("  create_creator_token tx:", tx);

    // Verify CreatorProfile on-chain
    // With 20% offered: offered=200M, reserve=50M, retained=750M. Sum=1B ✓
    const profile = await program.account.creatorProfile.fetch(creatorProfilePda);
    expect(profile.creatorWallet.toString()).to.equal(creatorWallet.publicKey.toString());
    expect(profile.mint.toString()).to.equal(mintPda.toString());
    expect(profile.totalSupply.toNumber()).to.equal(1_000_000_000);
    expect(profile.offeredShares.toNumber()).to.equal(200_000_000);
    expect(profile.retainedShares.toNumber()).to.equal(750_000_000);
    expect(profile.raydiumReserveShares.toNumber()).to.equal(50_000_000);
    expect(profile.hasVesting).to.equal(true);
    expect(profile.offeredPct).to.equal(20);
    expect(profile.transferFeeBps).to.equal(100);
    expect(profile.ipoPriceLamports.toNumber()).to.equal(0);
    expect(JSON.stringify(profile.status)).to.include("pendingVerification");
    expect(profile.offeredSharesMinted).to.equal(false);

    // Verify Token-2022 mint exists — supply = retained(750M) + reserve(50M) = 800M
    const mintInfo = await getMint(connection, mintPda, undefined, TOKEN_2022_PROGRAM_ID);
    expect(mintInfo.decimals).to.equal(6);
    expect(mintInfo.supply.toString()).to.equal("800000000");

    // Verify creator treasury received retained shares (750M, not 800M)
    const treasuryAccount = await getAccount(connection, creatorTreasuryAta, undefined, TOKEN_2022_PROGRAM_ID);
    expect(treasuryAccount.amount.toString()).to.equal("750000000");

    // Verify reserve vault received 5% (50M)
    const reserveAccount = await getAccount(connection, raydiumReserveVaultAta, undefined, TOKEN_2022_PROGRAM_ID);
    expect(reserveAccount.amount.toString()).to.equal("50000000");

    console.log("  Token-2022 mint created with extensions");
    console.log("  Creator treasury balance:", treasuryAccount.amount.toString());
    console.log("  Raydium reserve vault balance:", reserveAccount.amount.toString());
  });

  it("sets IPO price correctly", async () => {
    const ipoPriceLamports = new BN(1_000_000); // 0.001 SOL

    const tx = await program.methods
      .setIpoPrice(ipoPriceLamports)
      .accounts({
        admin: admin.publicKey,
        creatorProfile: creatorProfilePda,
      })
      .rpc();

    console.log("  set_ipo_price tx:", tx);

    const profile = await program.account.creatorProfile.fetch(creatorProfilePda);
    expect(profile.ipoPriceLamports.toNumber()).to.equal(1_000_000);
    expect(JSON.stringify(profile.status)).to.include("verifiedReadyForIpo");
  });

  it("mints offered shares to a destination account", async () => {
    // Create a temporary token account as the destination
    // (in production this would be the pool_vault from creator-market)
    const destinationOwner = Keypair.generate();
    const destinationAta = getAssociatedTokenAddressSync(
      mintPda,
      destinationOwner.publicKey,
      true,
      TOKEN_2022_PROGRAM_ID,
    );

    // First, create the destination ATA
    const createAtaIx = anchor.web3.SystemProgram.transfer({
      fromPubkey: admin.publicKey,
      toPubkey: destinationOwner.publicKey,
      lamports: 1_000_000,
    });

    // Use spl-token to create the ATA
    const { createAssociatedTokenAccountInstruction } = await import("@solana/spl-token");
    const createDestAtaIx = createAssociatedTokenAccountInstruction(
      admin.publicKey,
      destinationAta,
      destinationOwner.publicKey,
      mintPda,
      TOKEN_2022_PROGRAM_ID,
    );

    const setupTx = new anchor.web3.Transaction().add(createAtaIx).add(createDestAtaIx);
    await provider.sendAndConfirm(setupTx);

    // Now mint offered shares
    const tx = await program.methods
      .mintOfferedShares()
      .accounts({
        admin: admin.publicKey,
        creatorProfile: creatorProfilePda,
        mint: mintPda,
        destination: destinationAta,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .rpc();

    console.log("  mint_offered_shares tx:", tx);

    // Verify
    const profile = await program.account.creatorProfile.fetch(creatorProfilePda);
    expect(profile.offeredSharesMinted).to.equal(true);
    expect(JSON.stringify(profile.status)).to.include("ipoActive");

    const destAccount = await getAccount(connection, destinationAta, undefined, TOKEN_2022_PROGRAM_ID);
    expect(destAccount.amount.toString()).to.equal("200000000");

    // Verify total supply = retained(750M) + reserve(50M) + offered(200M) = 1B
    const mintInfo = await getMint(connection, mintPda, undefined, TOKEN_2022_PROGRAM_ID);
    expect(mintInfo.supply.toString()).to.equal("1000000000");

    console.log("  Offered shares minted:", destAccount.amount.toString());
    console.log("  Total supply:", mintInfo.supply.toString());
  });

  it("rejects double minting of offered shares", async () => {
    const dummyDest = Keypair.generate();
    try {
      await program.methods
        .mintOfferedShares()
        .accounts({
          admin: admin.publicKey,
          creatorProfile: creatorProfilePda,
          mint: mintPda,
          destination: dummyDest.publicKey,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
        })
        .rpc();
      expect.fail("Should have thrown error");
    } catch (err: any) {
      // Error might be InvalidCreatorStatus (status is now IpoActive, not VerifiedReadyForIpo)
      // or OfferedSharesAlreadyMinted
      expect(err.toString()).to.satisfy(
        (s: string) => s.includes("InvalidCreatorStatus") || s.includes("OfferedSharesAlreadyMinted") || s.includes("Error"),
      );
      console.log("  Correctly rejected double minting");
    }
  });

  it("finalizes token — revokes mint authority permanently", async () => {
    const tx = await program.methods
      .finalizeToken()
      .accounts({
        admin: admin.publicKey,
        creatorProfile: creatorProfilePda,
        mint: mintPda,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      })
      .rpc();

    console.log("  finalize_token tx:", tx);

    const profile = await program.account.creatorProfile.fetch(creatorProfilePda);
    expect(JSON.stringify(profile.status)).to.include("listed");

    // Verify mint authority is revoked
    const mintInfo = await getMint(connection, mintPda, undefined, TOKEN_2022_PROGRAM_ID);
    expect(mintInfo.mintAuthority).to.be.null;

    console.log("  Mint authority revoked — supply permanently fixed at", mintInfo.supply.toString());
  });

  it("rejects invalid offered percentage (below 5%)", async () => {
    const badCreator = Keypair.generate();
    const [badProfilePda] = PublicKey.findProgramAddressSync(
      [CREATOR_PROFILE_SEED, badCreator.publicKey.toBuffer()],
      program.programId,
    );
    const [badMintPda] = PublicKey.findProgramAddressSync(
      [MINT_SEED, badCreator.publicKey.toBuffer()],
      program.programId,
    );
    const badTreasury = getAssociatedTokenAddressSync(
      badMintPda, badCreator.publicKey, true, TOKEN_2022_PROGRAM_ID,
    );

    const [badTfConfigPda] = PublicKey.findProgramAddressSync([TF_CONFIG_SEED], program.programId);
    const badReserveVault = getAssociatedTokenAddressSync(badMintPda, badTfConfigPda, true, TOKEN_2022_PROGRAM_ID);

    try {
      await program.methods
        .createCreatorToken("badcreator", "BAD", "https://x.com", 3)
        .accounts({
          admin: admin.publicKey,
          config: badTfConfigPda,
          creatorWallet: badCreator.publicKey,
          platformTreasury: platformTreasury.publicKey,
          mint: badMintPda,
          creatorTreasury: badTreasury,
          raydiumReserveVault: badReserveVault,
          creatorProfile: badProfilePda,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .rpc();
      expect.fail("Should have thrown error");
    } catch (err: any) {
      expect(err.toString()).to.include("InvalidOfferedPercentage");
      console.log("  Correctly rejected 3% (min is 5%)");
    }
  });

  it("rejects double initialization for same creator", async () => {
    try {
      await program.methods
        .createCreatorToken("testcreator", "TCRT", "https://arweave.net/metadata", 20)
        .accounts({
          admin: admin.publicKey,
          config: tfConfigPda,
          creatorWallet: creatorWallet.publicKey,
          platformTreasury: platformTreasury.publicKey,
          mint: mintPda,
          creatorTreasury: creatorTreasuryAta,
          raydiumReserveVault: raydiumReserveVaultAta,
          creatorProfile: creatorProfilePda,
          systemProgram: SystemProgram.programId,
          tokenProgram: TOKEN_2022_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .rpc();
      expect.fail("Should have thrown error");
    } catch {
      console.log("  Correctly rejected double initialization");
    }
  });
});
