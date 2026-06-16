// emailFinder/ — find a creator's PUBLIC contact e-mail from public sources only
// (profile bio/description, the platform's public business-e-mail field, and
// bio-linked pages like linktree/website). NO third-party gated tools, no
// reCAPTCHA bypass. Always returns candidates WITH their source so the caller
// can see exactly where each e-mail came from (resolves "which one is right").
//
// Per user (2026-06-11): isolated module, searches the creator on the GIVEN
// platform (X / YOUTUBE / TIKTOK / "later" INSTAGRAM). Since the §20.5 build it
// is wired into the discovery routes via ./resolver.ts (cache → B1 static →
// B2 headless → DiscoveryCreator cache).
import { fetchProfile, ProfileData } from "./platforms";
import { extractEmails, EmailHit } from "./extract";
import { emailsFromUrl } from "./fetchSite";

export type EmailFinderResult = {
  platform: string;
  handle: string;
  displayName: string | null;
  candidates: EmailHit[];   // de-duplicated, each tagged with where it was found
  best: string | null;      // highest-priority candidate (business field > bio > linked)
  checkedLinks: string[];
  profileFound: boolean;
};

const SOURCE_RANK = (s: string): number => {
  if (s.startsWith("business")) return 0;   // dedicated public contact e-mail
  if (s.startsWith("bio")) return 1;        // e-mail written into the bio
  if (s.startsWith("linked")) return 2;     // found on a linked page
  return 3;
};

export async function findCreatorEmail(platform: string, handle: string, opts?: { maxLinks?: number }): Promise<EmailFinderResult> {
  const maxLinks = opts?.maxLinks ?? 8; // homepage + its contact subpages
  const profile = await fetchProfile(platform, handle);
  if (!profile) {
    return { platform, handle, displayName: null, candidates: [], best: null, checkedLinks: [], profileFound: false };
  }

  const hits = new Map<string, EmailHit>();
  const add = (h: EmailHit) => {
    const prev = hits.get(h.email);
    if (!prev || SOURCE_RANK(h.source) < SOURCE_RANK(prev.source)) hits.set(h.email, h);
  };

  if (profile.directEmail) add({ email: profile.directEmail.toLowerCase(), source: "business_field" });
  for (const h of extractEmails(profile.bio, "bio")) add(h);

  // crawl linked pages + their contact subpages (EU creators are legally
  // required to publish a contact e-mail in /impressum — high-value target)
  const checked: string[] = [];
  for (const link of withContactPages(dedupeLinks(profile.links)).slice(0, maxLinks)) {
    checked.push(link);
    for (const h of await emailsFromUrl(link)) add(h);
    if (hits.size > 0 && [...hits.values()].some((x) => x.source.startsWith("business") || x.source.startsWith("bio"))) break; // already have a strong hit
  }

  const candidates = [...hits.values()].sort((a, b) => SOURCE_RANK(a.source) - SOURCE_RANK(b.source));
  return {
    platform: profile.platform,
    handle: profile.handle,
    displayName: profile.displayName,
    candidates,
    best: candidates[0]?.email ?? null,
    checkedLinks: checked,
    profileFound: true,
  };
}

// for each homepage, also probe the usual contact subpages (DE/EU + EN). Single
// source — also used by resolver.ts (B2 headless). Scheme-less bio links (TikTok's
// "kybba.world/tour") are normalized to https:// so callers don't each re-do it.
const CONTACT_PATHS = ["impressum", "kontakt", "contact", "about", "ueber-mich", "legal"];
function normalizeUrl(l: string): string {
  const t = l.trim();
  return /^https?:\/\//i.test(t) ? t : `https://${t.replace(/^\/+/, "")}`;
}
export function withContactPages(links: string[]): string[] {
  const out: string[] = [];
  for (const raw of links) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const l = normalizeUrl(raw);
    out.push(l);
    try {
      const u = new URL(l);
      if (u.pathname === "/" || u.pathname === "") for (const p of CONTACT_PATHS) out.push(`${u.origin}/${p}`);
    } catch { /* skip */ }
  }
  return [...new Set(out)];
}

function dedupeLinks(links: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of links) {
    if (typeof raw !== "string") continue;            // defensive: actors return mixed shapes
    let l = raw.trim();
    if (!l) continue;
    // bare domains (TikTok bioLink "kybba.world/tour") have no protocol → add it
    if (!/^https?:\/\//i.test(l)) {
      if (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(l)) l = "https://" + l;
      else continue;
    }
    const k = l.toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(l); }
  }
  return out;
}

export type { ProfileData };
export { fetchProfile };
