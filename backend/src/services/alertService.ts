import prisma from "../config/database";
import redis from "../config/redis";
import logger from "../config/logger";

/**
 * Called after every confirmed trade (from webhooks.ts and tradeSubscriptions.ts).
 * Checks all non-triggered price alerts for this mint and fires them instantly.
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

  // Mark as triggered in DB
  await prisma.priceAlert.updateMany({
    where: { id: { in: toTrigger.map((a) => a.id) } },
    data: { triggered: true, triggeredAt: new Date() },
  });

  // Publish to per-wallet Redis channel → WebSocket clients pick this up
  for (const alert of toTrigger) {
    const payload = JSON.stringify({
      type: "PRICE_ALERT",
      alertId: alert.id,
      creatorHandle: alert.creatorHandle,
      creatorMint: alert.creatorMint,
      targetPrice: alert.targetPrice.toString(),
      direction: alert.direction,
      currentPrice: currentPrice.toString(),
      triggeredAt: new Date().toISOString(),
    });

    redis
      .publish(`alerts:${alert.walletAddress}`, payload)
      .catch((err) => logger.error({ err }, "[AlertService] publish error"));
  }
}
