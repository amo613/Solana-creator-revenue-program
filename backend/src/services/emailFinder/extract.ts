// emailFinder/extract.ts — pull e-mail candidates out of arbitrary text/HTML.
// Dependency-free (regex only). Handles plain + obfuscated forms.

const IMG_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i;
// domains that are never a creator's contact e-mail (infra / placeholders / trackers)
const JUNK_DOMAINS = [
  "example.com", "example.org", "sentry.io", "wixpress.com", "schema.org",
  "w3.org", "googleapis.com", "gstatic.com", "google.com", "facebook.com",
  "instagram.com", "fbcdn.net", "cloudflare.com", "sentry-next.wixpress.com",
  "domain.com", "email.com", "yourdomain.com", "test.com", "u.com",
];

const PLAIN = /[a-z0-9][a-z0-9._%+-]*@[a-z0-9.-]+\.[a-z]{2,}/gi;
// obfuscated: "name (at) gmail (dot) com", "name [at] domain dot io".
// The at/dot WORDS require word-boundaries (\bat\b / \bdot\b) so we never match
// the "at" inside "location" or the "dot" inside a word. Used on human bio text
// ONLY (never on raw HTML — too noisy).
const OBFUSCATED =
  /([a-z0-9._%+-]+)\s*(?:[\(\[\{]\s*at\s*[\)\]\}]|\bat\b)\s*([a-z0-9.-]+?)\s*(?:[\(\[\{]\s*dot\s*[\)\]\}]|\bdot\b)\s*([a-z]{2,})\b/gi;

function clean(raw: string): string | null {
  let e = raw.trim().toLowerCase().replace(/^mailto:/, "").replace(/[.,;:]+$/, "");
  if (!e.includes("@")) return null;
  const [local, domain] = e.split("@");
  if (!local || !domain || !domain.includes(".")) return null;
  if (IMG_EXT.test(e)) return null;
  if (JUNK_DOMAINS.some((d) => domain === d || domain.endsWith("." + d))) return null;
  if (/^[0-9a-f]{16,}$/.test(local)) return null; // hex tracking blob
  if (local.length > 64 || e.length > 100) return null;
  return e;
}

export type EmailHit = { email: string; source: string };

/**
 * Extract de-duplicated e-mail candidates from a blob, tagged with `source`.
 * `plainOnly` (for raw HTML from linked sites) skips the de-obfuscation pass —
 * obfuscation matching on minified JS produces garbage (location.replace, etc.).
 */
export function extractEmails(text: string | null | undefined, source: string, plainOnly = false): EmailHit[] {
  if (!text) return [];
  const out = new Map<string, EmailHit>();
  for (const m of text.matchAll(PLAIN)) {
    const e = clean(m[0]);
    if (e && !out.has(e)) out.set(e, { email: e, source });
  }
  if (!plainOnly) {
    for (const m of text.matchAll(OBFUSCATED)) {
      const e = clean(`${m[1]}@${m[2]}.${m[3]}`);
      if (e && !out.has(e)) out.set(e, { email: e, source: `${source}(deobfuscated)` });
    }
  }
  return [...out.values()];
}
