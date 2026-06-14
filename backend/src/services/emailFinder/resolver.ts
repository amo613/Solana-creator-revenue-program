// emailFinder/resolver.ts — the two-stage public-email resolver wired to the
// DiscoveryCreator cache (§22.2 integration logic):
//   A) cache check (resolvedEmail fresh < TTL) → return
//   B1) static finder (free) → return + cache
//   B2) own headless render (only if enabled & B1 empty) → return + cache
//   C) persist the outcome → the discovery DB self-enriches over time
import prisma from "../../config/database";
import logger from "../../config/logger";
import { findCreatorEmail } from "./index";
import { fetchProfile } from "./platforms";
import { emailsFromUrlsHeadless } from "./headless";

const TTL_DAYS = Number(process.env.EMAIL_CACHE_TTL_DAYS || "45");

export type ResolveResult = {
  email: string | null;
  source: string | null;     // bio | business_field | linked:<host> | headless:<host> | cache
  fromCache: boolean;
  usedHeadless: boolean;
};

const CONTACT_PATHS = ["impressum", "kontakt", "contact", "about", "legal"];
// Bio links often come WITHOUT a scheme (e.g. TikTok returns "kybba.world/tour").
// Playwright's page.goto() needs an absolute URL with protocol, so normalise here —
// otherwise the headless render silently fails and the e-mail is never found.
function normalizeUrl(l: string): string {
  const t = l.trim();
  return /^https?:\/\//i.test(t) ? t : `https://${t.replace(/^\/+/, "")}`;
}
function withContactPages(links: string[]): string[] {
  const out: string[] = [];
  for (const raw of links) {
    const l = normalizeUrl(raw);
    out.push(l);
    try { const u = new URL(l); if (u.pathname === "/" || u.pathname === "") for (const p of CONTACT_PATHS) out.push(`${u.origin}/${p}`); } catch { /* ignore */ }
  }
  return [...new Set(out)];
}

export async function resolveDiscoveryEmail(platform: string, handle: string): Promise<ResolveResult> {
  const mktPlatform = platform.toUpperCase() as any;
  const disc = await prisma.discoveryCreator.findUnique({ where: { platform_handle: { platform: mktPlatform, handle } } }).catch(() => null);

  // A) fresh cache
  if (disc?.resolvedEmail && disc.emailCheckedAt) {
    const ageMs = Date.now() - disc.emailCheckedAt.getTime();
    if (ageMs < TTL_DAYS * 86400_000) {
      return { email: disc.resolvedEmail, source: "cache", fromCache: true, usedHeadless: false };
    }
  }

  // B1) static finder
  let email: string | null = null;
  let source: string | null = null;
  let usedHeadless = false;
  try {
    const r = await findCreatorEmail(platform, handle);
    if (r.best) { email = r.best; source = r.candidates[0]?.source ?? "static"; }
  } catch (err) {
    logger.warn({ err, platform, handle }, "[resolver] static finder failed");
  }

  // B2) headless fallback (only if enabled and static found nothing)
  if (!email) {
    try {
      const prof = await fetchProfile(platform, handle);
      const links = withContactPages((prof?.links ?? []).filter((l): l is string => typeof l === "string"));
      if (links.length) {
        const hits = await emailsFromUrlsHeadless(links);
        if (hits.length) { email = hits[0].email; source = hits[0].source; usedHeadless = true; }
      }
    } catch (err) {
      logger.warn({ err, platform, handle }, "[resolver] headless fallback failed");
    }
  }

  // C) persist (self-enriching discovery DB) — upsert so unknown handles get a row too
  try {
    await prisma.discoveryCreator.upsert({
      where: { platform_handle: { platform: mktPlatform, handle } },
      create: { platform: mktPlatform, handle, resolvedEmail: email, emailSource: source, emailCheckedAt: new Date() },
      update: { resolvedEmail: email, emailSource: source, emailCheckedAt: new Date() },
    });
  } catch (err) {
    logger.warn({ err }, "[resolver] cache write failed");
  }

  return { email, source, fromCache: false, usedHeadless };
}
