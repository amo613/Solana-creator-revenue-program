import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@coral-xyz/anchor";

const RPC_URL = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";

const connection = new Connection(RPC_URL, {
  commitment: "confirmed",
  wsEndpoint: process.env.SOLANA_WEBSOCKET_URL,
});

function getAdminKeypair(): Keypair {
  const raw = process.env.PLATFORM_ADMIN_KEYPAIR;
  if (!raw || raw === "[1,2,3]") {
    throw new Error("PLATFORM_ADMIN_KEYPAIR not configured");
  }
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
}

function getProvider(): AnchorProvider {
  const keypair = getAdminKeypair();
  const wallet = new Wallet(keypair);
  return new AnchorProvider(connection, wallet, { commitment: "confirmed" });
}

function parseProgramId(envKey: string): PublicKey {
  const id = process.env[envKey];
  if (!id) throw new Error(`${envKey} not configured`);
  try {
    return new PublicKey(id);
  } catch (e) {
    throw new Error(`${envKey} is not a valid public key: ${id}`);
  }
}

let _programIds: {
  tokenFactory: PublicKey;
  creatorMarket: PublicKey;
  creatorMarketV2: PublicKey | null;
  dividendDistributor: PublicKey;
  vesting: PublicKey;
} | null = null;

function getProgramIds() {
  if (!_programIds) {
    _programIds = {
      tokenFactory: parseProgramId("TOKEN_FACTORY_PROGRAM_ID"),
      creatorMarket: parseProgramId("CREATOR_MARKET_PROGRAM_ID"),
      creatorMarketV2: process.env.CREATOR_MARKET_V2_PROGRAM_ID
        ? new PublicKey(process.env.CREATOR_MARKET_V2_PROGRAM_ID)
        : null,
      dividendDistributor: parseProgramId("DIVIDEND_DISTRIBUTOR_PROGRAM_ID"),
      vesting: parseProgramId("VESTING_PROGRAM_ID"),
    };
  }
  return _programIds;
}

const programIds = {
  get tokenFactory() {
    return getProgramIds().tokenFactory;
  },
  get creatorMarket() {
    return getProgramIds().creatorMarket;
  },
  get creatorMarketV2() {
    return getProgramIds().creatorMarketV2;
  },
  get dividendDistributor() {
    return getProgramIds().dividendDistributor;
  },
  get vesting() {
    return getProgramIds().vesting;
  },
};

export { connection, getAdminKeypair, getProvider, programIds };
