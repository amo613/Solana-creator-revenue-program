// redirect.ts — branded click-tracking redirector for the CLICKS metric.
//   GET /l/:shortId → record ONE de-duplicated, bot-filtered click → 302 to the
//   campaign's destination URL. A new unique click immediately resolves its milestone/
//   quest goal via onClickRecorded (event-driven; we own the click, so no polling).
//
// v1 anti-fraud (per product decision): salted IP-HASH dedup (one valid click per
// IP per link, enforced by the @@unique) + a user-agent bot filter. v2 will add a
// device fingerprint + datacenter/VPN reputation. Bots and repeat-IP visitors are
// STILL redirected (good UX) but do NOT increment the metric.
import { FastifyInstance, FastifyRequest } from "fastify";
import crypto from "crypto";
import prisma from "../config/database";
import logger from "../config/logger";
import { isBotRequest } from "../middleware/arcjet";
import { onClickRecorded } from "../jobs/questTrackingJob";

const IP_SALT = process.env.CLICK_IP_SALT || "klout-click-v1";

function clientIp(req: FastifyRequest): string {
  const xff = (req.headers["x-forwarded-for"] as string) || "";
  return xff.split(",")[0].trim() || req.ip || "0.0.0.0";
}

function hashIp(ip: string): string {
  return crypto.createHash("sha256").update(ip + IP_SALT).digest("hex");
}

export default async function redirectRoutes(app: FastifyInstance) {
  app.get<{ Params: { shortId: string } }>("/:shortId", async (req, reply) => {
    const link = await prisma.trackedLink.findUnique({ where: { shortId: req.params.shortId } });
    if (!link) return reply.code(404).type("text/plain").send("Link not found");

    // Bot classification: dedicated Arcjet detector (key-gated, independent of the
    // global ARCJET_ENABLED) with a UA pre-filter. Bots are still redirected, just
    // never counted as clicks.
    const ua = (req.headers["user-agent"] as string) || "";
    const isBot = await isBotRequest(req);

    // Record UNIQUE, non-bot clicks. The create + the @@unique([trackedLinkId, ipHash])
    // constraint dedup atomically: a fresh row = a new click; a P2002 = a repeat from
    // the same IP. The click COUNT is always derived from count(LinkClick) — there is
    // no cached counter to diverge from (single source of truth).
    if (!isBot) {
      const ipHash = hashIp(clientIp(req));
      try {
        await prisma.linkClick.create({ data: { trackedLinkId: link.id, ipHash, ua: ua.slice(0, 300) } });
        // EVENT-DRIVEN: a new unique click may cross the milestone/quest goal → resolve it
        // NOW (we own the click, so no polling needed). Async — never blocks the 302.
        setImmediate(() => onClickRecorded(link.id).catch((err) => logger.warn({ err: err?.message, shortId: req.params.shortId }, "[redirect] click resolve failed")));
      } catch (e: any) {
        if (e?.code !== "P2002") logger.warn({ err: e?.message, shortId: req.params.shortId }, "[redirect] click record failed");
      }
    }

    // 302 (temporary) so every visit re-hits us — never 301 (browser-cached).
    // destinationUrl is validated to be an absolute http(s) URL at mint time.
    return reply.redirect(link.destinationUrl);
  });
}
