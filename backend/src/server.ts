import dotenv from "dotenv";
dotenv.config();

import { buildApp } from "./app";
import { startTradeSubscriptions } from "./services/tradeSubscriptions";
import { startIpoMonitorJob } from "./jobs/ipoMonitorJob";
import { ensureWebhook } from "./services/heliusWebhookService";
import "./jobs/metricsJob";
import "./jobs/snapshotJob";

function parsePort(value: string | undefined): number {
  const n = parseInt(value || "3001", 10);
  return Number.isNaN(n) || n <= 0 ? 3001 : n;
}

async function main() {
  let app;
  try {
    app = await buildApp();
  } catch (err) {
    console.error("Failed to build app:", err);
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

  try {
    startTradeSubscriptions();
    await app.listen({ port, host: "0.0.0.0" });
    app.log.info(`Server running on http://0.0.0.0:${port}`);
    setImmediate(() => {
      Promise.resolve(startIpoMonitorJob()).catch((err) => {
        app.log.error("Failed to start IPO monitor job:", err);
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
    });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

main();
