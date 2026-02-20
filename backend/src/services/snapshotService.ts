import { Connection, PublicKey } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import BN from "bn.js";

export async function takeHolderSnapshot(
  connection: Connection,
  creatorMint: PublicKey,
  excludeWallets: PublicKey[]
): Promise<{ wallet: PublicKey; balance: BN }[]> {
  const accounts = await connection.getParsedProgramAccounts(
    TOKEN_2022_PROGRAM_ID,
    {
      filters: [
        { memcmp: { offset: 0, bytes: creatorMint.toBase58() } },
      ],
    }
  );

  const excludeSet = new Set(excludeWallets.map((w) => w.toString()));

  return accounts
    .map((account) => {
      const parsed = (account.account.data as any).parsed;
      const owner = new PublicKey(parsed.info.owner);
      const balance = new BN(parsed.info.tokenAmount.amount);
      return { wallet: owner, balance };
    })
    .filter(
      (holder) =>
        !excludeSet.has(holder.wallet.toString()) && holder.balance.gt(new BN(0))
    );
}
