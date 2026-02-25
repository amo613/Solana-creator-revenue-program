import { Connection, PublicKey, ParsedTransactionWithMeta } from "@solana/web3.js";
import prisma from "../config/database";
import { connection } from "../config/solana";
import { TOKEN_DECIMALS } from "../constants";

export async function syncRecentTradesFromRpc(mint: string) {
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
    
    // Get latest 50 signatures
    const signaturesInfo = await connection.getSignaturesForAddress(targetAddress, { limit: 50 });
    if (signaturesInfo.length === 0) return;

    // Check which ones we already have in DB
    const existingTrades = await prisma.tradeEvent.findMany({
      where: {
        txSignature: { in: signaturesInfo.map((s) => s.signature) },
      },
      select: { txSignature: true },
    });
    const existingSigs = new Set(existingTrades.map((t) => t.txSignature));

    const newSignatures = signaturesInfo
      .filter((s) => !existingSigs.has(s.signature) && !s.err)
      .map((s) => s.signature);

    if (newSignatures.length === 0) return;

    // Fetch parsed transactions
    const txs = await connection.getParsedTransactions(newSignatures, {
      maxSupportedTransactionVersion: 0,
      commitment: "confirmed",
    });

    for (let i = 0; i < txs.length; i++) {
      const tx = txs[i];
      const sig = newSignatures[i];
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

      // Find users who had a change in token balance
      for (const [owner, change] of tokenBalanceChanges.entries()) {
        // Ignore changes to the pool vaults themselves (we want the trader's balance change)
        if (owner === creator.poolStatePda || owner === creator.raydiumPoolId) continue;
        
        const diff = change.post - change.pre;
        if (diff === 0n) continue;

        const isBuy = diff > 0n; // If user gained tokens, it's a buy
        const tokenAmountRaw = isBuy ? diff : -diff;
        
        // Find SOL balance change for this owner
        const accountIndex = tx.transaction.message.accountKeys.findIndex(
          k => k.pubkey.toBase58() === owner
        );
        
        let solAmountRaw = 0;
        if (accountIndex !== -1) {
          const preSol = tx.meta.preBalances[accountIndex];
          const postSol = tx.meta.postBalances[accountIndex];
          let diffLamports = Math.abs(preSol - postSol);
          
          // If they are the fee payer (index 0), subtract the fee from the SOL change
          if (accountIndex === 0) {
             diffLamports -= tx.meta.fee;
          }
          
          solAmountRaw = Math.max(0, diffLamports);
        }

        // If no SOL moved (e.g. just a token transfer), ignore as it's not a market trade
        if (solAmountRaw === 0) continue;

        const solAmount = BigInt(solAmountRaw);
        const decimalsMultiplier = 10 ** TOKEN_DECIMALS;
        let pricePerToken = BigInt(0);
        if (tokenAmountRaw > 0n) {
          pricePerToken =
            (solAmount * BigInt(decimalsMultiplier)) / tokenAmountRaw;
        }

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
          update: {},
        });
      }
    }
  } catch (err) {
    console.error(`[RPC Indexer] Error syncing trades for mint ${mint}:`, err);
  }
}
