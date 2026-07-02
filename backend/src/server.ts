import dotenv from "dotenv";
dotenv.config();

import logger from "./config/logger";
import prisma from "./config/database";
import { buildApp } from "./app";
import { startTradeSubscriptions } from "./services/tradeSubscriptions";
import { startIpoMonitorJob } from "./jobs/ipoMonitorJob";
import { startCampaignMonitorJob } from "./jobs/campaignMonitorJob";
import { startQuestTrackingJob } from "./jobs/questTrackingJob";
import { scheduleSnapshotJob } from "./jobs/snapshotJob";
import { ensureWebhook, ensureLpWebhook, ensureEscrowWebhook } from "./services/heliusWebhookService";
import { startPreLaunchJob } from "./jobs/preLaunchJob";
import { startBadgeJob } from "./jobs/badgeJob";
import { startVestingRetryJob } from "./jobs/vestingRetryJob";
import { startDividendDefaultJob } from "./jobs/dividendDefaultJob";
import { startBundleRefreshJob } from "./jobs/bundleRefreshJob";
import { startAgencyInviteJob } from "./jobs/agencyInviteJob";
import { startSolPriceWs } from "./utils/solPrice";
import "./jobs/metricsJob";
import "./jobs/snapshotJob";

function parsePort(value: string | undefined): number {
  const n = parseInt(value || "3001", 10);
  return Number.isNaN(n) || n <= 0 ? 3001 : n;
}

async function runMigrations() {
  try {
    await prisma.$executeRaw`ALTER TYPE "CreatorStatus" ADD VALUE IF NOT EXISTS 'DRAFT'`;
    logger.info("DB migration: DRAFT status ensured");
  } catch (err: any) {
    // Safe to ignore if it already exists or if DB doesn't support IF NOT EXISTS
    logger.warn({ err: err?.message }, "DB migration skipped or already applied");
  }
}

async function main() {
  await runMigrations();

  let app;
  try {
    app = await buildApp();
  } catch (err) {
    logger.error({ err }, "Failed to build app");
    process.exit(1);
  }

  const port = parsePort(process.env.PORT);

  const shutdown = async (signal: string) => {
    app.log.info(`Received ${signal}, shutting down gracefully…`);
    try {
      await app.close();
      app.log.info("Server closed");
    } catch (err) {
      app.log.error(err, "Error during shutdown");
    }
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  if (!process.env.HELIUS_WEBHOOK_AUTH_TOKEN) {
    logger.warn("HELIUS_WEBHOOK_AUTH_TOKEN is not set — webhook endpoint accepts unauthenticated requests. Set this before going to mainnet.");
  }

  try {
    startTradeSubscriptions();
    startSolPriceWs();
    await app.listen({ port, host: "0.0.0.0" });
    app.log.info(`Server running on http://0.0.0.0:${port}`);
    setImmediate(() => {
      if (process.env.MARKETPLACE_ENABLED === "true") {
        Promise.resolve(startCampaignMonitorJob()).catch((err) => {
          app.log.error("Failed to start campaign monitor job:", err);
        });
        Promise.resolve(startQuestTrackingJob()).catch((err) => {
          app.log.error("Failed to start quest tracking job:", err);
        });
      }
      Promise.resolve(startIpoMonitorJob()).catch((err) => {
        app.log.error("Failed to start IPO monitor job:", err);
      });
      scheduleSnapshotJob().catch((err) => {
        app.log.error("Failed to schedule quarterly snapshot job:", err);
      });
      startPreLaunchJob();
      startBadgeJob();
      startBundleRefreshJob();
      startAgencyInviteJob();
      startVestingRetryJob().catch((err) => {
        app.log.error("Failed to start vesting retry job:", err);
      });
      startDividendDefaultJob().catch((err) => {
        app.log.error("Failed to start dividend default job:", err);
      });
    });
    setImmediate(() => {
      ensureWebhook()
        .then((r) => {
          if (r.ok) {
            app.log.info(
              { webhookID: r.webhookID, created: r.created, updated: r.updated },
              "Helius webhook ready"
            );
          } else {
            app.log.warn({ error: r.error }, "Helius webhook skip or failed");
          }
        })
        .catch((err) => {
          app.log.warn({ err }, "Helius webhook ensure failed");
        });

      ensureLpWebhook()
        .then((r) => {
          if (r.ok) {
            app.log.info(
              { webhookID: r.webhookID, created: r.created, updated: r.updated },
              "Helius LP NFT webhook ready"
            );
          } else {
            app.log.warn({ error: r.error }, "Helius LP NFT webhook skip or failed");
          }
        })
        .catch((err) => {
          app.log.warn({ err }, "Helius LP NFT webhook ensure failed");
        });

      // Brand-escrow marketplace — separate third webhook (token / LP / escrow)
      if (process.env.MARKETPLACE_ENABLED === "true") {
        import("./services/telegramService").then(({ ensureTelegramWebhook }) =>
          ensureTelegramWebhook().then((r) =>
            r.ok ? app.log.info("Telegram bot webhook ready") : app.log.warn({ error: r.error }, "Telegram webhook skip/failed")
          )
        ).catch((err) => app.log.warn({ err }, "Telegram webhook ensure failed"));
        ensureEscrowWebhook()
          .then((r) => {
            if (r.ok) {
              app.log.info(
                { webhookID: r.webhookID, created: r.created, updated: r.updated },
                "Helius escrow webhook ready"
              );
            } else {
              app.log.warn({ error: r.error }, "Helius escrow webhook skip or failed");
            }
          })
          .catch((err) => {
            app.log.warn({ err }, "Helius escrow webhook ensure failed");
          });
      }
    });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

main();
