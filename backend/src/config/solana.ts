import { Connection, Keypair } from "@solana/web3.js";
import { AnchorProvider, Program, Wallet } from "@coral-xyz/anchor";

const connection = new Connection(
  process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com",
  "confirmed"
);

function getAdminKeypair(): Keypair {
  const raw = process.env.PLATFORM_ADMIN_KEYPAIR;
  if (!raw) throw new Error("PLATFORM_ADMIN_KEYPAIR not set");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
}

function getProvider(): AnchorProvider {
  const keypair = getAdminKeypair();
  const wallet = new Wallet(keypair);
  return new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });
}

export { connection, getAdminKeypair, getProvider };
