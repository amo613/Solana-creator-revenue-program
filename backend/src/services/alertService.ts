import prisma from "../config/database";
import redis from "../config/redis";
import logger from "../config/logger";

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

  await prisma.priceAlert.updateMany({
    where: { id: { in: toTrigger.map((a) => a.id) } },
    data: { triggered: true, triggeredAt: new Date() },
  });

  // Publish to Redis — each backend instance publishes to its own Redis,
  // which is intentional: the WS subscriber on the same instance picks it up.
  // The DB polling fallback in alerts.ts WS handler catches the case where
  // the other backend instance triggered first.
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
          triggeredAt: new Date().toISOString(),
        })
      )
      .catch((err) => logger.error({ err }, "[AlertService] publish error"));
  }
}
