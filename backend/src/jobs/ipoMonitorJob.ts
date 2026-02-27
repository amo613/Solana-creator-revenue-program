import { PublicKey, SystemProgram } from "@solana/web3.js";
import prisma from "../config/database";
import { getProvider } from "../config/solana";
import { getCreatorMarketProgram } from "../services/solanaService";
import { runMigrateToRaydium } from "../services/raydiumMigration";

const IPO_MONITOR_INTERVAL_MS = 30_000;

let ipoMonitorTimer: NodeJS.Timeout | null = null;

type PoolStateAccount = {
  presaleEndTs?: any;
  presale_end_ts?: any;
  presaleTotalShares?: any;
  presale_total_shares?: any;
  presaleSharesSold?: any;
  presale_shares_sold?: any;
  presaleComplete?: boolean;
  presale_complete?: boolean;
  migratedToRaydium?: boolean;
  migrated_to_raydium?: boolean;
  raydiumPoolId?: any;
  raydium_pool_id?: any;
  creatorWallet?: any;
  creator_wallet?: any;
};

function asNumber(value: any): number {
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (value && typeof value.toNumber === "function") return value.toNumber();
  return Number(value ?? 0);
}

function asBigInt(value: any): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") return BigInt(value);
  if (value && typeof value.toString === "function") return BigInt(value.toString());
  return BigInt(0);
}

/** Run migration for LISTED creators that don't have raydiumPoolId yet (catch-up). */
async function runPendingMigrationsOnce(): Promise<void> {
  const creators = await prisma.creator.findMany({
    where: {
      status: "LISTED",
      tokenMint: { not: null },
      poolStatePda: { not: null },
      raydiumPoolId: null,
    },
  });
  if (creators.length === 0) return;

  const provider = getProvider();
  const marketProgram = getCreatorMarketProgram(provider);

  for (const creator of creators) {
    if (!creator.poolStatePda || !creator.tokenMint) continue;
    const poolStatePda = new PublicKey(creator.poolStatePda);
    try {
      const poolState = (await (marketProgram.account as any).poolState.fetch(
        poolStatePda
      )) as PoolStateAccount;
      const migrated =
        poolState.migratedToRaydium ?? poolState.migrated_to_raydium ?? false;
      if (migrated) {
        const raydiumPoolIdRaw =
          poolState.raydiumPoolId ?? poolState.raydium_pool_id;
        let raydiumPoolId: string | null = null;
        if (raydiumPoolIdRaw) {
          raydiumPoolId =
            typeof raydiumPoolIdRaw === "string"
              ? raydiumPoolIdRaw
              : (raydiumPoolIdRaw as any).toBase58?.() ?? null;
        }
        await prisma.creator.update({
          where: { id: creator.id },
          data: { raydiumPoolId },
        });
        continue;
      }
      const creatorMintPk = new PublicKey(creator.tokenMint);
      await runMigrateToRaydium(
        creatorMintPk,
        poolStatePda,
        marketProgram,
        provider
      );
      const updated = (await (marketProgram.account as any).poolState.fetch(
        poolStatePda
      )) as PoolStateAccount;
      const rid = updated.raydiumPoolId ?? updated.raydium_pool_id;
      await prisma.creator.update({
        where: { id: creator.id },
        data: {
          raydiumPoolId: rid
            ? typeof rid === "string"
              ? rid
              : (rid as any).toBase58?.()
            : null,
        },
      });
      console.log("[IpoMonitor] Catch-up migration done for creator", creator.id);
    } catch (err: any) {
      console.error(
        "[IpoMonitor] Catch-up migration failed for",
        creator.id,
        err?.message ?? err
      );
    }
  }
}

