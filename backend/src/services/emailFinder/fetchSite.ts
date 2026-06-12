// emailFinder/fetchSite.ts — fetch a bio-linked page (linktree / personal site)
// and pull e-mails out of its HTML. Bounded: timeout, size cap, one hop.
import axios from "axios";
import { extractEmails, EmailHit } from "./extract";

// A FULL browser header set — many site builders (Lenus, Wix, …) return a 455/403
// bot-challenge to minimal requests but serve the real page to these. Verified:
// fitmitmareike.de went 455→200 and exposed the footer e-mail with these headers.
const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "de-DE,de;q=0.9,en-US;q=0.8,en;q=0.7",
  "Accept-Encoding": "gzip, deflate, br",
  "sec-ch-ua": '"Chromium";v="148", "Google Chrome";v="148", "Not/A)Brand";v="99"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"macOS"',
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
  "sec-fetch-user": "?1",
  "upgrade-insecure-requests": "1",
};

/** Fetch one URL and extract e-mails from its raw HTML (mailto: + visible text). */
export async function emailsFromUrl(url: string): Promise<EmailHit[]> {
  try {
    const res = await axios.get(url, {
      timeout: 12_000,
      maxContentLength: 4_000_000,
      maxRedirects: 5,
      headers: BROWSER_HEADERS,
      responseType: "text",
      decompress: true,
      validateStatus: (s) => s >= 200 && s < 400,
    });
    let host = "";
    try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
    const html = String(res.data ?? "");
    // linktr.ee embeds its data as JSON in the page — the regex catches it anyway.
    // plainOnly: raw HTML/JS must NOT run the de-obfuscation pass (false positives).
    return extractEmails(html, `linked:${host || "site"}`, true);
  } catch {
    return [];
  }
}
