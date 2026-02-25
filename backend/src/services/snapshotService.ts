import { Connection, PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import BN from "bn.js";
import { connection } from "../config/solana";

export interface HolderSnapshot {
  wallet: PublicKey;
  balance: BN;
}

export async function takeHolderSnapshot(
  creatorMint: PublicKey,
  excludeWallets: PublicKey[] = []
): Promise<HolderSnapshot[]> {
  const excludeSet = new Set(excludeWallets.map((w) => w.toBase58()));

  const accounts = await connection.getParsedProgramAccounts(
    TOKEN_2022_PROGRAM_ID,
    {
      filters: [
        { memcmp: { offset: 0, bytes: creatorMint.toBase58() } },
      ],
    }
  );

  const holders: HolderSnapshot[] = [];

  for (const acc of accounts) {
    const parsed = (acc.account.data as any).parsed;
    if (!parsed?.info) continue;

    const owner = parsed.info.owner;
    const amount = parsed.info.tokenAmount?.amount;

    if (!owner || !amount || amount === "0") continue;
    if (excludeSet.has(owner)) continue;

    holders.push({
      wallet: new PublicKey(owner),
      balance: new BN(amount),
    });
  }

  return holders.sort((a, b) => b.balance.cmp(a.balance));
}