async function checkAndEndIposOnce(): Promise<void> {
  const creators = await prisma.creator.findMany({
    where: {
      status: "IPO_ACTIVE",
      poolStatePda: { not: null },
    },
  });

  if (creators.length === 0) {
    await runPendingMigrationsOnce();
    return;
  }

  const provider = getProvider();
  const marketProgram = getCreatorMarketProgram(provider);
  const [globalConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("global")],
    marketProgram.programId
  );

  // Read platform_treasury from on-chain global config to avoid env mismatches.
  let platformTreasury: PublicKey;
  try {
    const globalConfig = (await (marketProgram.account as any).globalConfig.fetch(
      globalConfigPda
    )) as {
      platformTreasury?: any;
      platform_treasury?: any;
    };
    const ptRaw =
      globalConfig.platformTreasury ?? globalConfig.platform_treasury;
    if (!ptRaw) {
      console.error(
        "[IpoMonitor] global_config has no platform_treasury configured"
      );
      return;
    }
    if (typeof ptRaw === "string") {
      platformTreasury = new PublicKey(ptRaw);
    } else if (typeof (ptRaw as any).toBase58 === "function") {
      platformTreasury = new PublicKey((ptRaw as any).toBase58());
    } else {
      platformTreasury = new PublicKey(String(ptRaw));
    }
  } catch (err: any) {
    console.error(
      "[IpoMonitor] Failed to load GlobalConfig:",
      err?.message ?? err
    );
    return;
  }

  const now = Math.floor(Date.now() / 1000);

  for (const creator of creators) {
    if (!creator.poolStatePda) continue;

    const poolStatePda = new PublicKey(creator.poolStatePda);

    try {
      const poolState = (await (marketProgram.account as any).poolState.fetch(
        poolStatePda
      )) as PoolStateAccount;

      const presaleEndRaw = poolState.presaleEndTs ?? poolState.presale_end_ts;
      const presaleTotalRaw =
        poolState.presaleTotalShares ?? poolState.presale_total_shares;
      const presaleSoldRaw =
        poolState.presaleSharesSold ?? poolState.presale_shares_sold;
      const presaleComplete =
        poolState.presaleComplete ?? poolState.presale_complete ?? false;

      const presaleEndTs = asNumber(presaleEndRaw);
      const presaleTotalShares = asBigInt(presaleTotalRaw);
      const presaleSharesSold = asBigInt(presaleSoldRaw);

      const shouldEndByTime = now > presaleEndTs;
      const shouldEndBySoldOut =
        presaleSharesSold > BigInt(0) &&
        presaleTotalShares > BigInt(0) &&
        presaleSharesSold >= presaleTotalShares;

      if (presaleComplete || (!shouldEndByTime && !shouldEndBySoldOut)) {
        continue;
      }

      const creatorWalletPk = new PublicKey(creator.walletAddress);

      console.log(
        "[IpoMonitor] Ending presale for creator",
        creator.id,
        "mint",
        creator.tokenMint,
        "poolState",
        creator.poolStatePda,
        "reason",
        shouldEndBySoldOut ? "sold_out" : "time_elapsed"
      );

      await marketProgram.methods
        .endPresale()
        .accounts({
          caller: provider.wallet.publicKey,
          globalConfig: globalConfigPda,
          platformTreasury,
          creatorWallet: creatorWalletPk,
          poolState: poolStatePda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      // Run Raydium migration immediately after presale ends (same flow as devnet-e2e Step 8).
      if (!creator.tokenMint) {
        console.error("[IpoMonitor] Creator has no tokenMint, skipping migration", creator.id);
      } else {
        try {
          const creatorMintPk = new PublicKey(creator.tokenMint);
          const migrateTx = await runMigrateToRaydium(
            creatorMintPk,
            poolStatePda,
            marketProgram,
            provider
          );
          console.log(
            "[IpoMonitor] Raydium migration tx for creator",
            creator.id,
            ":",
            migrateTx
          );
        } catch (migErr: any) {
          console.error(
            "[IpoMonitor] Raydium migration failed for creator",
            creator.id,
            "-",
            migErr?.message ?? migErr
          );
          // Do not set LISTED if migration failed; next run will retry.
          continue;
        }
      }

      // After migration tx is sent, wait for on-chain PoolState to reflect
      // migrated_to_raydium=true and a non-null Raydium pool id before we
      // mark the creator as LISTED in the database. This avoids the race
      // where we read the pre-migration state and persist raydiumPoolId=null.
      let raydiumPoolId: string | null = null;
      let migrated = false;

      for (let attempt = 0; attempt < 10; attempt++) {
        const updatedPoolState = (await (marketProgram.account as any).poolState.fetch(
          poolStatePda
        )) as PoolStateAccount;

        const raydiumPoolIdRaw =
          updatedPoolState.raydiumPoolId ?? updatedPoolState.raydium_pool_id;
        const migratedRaw =
          updatedPoolState.migratedToRaydium ??
          updatedPoolState.migrated_to_raydium;
        migrated =
          typeof migratedRaw === "boolean" ? migratedRaw : Boolean(migratedRaw);

        if (raydiumPoolIdRaw && migrated) {
          if (typeof raydiumPoolIdRaw === "string") {
            raydiumPoolId = raydiumPoolIdRaw;
          } else if (
            typeof (raydiumPoolIdRaw as any).toBase58 === "function"
          ) {
            raydiumPoolId = (raydiumPoolIdRaw as any).toBase58();
          }
          break;
        }

        // Wait 2s before retrying to give the migration transaction time
        // to land and update the on-chain PoolState.
        await new Promise((resolve) => setTimeout(resolve, 2_000));
      }

      if (!migrated || !raydiumPoolId) {
        console.warn(
          "[IpoMonitor] Migration tx sent but PoolState not yet migrated for creator",
          creator.id,
          "migratedToRaydium:",
          migrated,
          "raydiumPoolId:",
          raydiumPoolId
        );
        // Do not flip status to LISTED yet; next job run (or the
        // catch-up migration) will re-check once the chain is updated.
        continue;
      }

      await prisma.creator.update({
        where: { id: creator.id },
        data: {
          status: "LISTED",
          raydiumPoolId,
        },
      });

      console.log(
        "[IpoMonitor] Presale ended, migration done, DB updated for creator",
        creator.id,
        "migratedToRaydium:",
        migrated,
        "raydiumPoolId:",
        raydiumPoolId
      );
    } catch (err: any) {
      console.error(
        "[IpoMonitor] Failed to process creator",
        creator.id,
        "-",
        err?.message ?? err
      );
    }
  }

  await runPendingMigrationsOnce();
}

export function startIpoMonitorJob() {
  if (ipoMonitorTimer) return;

  // Run once on startup to catch already-ended IPOs
  checkAndEndIposOnce().catch((err) => {
    console.error(
      "[IpoMonitor] Initial IPO scan failed:",
      err?.message ?? err
    );
  });

  ipoMonitorTimer = setInterval(() => {
    checkAndEndIposOnce().catch((err) => {
      console.error("[IpoMonitor] Periodic IPO scan failed:", err?.message ?? err);
    });
  }, IPO_MONITOR_INTERVAL_MS);
}

