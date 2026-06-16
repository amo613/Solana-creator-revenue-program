import type { FastifyRequest, FastifyReply } from "fastify";
import arcjet, { detectBot, shield, tokenBucket } from "@arcjet/node";

const ARCJET_KEY = process.env.ARCJET_KEY;
/** Set to "false" or "0" to disable Arcjet globally (e.g. local dev). Key still required when enabled. */
const ARCJET_ENABLED =
  process.env.ARCJET_ENABLED !== "false" && process.env.ARCJET_ENABLED !== "0";

if (!ARCJET_KEY) {
  console.warn("[Arcjet] ARCJET_KEY not set — protection disabled.");
} else if (!ARCJET_ENABLED) {
  console.warn("[Arcjet] ARCJET_ENABLED is false/0 — protection disabled.");
}

/** Paths that skip the GLOBAL Arcjet hook (health, webhooks, + the click redirector
 *  which must always 302 and has its OWN dedicated bot classifier below). */
const SKIP_ARCJET_PATHS = ["/health", "/api/webhooks", "/l"];

function shouldSkipArcjet(url: string): boolean {
  const path = url.split("?")[0];
  return SKIP_ARCJET_PATHS.some((p) => path === p || path.startsWith(p + "/"));
}

const aj =
  ARCJET_KEY && ARCJET_ENABLED
    ? arcjet({
      key: ARCJET_KEY,
      rules: [
        shield({ mode: "LIVE" }),
        detectBot({
          mode: "LIVE",
          allow: ["CATEGORY:SEARCH_ENGINE"],
        }),
        tokenBucket({
          mode: "LIVE",
          refillRate: 25,
          interval: 10,
          capacity: 50,
        }),
      ],
    })
  : null;

// ── Dedicated bot CLASSIFIER for specific routes (the click redirector). ───────
// Independent of ARCJET_ENABLED — it runs whenever ARCJET_KEY is present (per
// product decision: bot-filtering for click-counting must work even when the
// global WAF/rate-limit hook is off). It only CLASSIFIES (bot or not); it never
// blocks — the redirector still 302s a bot, it just isn't counted as a click.
// Layered: a cheap UA pre-filter first, then Arcjet for sophisticated bots.
const BOT_UA =
  /bot|crawler|spider|crawling|slurp|curl|wget|python|axios|node-fetch|go-http|libwww|java\/|okhttp|headless|phantom|puppeteer|playwright|selenium|preview|facebookexternalhit|whatsapp|telegrambot|discordbot|slackbot|twitterbot|linkedinbot|embedly|prerender|lighthouse|pingdom|uptimerobot|monitor|scrap/i;

const botClassifier = ARCJET_KEY
  ? arcjet({ key: ARCJET_KEY, rules: [detectBot({ mode: "LIVE", allow: [] })] })
  : null;

/** True = this request is a bot and its click must NOT be counted. */
export async function isBotRequest(request: FastifyRequest): Promise<boolean> {
  const ua = (request.headers["user-agent"] as string) || "";
  if (!ua || BOT_UA.test(ua)) return true; // cheap, deterministic pre-filter
  if (botClassifier) {
    try {
      const decision = await botClassifier.protect(request.raw);
      if (decision.isErrored()) return false; // fail-open: already passed the UA filter
      return decision.isDenied(); // allow:[] ⇒ any detected bot is denied
    } catch {
      return false; // Arcjet unreachable → trust the UA pre-filter result (human)
    }
  }
  return false;
}

export async function arcjetProtection(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  if (!aj) return;

  if (shouldSkipArcjet(request.url)) return;

  const decision = await aj.protect(request.raw, { requested: 5 });

  if (decision.isDenied()) {
    if (decision.reason.isRateLimit()) {
      return reply.status(429).send({
        error: "Too many requests",
        message: "Rate limit exceeded. Please try again later.",
      });
    }
    if (decision.reason.isBot()) {
      return reply.status(403).send({
        error: "Forbidden",
        message: "Access denied for Bots.",
      });
    }
    return reply.status(403).send({
      error: "Forbidden",
      message: "Access denied.",
    });
  }
}
