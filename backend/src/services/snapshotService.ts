import { Connection, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import logger from "../config/logger";

export interface HolderSnapshot {
  wallet: PublicKey;
  balance: BN;
}

// Token-2022 program — every Klout creator token lives here. Base TokenAccount layout
// (mint @ 0..32, owner @ 32..64, amount @ 64..72) is shared with classic SPL; extensions
// just append bytes past offset 72, so the base-field offsets are stable.
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

/**
 * Fetch ALL holders of a creator's Token-2022 mint. Used for dividend snapshots and
 * milestone vote thresholds — both require the full holder set, not top-N.
 *
 * Strategy (Helius-only — getProgramAccounts is disabled on Alchemy for the token
 * programs, see KNOWN-ISSUES #17):
 *   1. Helius DAS `getTokenAccounts` (paginated, fast — primary path).
 *   2. Helius `getProgramAccounts(TOKEN_2022, memcmp:mint)` (exhaustive but slow,
 *      ~10s+ per mint — only used if DAS errors).
 *   3. If both fail → throw. **No top-20 fallback**: a silently-degraded snapshot
 *      pays out 0 USDC to long-tail holders and computes the wrong vote threshold.
 */
export async function takeHolderSnapshot(
  creatorMint: PublicKey,
  excludeWallets: PublicKey[] = []
): Promise<HolderSnapshot[]> {
  const heliusUrl = process.env.HELIUS_RPC_URL;
  if (!heliusUrl) {
    throw new Error("[Snapshot] HELIUS_RPC_URL is not configured — cannot fetch full holder set");
  }
  const excludeSet = new Set(excludeWallets.map((w) => w.toBase58()));
  const mintStr = creatorMint.toBase58();

  let holders = await fetchViaHeliusDas(heliusUrl, mintStr, excludeSet);
  let source = "DAS";

  if (holders === null) {
    logger.warn("[Snapshot] Helius DAS failed for %s — falling back to getProgramAccounts (slow)", mintStr);
    holders = await fetchViaGetProgramAccounts(heliusUrl, creatorMint, excludeSet);
    source = "getProgramAccounts";
  }

  if (holders === null) {
    throw new Error(`[Snapshot] Both Helius DAS and getProgramAccounts failed for mint ${mintStr}`);
  }

  logger.info("[Snapshot] %d holders found for mint %s (via %s)", holders.length, mintStr, source);
  return holders.sort((a, b) => b.balance.cmp(a.balance));
}

async function fetchViaHeliusDas(
  rpcUrl: string,
  mint: string,
  excludeSet: Set<string>
): Promise<HolderSnapshot[] | null> {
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

async function fetchViaGetProgramAccounts(
  rpcUrl: string,
  creatorMint: PublicKey,
  excludeSet: Set<string>
): Promise<HolderSnapshot[] | null> {
  try {
    const conn = new Connection(rpcUrl, "confirmed");
    const accs = await conn.getProgramAccounts(TOKEN_2022_PROGRAM_ID, {
      filters: [{ memcmp: { offset: 0, bytes: creatorMint.toBase58() } }],
      encoding: "base64",
    });

    const holders: HolderSnapshot[] = [];
    for (const { account } of accs) {
      const data = account.data;
      if (!Buffer.isBuffer(data) || data.length < 72) continue;

      const owner = new PublicKey(data.subarray(32, 64));
      const ownerStr = owner.toBase58();
      if (excludeSet.has(ownerStr)) continue;

      const amount = data.readBigUInt64LE(64);
      if (amount === 0n) continue;

      holders.push({
        wallet: owner,
        balance: new BN(amount.toString()),
      });
    }
    return holders;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.warn("[Snapshot] getProgramAccounts fallback failed: %s", msg);
    return null;
  }
}
