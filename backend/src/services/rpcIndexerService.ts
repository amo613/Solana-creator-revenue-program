import { PublicKey } from "@solana/web3.js";
import { NATIVE_MINT } from "@solana/spl-token";
import logger from "../config/logger";
import prisma from "../config/database";
import { connection } from "../config/solana";
import { TOKEN_DECIMALS } from "../constants";
import redis from "../config/redis";
import { publishActivity } from "./activityFeed";

const RAYDIUM_CPMM_PROGRAM_ID = new PublicKey(
  "CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW"
);

/** Return [token0Vault, token1Vault] for the Raydium pool so we can skip them when indexing (only record the real trader). */
function getRaydiumVaultAddresses(mint: string, raydiumPoolId: string): string[] {
  const creatorMintPk = new PublicKey(mint);
  const poolStatePk = new PublicKey(raydiumPoolId);
  const creatorIsToken0 = creatorMintPk.toBuffer().compare(NATIVE_MINT.toBuffer()) < 0;
  const token0Mint = creatorIsToken0 ? creatorMintPk : NATIVE_MINT;
  const token1Mint = creatorIsToken0 ? NATIVE_MINT : creatorMintPk;
  const [token0Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_vault"), poolStatePk.toBuffer(), token0Mint.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [token1Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_vault"), poolStatePk.toBuffer(), token1Mint.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  return [token0Vault.toBase58(), token1Vault.toBase58()];
}

const RPC_SYNC_TIMEOUT_MS = 20_000;
const RPC_SYNC_THROTTLE_MS = 30_000;
const lastSyncByMint = new Map<string, number>();

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(message)), ms)
    ),
  ]);
}

