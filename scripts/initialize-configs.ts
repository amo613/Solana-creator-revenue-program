/**
 * Post-deploy script: initializes TokenFactoryConfig and DividendConfig PDAs.
 *
 * Run once after deploying (or upgrading) the programs on Devnet/Mainnet:
 *   npx ts-node scripts/initialize-configs.ts
 *
 * Uses the admin keypair from PLATFORM_ADMIN_KEYPAIR env var.
 */
import * as anchor from "@coral-xyz/anchor";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  Connection,
} from "@solana/web3.js";
import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({ path: path.resolve(__dirname, "../backend/.env") });

const TF_PROGRAM_ID = new PublicKey(process.env.TOKEN_FACTORY_PROGRAM_ID!);
const DD_PROGRAM_ID = new PublicKey(process.env.DIVIDEND_DISTRIBUTOR_PROGRAM_ID!);

function loadAdmin(): Keypair {
  const raw = process.env.PLATFORM_ADMIN_KEYPAIR;
  if (!raw) throw new Error("PLATFORM_ADMIN_KEYPAIR not set");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
}

async function main() {
  const rpcUrl = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
  const connection = new Connection(rpcUrl, "confirmed");
  const admin = loadAdmin();
  const wallet = new anchor.Wallet(admin);
  const provider = new anchor.AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });

  console.log(`Admin: ${admin.publicKey.toBase58()}`);
  console.log(`RPC: ${rpcUrl}`);

  // --- Token Factory ---
  const tfIdl = require("../target/idl/token_factory.json");
  const tfProgram = new anchor.Program(tfIdl, provider);

  const [tfConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("tf_config")],
    TF_PROGRAM_ID
  );

  const tfAccount = await connection.getAccountInfo(tfConfigPda);
  if (tfAccount) {
    console.log(`[TokenFactory] Config PDA already exists: ${tfConfigPda.toBase58()}`);
  } else {
    const tx = await (tfProgram.methods as any)
      .initializeConfig()
      .accounts({
        admin: admin.publicKey,
        config: tfConfigPda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    console.log(`[TokenFactory] initializeConfig TX: ${tx}`);
    console.log(`[TokenFactory] Config PDA: ${tfConfigPda.toBase58()}`);
  }

  // --- Dividend Distributor ---
  const ddIdl = require("../target/idl/dividend_distributor.json");
  const ddProgram = new anchor.Program(ddIdl, provider);

  const [ddConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("dd_config")],
    DD_PROGRAM_ID
  );

  const ddAccount = await connection.getAccountInfo(ddConfigPda);
  if (ddAccount) {
    console.log(`[DividendDistributor] Config PDA already exists: ${ddConfigPda.toBase58()}`);
  } else {
    const tx = await (ddProgram.methods as any)
      .initializeConfig()
      .accounts({
        admin: admin.publicKey,
        config: ddConfigPda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    console.log(`[DividendDistributor] initializeConfig TX: ${tx}`);
    console.log(`[DividendDistributor] Config PDA: ${ddConfigPda.toBase58()}`);
  }

  console.log("\nDone. Both config PDAs are initialized.");
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
