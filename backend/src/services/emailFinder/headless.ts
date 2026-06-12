// emailFinder/headless.ts — B2 fallback: render JS sites with our OWN headless
// Chromium (playwright-core), no third party. Cracks Framer/Wix/linktree-type
// pages whose e-mail only appears after JS runs (proven: kybba.world).
//
// SAFE BY DESIGN: playwright-core + the browser are imported LAZILY and the whole
// thing degrades gracefully to [] if Chromium isn't available (e.g. a Railway box
// without @sparticuz/chromium yet) — it NEVER crashes the request path. Gate it
// behind EMAIL_HEADLESS_ENABLED so it's off unless explicitly turned on.
import logger from "../../config/logger";
import { extractEmails, EmailHit } from "./extract";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36";

export function headlessEnabled(): boolean {
  return process.env.EMAIL_HEADLESS_ENABLED === "true";
}

// resolve a launchable Chromium: an explicit path, the system Chrome, or
// @sparticuz/chromium on serverless — whichever is present.
async function resolveExecutable(): Promise<string | undefined> {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  // common install locations, in order: macOS Chrome (local dev) → Debian chromium
  // (our Railway Dockerfile installs it at /usr/bin/chromium) → none.
  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  try {
    const fs = await import("fs");
    for (const p of candidates) if (fs.existsSync(p)) return p;
  } catch { /* ignore */ }
  // @sparticuz/chromium (serverless) is optional — variable specifier so tsc won't resolve it
  try { const spec = "@sparticuz/chromium"; const sp: any = await import(spec); return await sp.default.executablePath(); } catch { /* not installed */ }
  return undefined; // let playwright use its own download if present
}

/**
 * Render up to `maxUrls` pages and extract e-mails (mailto + visible text).
 * Returns [] (never throws) when headless is disabled/unavailable.
 */
export async function emailsFromUrlsHeadless(urls: string[], maxUrls = 6): Promise<EmailHit[]> {
  if (!headlessEnabled() || urls.length === 0) return [];
  let chromium: any;
  // variable specifier so tsc won't require playwright-core at build time (optional dep)
  try { const spec = "playwright-core"; ({ chromium } = await import(spec)); }
  catch { logger.warn("[emailFinder] headless requested but playwright-core not installed"); return []; }

  const executablePath = await resolveExecutable();
  let browser: any;
  const hits = new Map<string, EmailHit>();
  try {
    browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
    for (const url of urls.slice(0, maxUrls)) {
      const ctx = await browser.newContext({ userAgent: UA });
      const page = await ctx.newPage();
      try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 18_000 });
        await page.waitForTimeout(2200);
        // these closures run in the browser context — reference document via globalThis
        // so the backend tsconfig (no DOM lib) still type-checks
        const text: string = await page.evaluate(() => (globalThis as any).document?.body?.innerText || "");
        const mailtos: string[] = await page.evaluate(() =>
          Array.from((globalThis as any).document.querySelectorAll('a[href^="mailto:"]')).map((a: any) => (a.getAttribute("href") || "").replace("mailto:", ""))
        );
        const html: string = await page.content();
        let host = ""; try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
        for (const h of extractEmails(text, `headless:${host}`, true)) hits.set(h.email, h);
        for (const mt of mailtos) for (const h of extractEmails(mt, `headless:${host}`, true)) hits.set(h.email, h);
        for (const h of extractEmails(html, `headless:${host}`, true)) if (!hits.has(h.email)) hits.set(h.email, h);
        if (hits.size > 0) { await ctx.close(); break; }
      } catch { /* skip this url */ }
      await ctx.close();
    }
  } catch (err) {
    logger.warn({ err }, "[emailFinder] headless render failed — degrading to none");
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
  return [...hits.values()];
}