export async function syncRecentTradesFromRpc(mint: string) {
  const now = Date.now();
  const lastSync = lastSyncByMint.get(mint) ?? 0;
  if (now - lastSync < RPC_SYNC_THROTTLE_MS) return;
  lastSyncByMint.set(mint, now);
  try {
    const creator = await prisma.creator.findUnique({
      where: { tokenMint: mint },
    });
    if (!creator) return;

    let targetAddressStr = creator.poolStatePda;
    if (creator.status === "LISTED" && creator.raydiumPoolId) {
      targetAddressStr = creator.raydiumPoolId;
    }

    if (!targetAddressStr) return;

    const targetAddress = new PublicKey(targetAddressStr);

    // When indexing Raydium pool txs, skip the pool's token vaults so we only record the real trader (sells show as isBuy: false).
    const raydiumVaultsToSkip = new Set<string>();
    if (creator.status === "LISTED" && creator.raydiumPoolId && creator.tokenMint) {
      getRaydiumVaultAddresses(creator.tokenMint, creator.raydiumPoolId).forEach((a) =>
        raydiumVaultsToSkip.add(a)
      );
    }

    // Get latest signatures (batch-friendly; we rely on RPC provider
    // supporting JSON-RPC batching for performance).
    const signaturesInfo = await withTimeout(
      connection.getSignaturesForAddress(targetAddress, { limit: 50 }),
      RPC_SYNC_TIMEOUT_MS,
      "RPC sync timeout"
    );
    if (signaturesInfo.length === 0) return;

    const allSignatures = signaturesInfo
      .filter((s) => !s.err)
      .map((s) => s.signature);
    if (allSignatures.length === 0) return;

    // Re-fetch and re-process all txs so we fix existing rows (e.g. vault→trader for sells).
    const txs = await withTimeout(
      connection.getParsedTransactions(allSignatures, {
        maxSupportedTransactionVersion: 0,
        commitment: "confirmed",
      }),
      RPC_SYNC_TIMEOUT_MS,
      "RPC getParsedTransactions timeout"
    );

    for (let i = 0; i < txs.length; i++) {
      const tx = txs[i];
      const sig = allSignatures[i];
      if (!tx || !tx.meta || tx.meta.err) continue;

      // Unified Balance Change Parsing (Works for BOTH Presale and Raydium)
      const preTokenBalances = tx.meta.preTokenBalances || [];
      const postTokenBalances = tx.meta.postTokenBalances || [];

      // Per owner (and mint): sum balances across all token accounts, then delta = post_total - pre_total
      const tokenBalanceChanges = new Map<string, { pre: bigint; post: bigint }>();

      for (const b of preTokenBalances) {
        if (b.mint === mint && b.owner) {
          const cur = tokenBalanceChanges.get(b.owner) ?? { pre: 0n, post: 0n };
          cur.pre += BigInt(b.uiTokenAmount.amount || "0");
          tokenBalanceChanges.set(b.owner, cur);
        }
      }
      for (const b of postTokenBalances) {
        if (b.mint === mint && b.owner) {
          const cur = tokenBalanceChanges.get(b.owner) ?? { pre: 0n, post: 0n };
          cur.post += BigInt(b.uiTokenAmount.amount || "0");
          tokenBalanceChanges.set(b.owner, cur);
        }
      }

      // Collect all candidate traders (exclude pool state and Raydium vaults)
      const candidates: { owner: string; change: { pre: bigint; post: bigint }; solAmountRaw: number }[] = [];
      const accountKeys = tx.transaction.message.accountKeys;

      for (const [owner, change] of tokenBalanceChanges.entries()) {
        if (owner === creator.poolStatePda || owner === creator.raydiumPoolId) continue;
        if (raydiumVaultsToSkip.has(owner)) continue;

        const diff = change.post - change.pre;
        if (diff === 0n) continue;

        const accountIndex = accountKeys.findIndex((k: unknown) => {
          const pk = (k as { pubkey?: { toBase58?: () => string } })?.pubkey;
          return (typeof pk === "string" ? pk : pk?.toBase58?.()) === owner;
        });
        let solAmountRaw = 0;
        if (accountIndex !== -1 && accountIndex < (tx.meta.preBalances?.length ?? 0)) {
          const preSol = tx.meta.preBalances[accountIndex];
          const postSol = tx.meta.postBalances?.[accountIndex];
          if (typeof preSol === "number" && typeof postSol === "number") {
            let diffLamports = Math.abs(postSol - preSol);
            if (accountIndex === 0) diffLamports = Math.max(0, diffLamports - (tx.meta.fee ?? 0));
            solAmountRaw = diffLamports;
          }
        }
        const isSell = change.post < change.pre;
        if (solAmountRaw === 0 && !isSell) continue;

        candidates.push({ owner, change, solAmountRaw });
      }

      // Prefer the fee payer (real trader). accountKeys[0] may be object or string depending on RPC.
      const firstKey = tx.transaction.message.accountKeys[0];
      const feePayerStr =
        typeof firstKey === "string"
          ? firstKey
          : ((firstKey as { pubkey?: { toBase58: () => string } })?.pubkey?.toBase58?.() ?? "");
      const chosen = candidates.find((c) => c.owner === feePayerStr) ?? candidates[0];
      if (!chosen) continue;

      const { owner, change, solAmountRaw } = chosen;
      const diff = change.post - change.pre;
      const isBuy = diff > 0n;
      const tokenAmountRaw = isBuy ? diff : -diff;
      const solAmount = BigInt(solAmountRaw);
      const decimalsMultiplier = 10 ** TOKEN_DECIMALS;
      let pricePerToken = BigInt(0);
      if (tokenAmountRaw > 0n) {
        pricePerToken =
          (solAmount * BigInt(decimalsMultiplier)) / tokenAmountRaw;
      }

      // Check if this is a genuinely new trade before upserting
      const existing = await prisma.tradeEvent.findUnique({
        where: { txSignature: sig },
        select: { txSignature: true },
      });
      const isNew = !existing;

      await prisma.tradeEvent.upsert({
        where: { txSignature: sig },
        create: {
          creatorMint: mint,
          traderWallet: owner,
          isBuy,
          tokenAmount: tokenAmountRaw,
          solAmount,
          pricePerToken,
          phase: creator.status === "IPO_ACTIVE" ? "PRESALE" : "RAYDIUM",
          txSignature: sig,
          slot: BigInt(tx.slot),
          timestamp:
            tx.blockTime != null
              ? new Date(tx.blockTime * 1000)
              : new Date(),
        },
        update: {
          traderWallet: owner,
          isBuy,
          tokenAmount: tokenAmountRaw,
          solAmount,
          pricePerToken,
        },
      });

      // Only publish to the activity feed for genuinely new trades
      if (isNew) {
        const solAmt = Number(solAmount) / 1e9;
        const tokens = Number(tokenAmountRaw);
        const phase = creator.status === "IPO_ACTIVE" ? "PRESALE" : "RAYDIUM";
        publishActivity({
          type: isBuy ? (phase === "PRESALE" ? "PRESALE_BUY" : "BUY") : "SELL",
          handle: creator.handle,
          label: `@${creator.handle}`,
          detail: isBuy
            ? `+${tokens.toLocaleString()} shares \u00b7 ${solAmt.toFixed(3)} SOL`
            : `-${tokens.toLocaleString()} shares \u00b7 ${solAmt.toFixed(3)} SOL`,
          timestamp: Date.now(),
        }).catch(() => { });
      }

      try {
        await redis.del(`price:${mint}`);
      } catch {
        // ignore
      }
    }
  } catch (err) {
    logger.error({ err }, `[RPC Indexer] Error syncing trades for mint ${mint}`);
  }
}
