import prisma from "../config/database";
import redis from "../config/redis";
import logger from "../config/logger";
import { notify } from "./notificationService";

const LAMPORTS_PER_SOL = 1_000_000_000n;

/**
 * Called after every confirmed trade (from webhooks.ts and tradeSubscriptions.ts).
 * Checks all non-triggered price alerts for this mint and fires them.
 * Fire-and-forget: caller should .catch(() => {}) this.
 */
export async function checkPriceAlerts(
  mint: string,
  currentPrice: bigint
): Promise<void> {
  const alerts = await prisma.priceAlert.findMany({
    where: { creatorMint: mint, triggered: false },
  });

  if (alerts.length === 0) return;

  const toTrigger = alerts.filter((a) => {
    const target = a.targetPrice;
    return a.direction === "ABOVE"
      ? currentPrice >= target
      : currentPrice <= target;
  });

  if (toTrigger.length === 0) return;

  const triggeredAt = new Date();

  await prisma.priceAlert.updateMany({
    where: { id: { in: toTrigger.map((a) => a.id) } },
    data: { triggered: true, triggeredAt },
  });

  for (const alert of toTrigger) {
    redis
      .publish(
        `alerts:${alert.walletAddress}`,
        JSON.stringify({
          type: "PRICE_ALERT",
          alertId: alert.id,
          creatorHandle: alert.creatorHandle,
          creatorMint: alert.creatorMint,
          targetPrice: alert.targetPrice.toString(),
          direction: alert.direction,
          currentPrice: currentPrice.toString(),
          triggeredAt: triggeredAt.toISOString(),
        })
      )
      .catch((err) => logger.error({ err }, "[AlertService] publish error"));

    // Fan out to email / telegram (in addition to the in-app WS above).
    // Fire-and-forget — checkPriceAlerts is called from the trade hot path
    // (webhooks.ts + tradeSubscriptions.ts) and must never block.
    notify(alert.walletAddress, "PRICE_ALERT", {
      dedupeKey: `alert:${alert.id}`,
      payload: {
        handle: alert.creatorHandle,
        direction: alert.direction,
        targetPriceSol: (Number(alert.targetPrice) / Number(LAMPORTS_PER_SOL)).toFixed(8),
        currentPriceSol: (Number(currentPrice) / Number(LAMPORTS_PER_SOL)).toFixed(8),
      },
    }).catch(() => {});
  }
}
