import dotenv from "dotenv";
dotenv.config();

import { buildApp } from "./app";
import { startTradeSubscriptions } from "./services/tradeSubscriptions";
import { startIpoMonitorJob } from "./jobs/ipoMonitorJob";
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

  try {
    startTradeSubscriptions();
    startIpoMonitorJob();
    await app.listen({ port, host: "0.0.0.0" });
    app.log.info(`Server running on http://0.0.0.0:${port}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

main();
