import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { connection } from "../config/solana";
import logger from "../config/logger";

export interface HolderSnapshot {
  wallet: PublicKey;
  balance: BN;
}

/**
 * Fetch all holders of a Token-2022 mint.
 *
 * Strategy:
 * 1. Try Helius DAS API (getTokenAccounts) — works on Helius RPC, returns all holders.
 * 2. Fallback: getTokenLargestAccounts + getMultipleAccountsInfo — works everywhere
 *    but limited to top 20 holders.
 */
export async function takeHolderSnapshot(
  creatorMint: PublicKey,
  excludeWallets: PublicKey[] = []
): Promise<HolderSnapshot[]> {
  const excludeSet = new Set(excludeWallets.map((w) => w.toBase58()));
  const mintStr = creatorMint.toBase58();

  let holders = await fetchViaHeliusDas(mintStr, excludeSet);

  if (holders === null) {
    logger.warn("[Snapshot] Helius DAS unavailable, falling back to getTokenLargestAccounts (top 20 only)");
    holders = await fetchViaLargestAccounts(creatorMint, excludeSet);
  }

  logger.info("[Snapshot] %d holders found for mint %s", holders.length, mintStr);
  return holders.sort((a, b) => b.balance.cmp(a.balance));
}

async function fetchViaHeliusDas(
  mint: string,
  excludeSet: Set<string>
): Promise<HolderSnapshot[] | null> {
  const rpcUrl = process.env.SOLANA_RPC_URL;
  if (!rpcUrl) return null;

  const holders: HolderSnapshot[] = [];
  let page = 1;
  const PAGE_LIMIT = 1000;

  try {
    while (true) {
      const res = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: `snapshot-${page}`,
          method: "getTokenAccounts",
          params: {
            mint,
            limit: PAGE_LIMIT,
            page,
          },
        }),
      });

      if (!res.ok) return null;

      const json = (await res.json()) as {
        error?: { message?: string };
        result?: { token_accounts?: any[] };
      };

      if (json.error) {
        logger.warn("[Snapshot] Helius DAS error: %s", json.error?.message ?? JSON.stringify(json.error));
        return null;
      }

      const accounts: any[] = json.result?.token_accounts ?? [];
      if (accounts.length === 0) break;

      for (const acc of accounts) {
        const owner = acc.owner;
        const amount = acc.amount;
        if (!owner || !amount || amount === "0" || amount === 0) continue;
        if (excludeSet.has(owner)) continue;

        holders.push({
          wallet: new PublicKey(owner),
          balance: new BN(String(amount)),
        });
      }

      if (accounts.length < PAGE_LIMIT) break;
      page++;

      if (page > 100) {
        logger.warn("[Snapshot] Helius DAS pagination exceeded 100 pages, stopping");
        break;
      }
    }

    return holders;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.warn("[Snapshot] Helius DAS fetch failed: %s", msg);
    return null;
  }
}

async function fetchViaLargestAccounts(
  creatorMint: PublicKey,
  excludeSet: Set<string>
): Promise<HolderSnapshot[]> {
  const largest = await connection.getTokenLargestAccounts(creatorMint);
  const nonZero = largest.value.filter((v) => v.amount !== "0");

  if (nonZero.length === 0) return [];

  const accountPubkeys = nonZero.map((v) => new PublicKey(v.address));
  const infos = await connection.getMultipleAccountsInfo(accountPubkeys);

  const holders: HolderSnapshot[] = [];

  for (let i = 0; i < nonZero.length; i++) {
    const info = infos[i];
    if (!info?.data) continue;

    let data = info.data as Buffer | Uint8Array;
    if (data instanceof Uint8Array && !(data instanceof Buffer)) {
      data = Buffer.from(data);
    }
    if (!Buffer.isBuffer(data) || data.length < 72) continue;

    const owner = new PublicKey(data.slice(32, 64));
    const ownerStr = owner.toBase58();
    if (excludeSet.has(ownerStr)) continue;

    const amount = nonZero[i].amount;
    if (amount === "0") continue;

    holders.push({
      wallet: owner,
      balance: new BN(amount),
    });
  }

  return holders;
}
