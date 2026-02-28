import { PublicKey } from "@solana/web3.js";
import prisma from "../config/database";
import { connection, programIds } from "../config/solana";
import { TOKEN_DECIMALS } from "../constants";

const RESUBSCRIBE_INTERVAL_MS = 10 * 60 * 1000; // 10 min – re-subscribe to survive silent RPC drops

let logsSubscriptionId: number | null = null;
let resubscribeTimer: ReturnType<typeof setInterval> | null = null;

async function subscribeCreatorMarketLogs(): Promise<void> {
  const creatorMarketProgramId = programIds.creatorMarket;

  if (logsSubscriptionId != null) {
    try {
      await connection.removeOnLogsListener(logsSubscriptionId);
    } catch {
      // ignore if already gone
    }
    logsSubscriptionId = null;
  }

  logsSubscriptionId = connection.onLogs(
    creatorMarketProgramId,
    async (logs, context) => {
      const signature = logs.signature;

      try {
        // Skip if we already have this tx recorded
        const existing = await prisma.tradeEvent.findUnique({
          where: { txSignature: signature },
        });
        if (existing) return;

        const tx = await connection.getParsedTransaction(signature, {
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed",
        });

        if (!tx || !tx.meta || tx.meta.err) return;

        const preTokenBalances = tx.meta.preTokenBalances || [];
        const postTokenBalances = tx.meta.postTokenBalances || [];

        if (
          preTokenBalances.length === 0 &&
          postTokenBalances.length === 0
        ) {
          return;
        }

        // Collect all unique mints touched in this transaction
        const mints = new Set<string>();
        for (const b of preTokenBalances) {
          if (b.mint) mints.add(b.mint);
        }
        for (const b of postTokenBalances) {
          if (b.mint) mints.add(b.mint);
        }

        // Build a lookup for account index → pubkey
        const accountKeys =
          tx.transaction.message.accountKeys.map((k) =>
            k.pubkey.toBase58()
          );

        for (const mint of mints) {
          const creator = await prisma.creator.findUnique({
            where: { tokenMint: mint },
          });
          if (!creator) continue;

          // Map owner -> { pre_total, post_total } for this mint (sum over all token accounts per owner)
          const tokenBalanceChanges = new Map<
            string,
            { pre: bigint; post: bigint }
          >();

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

          // Find the wallet with the largest absolute token change
          let bestOwner: string | null = null;
          let bestDiff: bigint = 0n;

          for (const [owner, change] of tokenBalanceChanges.entries()) {
            // Ignore pool/state PDA itself
            if (
              owner === creator.poolStatePda ||
              owner === creator.raydiumPoolId
            )
              continue;

            const diff = change.post - change.pre;
            const absDiff = diff > 0n ? diff : -diff;
            if (absDiff === 0n) continue;

            if (absDiff > bestDiff) {
              bestDiff = absDiff;
              bestOwner = owner;
            }
          }

          if (!bestOwner || bestDiff === 0n) continue;

          // Compute SOL change for this owner
          const accountIndex = accountKeys.findIndex(
            (k) => k === bestOwner
          );

          let solAmountRaw = 0;
          if (accountIndex !== -1) {
            const preSol = tx.meta.preBalances[accountIndex];
            const postSol = tx.meta.postBalances[accountIndex];
            let diffLamports = Math.abs(preSol - postSol);

            // If they are the fee payer (index 0), subtract the fee
            if (accountIndex === 0) {
              diffLamports -= tx.meta.fee || 0;
            }

            solAmountRaw = Math.max(0, diffLamports);
          }

          if (solAmountRaw === 0) continue;

          const postTokenBalancesSafe = tx.meta.postTokenBalances || [];
          const isBuy = postTokenBalancesSafe.some(
            (b) => b.mint === mint && b.owner === bestOwner
          );

          const solAmount = BigInt(solAmountRaw);
          const tokenAmountRaw = bestDiff;

          const decimalsMultiplier = 10 ** TOKEN_DECIMALS;
          let pricePerToken = 0n;
          if (tokenAmountRaw > 0n) {
            pricePerToken =
              (solAmount * BigInt(decimalsMultiplier)) / tokenAmountRaw;
          }

          await prisma.tradeEvent.upsert({
            where: { txSignature: signature },
            create: {
              creatorMint: mint,
              traderWallet: bestOwner,
              isBuy,
              tokenAmount: tokenAmountRaw,
              solAmount,
              pricePerToken,
              phase:
                creator.status === "IPO_ACTIVE"
                  ? "PRESALE"
                  : "RAYDIUM",
              txSignature: signature,
              slot: BigInt(tx.slot ?? 0),
              timestamp: tx.blockTime != null
                ? new Date(tx.blockTime * 1000)
                : new Date(),
            },
            update: {}, // idempotent: bereits verarbeitete TX ignorieren (Reconnect/Replay)
          });

          // One trade per txSignature reicht – danach raus
          break;
        }
      } catch (err) {
        console.error(
          "[TradeSubscriptions] Failed to process logs for signature",
          logs.signature,
          err
        );
      }
    },
    "confirmed"
  );

  if (resubscribeTimer) clearInterval(resubscribeTimer);
  resubscribeTimer = setInterval(() => {
    subscribeCreatorMarketLogs().catch((err) => {
      console.error(
        "[TradeSubscriptions] Failed to resubscribe logs:",
        err?.message ?? err
      );
    });
  }, RESUBSCRIBE_INTERVAL_MS);
}

/** Start Solana WebSocket-based subscriptions for trades (with periodic re-subscribe). */
export function startTradeSubscriptions() {
  subscribeCreatorMarketLogs().catch((err) => {
    console.error(
      "[TradeSubscriptions] Failed to start logs subscription:",
      err?.message ?? err
    );
  });
}

