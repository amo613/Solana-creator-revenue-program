import prisma from "../config/database";
import logger from "../config/logger";
import { launchIpoV2WithRetry } from "../services/solanaService";
import { publishActivity, publishFeedItem, makeFeedId } from "../services/activityFeed";
import {
    send24hNotification,
    send1hNotification,
    sendLiveNotification,
} from "../services/resendMailerService";
import { notify } from "../services/notificationService";

const POLL_INTERVAL_MS = 60_000; // 60s

/** Send notification emails in parallel, catching per-email errors */
async function notifyBatch(
    subscribers: { id: string; email: string; unsubscribeToken: string }[],
    sender: (email: string, unsubscribeToken: string) => Promise<void>,
    markField: "notified24h" | "notified1h" | "notifiedLive"
): Promise<void> {
    await Promise.allSettled(
        subscribers.map(async (sub) => {
            try {
                await sender(sub.email, sub.unsubscribeToken);
                await prisma.preLaunchSubscriber.update({
                    where: { id: sub.id },
                    data: { [markField]: true },
                });
            } catch (err) {
                logger.error({ err, email: sub.email }, "[PreLaunchJob] Email failed");
            }
        })
    );
}

async function runPreLaunchJob(): Promise<void> {
    const now = new Date();
    const in25h = new Date(now.getTime() + 25 * 60 * 60 * 1000);
    const in23h = new Date(now.getTime() + 23 * 60 * 60 * 1000);
    const in65m = new Date(now.getTime() + 65 * 60 * 1000);
    const in55m = new Date(now.getTime() + 55 * 60 * 1000);

    // Load all enabled pre-launches
    const creators = await prisma.creator.findMany({
        where: {
            preLaunchEnabled: true,
            preLaunchAt: { not: null },
        },
        include: {
            preLaunchSubscribers: {
                select: { id: true, email: true, unsubscribeToken: true, notified24h: true, notified1h: true, notifiedLive: true },
            },
        },
    });

    for (const creator of creators) {
        if (!creator.preLaunchAt) continue;
        const launchAt = creator.preLaunchAt;
        const subs = creator.preLaunchSubscribers;

        // ── 24h notification ──────────────────────────────────────────
        if (launchAt >= in23h && launchAt <= in25h) {
            const pending = subs.filter((s) => !s.notified24h);
            if (pending.length > 0) {
                await notifyBatch(
                    pending,
                    (email, token) => send24hNotification(email, creator.handle, creator.displayName, launchAt, token),
                    "notified24h"
                );
                logger.info(`[PreLaunchJob] 24h emails sent for @${creator.handle} (${pending.length})`);
            }
        }

        // ── 1h notification ───────────────────────────────────────────
        if (launchAt >= in55m && launchAt <= in65m) {
            const pending = subs.filter((s) => !s.notified1h);
            if (pending.length > 0) {
                await notifyBatch(
                    pending,
                    (email, token) => send1hNotification(email, creator.handle, creator.displayName, launchAt, token),
                    "notified1h"
                );
                logger.info(`[PreLaunchJob] 1h emails sent for @${creator.handle} (${pending.length})`);
            }
        }

        // ── Auto-launch when time has arrived ─────────────────────────
        if (launchAt <= now && creator.status === "VERIFIED_READY_FOR_IPO") {
            try {
                logger.info(`[PreLaunchJob] Auto-launching IPO for @${creator.handle}`);

                const result = await launchIpoV2WithRetry(creator.walletAddress, 7 * 24 * 60 * 60);

                const updated = await prisma.creator.update({
                    where: { id: creator.id },
                    data: {
                        status: "IPO_ACTIVE",
                        ipoStartAt: new Date(result.startTs * 1000),
                        ipoEndAt: new Date(result.endTs * 1000),
                        poolStatePda: result.poolStatePda,
                        marketProgramVersion: "v2",
                        preLaunchEnabled: false,
                        preLaunchAt: null,
                        preLaunchTagline: null,
                    },
                });

                notify(updated.walletAddress, "CREATOR_IPO_LIVE", {
                    dedupeKey: `ipolive:${updated.id}`,
                    payload: { handle: updated.handle, displayName: updated.displayName },
                }).catch(() => { });

                const ipoTs = Date.now();
                publishActivity({
                    type: "IPO_LAUNCHED",
                    handle: updated.handle,
                    label: `@${updated.handle}`,
                    detail: `${updated.displayName} IPO ist jetzt live! 🚀`,
                    timestamp: ipoTs,
                }).catch(() => { });

                publishFeedItem({
                    id: makeFeedId(),
                    type: "IPO_LAUNCHED",
                    timestamp: ipoTs,
                    creatorHandle: updated.handle,
                    creatorAvatarUrl: updated.avatarUrl ?? null,
                    creatorMint: updated.tokenMint ?? null,
                    payload: {
                        displayName: updated.displayName,
                        ipoStartAt: updated.ipoStartAt?.toISOString() ?? null,
                        ipoEndAt: updated.ipoEndAt?.toISOString() ?? null,
                        ipoPricePerShareLamports: updated.ipoPricePerShareLamports?.toString() ?? null,
                    },
                }).catch(() => { });

                // Send live notifications
                const pendingLive = subs.filter((s) => !s.notifiedLive);
                await notifyBatch(
                    pendingLive,
                    (email, token) => sendLiveNotification(email, creator.handle, creator.displayName, token),
                    "notifiedLive"
                );
                logger.info(`[PreLaunchJob] IPO launched + live emails sent for @${creator.handle}`);
            } catch (err) {
                logger.error({ err }, `[PreLaunchJob] Auto-launch failed for @${creator.handle}`);
            }
        }
    }
}

export function startPreLaunchJob(): void {
    // Run immediately, then every 60s
    runPreLaunchJob().catch((err) =>
        logger.error({ err }, "[PreLaunchJob] Initial run failed")
    );
    setInterval(() => {
        runPreLaunchJob().catch((err) =>
            logger.error({ err }, "[PreLaunchJob] Run failed")
        );
    }, POLL_INTERVAL_MS);
    logger.info("[PreLaunchJob] Started (60s interval)");
}
