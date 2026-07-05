const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
// Sender: any address on the Resend-verified domain klout.online (no mailbox needed)
const FROM_EMAIL = process.env.EMAIL_FROM || "info@klout.online";
const FROM_NAME = "Klout";

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

// Klout brand font stack — Geist with system fallbacks (web fonts don't load in mail clients)
const FONT = "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

interface MailPayload {
    from: { email: string; name: string };
    to: { email: string }[];
    subject: string;
    html: string;
    // Optional custom headers — used for RFC 8058 List-Unsubscribe (Gmail/Yahoo one-click).
    headers?: Record<string, string>;
}

async function sendMail(payload: MailPayload): Promise<void> {
    if (!RESEND_API_KEY) return; // silently skip in dev without key
    const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${RESEND_API_KEY}`,
        },
        // Resend wants `from` as a string and `to` as a string[]; our templates build
        // a nested { email, name } object, so translate to Resend's flat shape here.
        body: JSON.stringify({
            from: `${payload.from.name} <${payload.from.email}>`,
            to: payload.to.map((t) => t.email),
            subject: payload.subject,
            html: payload.html,
            ...(payload.headers ? { headers: payload.headers } : {}),
        }),
    });
    if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Resend error ${res.status}: ${text}`);
    }
}

function ipoUrl(handle: string) {
    return `${FRONTEND_URL}/pre-launch/${encodeURIComponent(handle)}`;
}

function liveUrl(handle: string) {
    return `${FRONTEND_URL}/creators/${encodeURIComponent(handle)}`;
}

// ── Klout-branded email shell ──────────────────────────────────────────────
// Dark canvas (#07080a), glass card (#0c0e12), lime CTA, accent per urgency.
// Table-based + inline CSS so it renders consistently in Gmail/Apple Mail/etc.

type Accent = { hex: string; fill: string; border: string; glow: string };

const ACCENT_GREEN: Accent = {
    hex: "#3ddc97",
    fill: "rgba(61,220,151,0.10)",
    border: "rgba(61,220,151,0.30)",
    glow: "rgba(61,220,151,0.12)",
};
const ACCENT_PURPLE: Accent = {
    hex: "#a78bfa",
    fill: "rgba(139,92,246,0.12)",
    border: "rgba(139,92,246,0.32)",
    glow: "rgba(139,92,246,0.12)",
};
const ACCENT_LIME: Accent = {
    hex: "#d2ff3a",
    fill: "rgba(210,255,58,0.10)",
    border: "rgba(210,255,58,0.32)",
    glow: "rgba(210,255,58,0.12)",
};

const LIME = "#d2ff3a";
const BG_CANVAS = "#07080a";
const BG_CARD = "#0c0e12";
const INK_0 = "#f2f4f7";
const INK_1 = "#b0b8c4";
const INK_2 = "#6b7585";

interface ShellOpts {
    preheader: string;
    accent: Accent;
    badge: string; // uppercase pill text, may contain a leading dot span
    heading: string; // HTML allowed
    body: string; // HTML paragraph(s)
    ctaText: string;
    ctaUrl: string;
    unsubscribeUrl: string;
    footerNote: string;
}

function emailShell(o: ShellOpts): string {
    // Dark backgrounds: Gmail ignores background-color on <body>/<table>, so the
    // canvas + card colors are set via bgcolor ATTRIBUTES on the <td>s (most reliable).
    return `<!DOCTYPE html>
<html lang="de" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="dark">
  <meta name="supported-color-schemes" content="dark">
  <style type="text/css">
    :root { color-scheme: dark; supported-color-schemes: dark; }
    /* Keep our dark canvas in clients that auto-invert (Gmail/Outlook dark mode) */
    [data-ogsc] body, [data-ogsb] body { background-color: ${BG_CANVAS} !important; }
  </style>
  <title>Klout</title>
</head>
<body style="margin:0;padding:0;background-color:${BG_CANVAS};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${o.preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BG_CANVAS}" style="background-color:${BG_CANVAS};margin:0;padding:0;">
    <tr>
      <td bgcolor="${BG_CANVAS}" align="center" style="background-color:${BG_CANVAS};padding:40px 16px;">
        <table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0" style="width:520px;max-width:520px;">

          <!-- Brand wordmark -->
          <tr>
            <td style="padding:0 6px 22px;">
              <span style="font-family:${FONT};font-size:22px;font-weight:800;letter-spacing:-0.03em;color:${LIME};">Klout</span>
            </td>
          </tr>

          <!-- Card -->
          <tr>
            <td bgcolor="${BG_CARD}" style="background-color:${BG_CARD};border:1px solid rgba(255,255,255,0.08);border-radius:16px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BG_CARD}" style="background-color:${BG_CARD};border-radius:16px;">
                <!-- accent top strip -->
                <tr><td bgcolor="${o.accent.hex}" style="height:3px;font-size:0;line-height:0;background-color:${o.accent.hex};border-top-left-radius:16px;border-top-right-radius:16px;">&nbsp;</td></tr>
                <!-- content -->
                <tr>
                  <td bgcolor="${BG_CARD}" style="background-color:${BG_CARD};padding:34px 34px 36px;border-bottom-left-radius:16px;border-bottom-right-radius:16px;">

                    <span style="display:inline-block;padding:7px 13px;border-radius:999px;background-color:${o.accent.fill};border:1px solid ${o.accent.border};color:${o.accent.hex};font-family:${FONT};font-size:11px;font-weight:700;letter-spacing:0.12em;line-height:1;">${o.badge}</span>

                    <h1 style="margin:20px 0 14px;font-family:${FONT};font-size:26px;line-height:1.22;font-weight:800;letter-spacing:-0.02em;color:${INK_0};">${o.heading}</h1>

                    ${o.body}

                    <!-- CTA -->
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 4px;">
                      <tr>
                        <td align="center" bgcolor="${LIME}" style="border-radius:10px;background-color:${LIME};">
                          <a href="${o.ctaUrl}" target="_blank" style="display:inline-block;padding:14px 34px;font-family:${FONT};font-size:15px;font-weight:700;letter-spacing:-0.01em;color:${BG_CANVAS};text-decoration:none;border-radius:10px;">${o.ctaText}</a>
                        </td>
                      </tr>
                    </table>

                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:22px 10px 0;">
              <p style="margin:0;font-family:${FONT};font-size:11px;line-height:1.7;color:${INK_2};">
                ${o.footerNote}<br>
                <a href="${o.unsubscribeUrl}" target="_blank" style="color:${INK_2};text-decoration:underline;">Abmelden</a>
                &nbsp;·&nbsp; <span style="color:${LIME};font-weight:700;">Klout</span> — Creator Stock Market
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function para(html: string): string {
    return `<p style="margin:0 0 14px;font-family:${FONT};font-size:15px;line-height:1.65;color:${INK_1};">${html}</p>`;
}

function highlight(text: string, accent: Accent): string {
    return `<span style="color:${accent.hex};font-weight:600;">${text}</span>`;
}

// Escape USER-CONTROLLED text before interpolating it into email HTML (agency names/bios etc.) —
// without this, an agency named `<a href=…>` injects live markup into a Klout-branded mail.
function escapeHtml(s: string): string {
    return s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export async function send24hNotification(
    email: string,
    handle: string,
    displayName: string,
    launchAt: Date,
    unsubscribeToken: string
): Promise<void> {
    const launchStr = launchAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
    const a = ACCENT_PURPLE;
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email }],
        subject: `${displayName} IPO startet in 24 Stunden`,
        html: emailShell({
            preheader: `Das IPO von @${handle} startet am ${launchStr}.`,
            accent: a,
            badge: "IPO IN 24 STUNDEN",
            heading: "Noch 24 Stunden.",
            body:
                para(`Das IPO von ${highlight("@" + handle, a)} (<em style="color:${INK_0};font-style:normal;">${displayName}</em>) startet am <strong style="color:${INK_0};">${launchStr}</strong>.`) +
                para("Sei von der ersten Sekunde an dabei und sichere dir Anteile direkt zum Launch."),
            ctaText: "Zur IPO-Seite →",
            ctaUrl: ipoUrl(handle),
            unsubscribeUrl: `${FRONTEND_URL}/api/pre-launch/${handle}/unsubscribe/${unsubscribeToken}`,
            footerNote: `Du erhältst diese E-Mail, weil du dich für Updates zu @${handle} angemeldet hast.`,
        }),
    });
}

export async function send1hNotification(
    email: string,
    handle: string,
    displayName: string,
    launchAt: Date,
    unsubscribeToken: string
): Promise<void> {
    const launchStr = launchAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
    const a = ACCENT_LIME;
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email }],
        subject: `${displayName} IPO startet in 1 Stunde (${launchStr})`,
        html: emailShell({
            preheader: `Gleich geht's los — @${handle} startet um ${launchStr}.`,
            accent: a,
            badge: "IPO IN 1 STUNDE",
            heading: "Gleich geht's los.",
            body:
                para(`Das IPO von ${highlight("@" + handle, a)} startet um <strong style="color:${INK_0};">${launchStr}</strong>.`) +
                para("Halte dich bereit — Anteile sind direkt nach dem Launch handelbar."),
            ctaText: "Jetzt bereit machen →",
            ctaUrl: ipoUrl(handle),
            unsubscribeUrl: `${FRONTEND_URL}/api/pre-launch/${handle}/unsubscribe/${unsubscribeToken}`,
            footerNote: `Du erhältst diese E-Mail, weil du dich für Updates zu @${handle} angemeldet hast.`,
        }),
    });
}

export async function sendLiveNotification(
    email: string,
    handle: string,
    displayName: string,
    unsubscribeToken: string
): Promise<void> {
    const a = ACCENT_LIME;
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email }],
        subject: `${displayName} IPO ist jetzt LIVE`,
        html: emailShell({
            preheader: `Das IPO von @${handle} ist live — Anteile sind jetzt handelbar.`,
            accent: a,
            badge: `<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background-color:${a.hex};vertical-align:baseline;">&nbsp;</span>&nbsp; LIVE JETZT`,
            heading: `${highlight("@" + handle, a)} ist live.`,
            body:
                para(`Das IPO von <em style="color:${INK_0};font-style:normal;">${displayName}</em> ist soeben gestartet — die ersten Anteile sind <strong style="color:${INK_0};">jetzt handelbar</strong>.`) +
                para("Sichere dir deinen Einstieg, bevor sich der Markt bewegt, und werde Teil der Creator-Community."),
            ctaText: "Anteile kaufen →",
            ctaUrl: liveUrl(handle),
            unsubscribeUrl: `${FRONTEND_URL}/api/pre-launch/${handle}/unsubscribe/${unsubscribeToken}`,
            footerNote: `Du erhältst diese E-Mail, weil du dich für Updates zu @${handle} angemeldet hast.`,
        }),
    });
}

// Brand → unregistered creator outreach (§22.2): "Brand X wants to work with you
// — claim your Klout profile". Sent to a PUBLIC business e-mail resolved from
// public sources. Includes a claim link + a List-Unsubscribe header (one-click).
export async function sendBrandOutreachEmail(opts: {
    email: string;
    brandName: string;
    creatorHandle: string;
    platform: string;
    offerText?: string;
    claimUrl: string;
}): Promise<void> {
    const a = ACCENT_LIME;
    const offer = opts.offerText ? para(highlight(opts.offerText, a)) : "";
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email: opts.email }],
        subject: `${opts.brandName} wants to collaborate with you on Klout`,
        headers: { "List-Unsubscribe": `<mailto:${FROM_EMAIL}?subject=unsubscribe>` },
        html: emailShell({
            preheader: `${opts.brandName} left you a collaboration offer.`,
            accent: a,
            badge: "BRAND REQUEST",
            heading: `${opts.brandName} wants to work with you.`,
            body:
                para(`Hi @${opts.creatorHandle}, <strong style="color:${INK_0};">${opts.brandName}</strong> left you a collaboration offer via Klout (your ${opts.platform} presence).`) +
                offer +
                para("Click below to claim your profile and view the offer with on-chain-secured escrow — no risk, payment only after verified delivery."),
            ctaText: "Claim profile & view offer →",
            ctaUrl: opts.claimUrl,
            unsubscribeUrl: `mailto:${FROM_EMAIL}?subject=unsubscribe`,
            footerNote: `You're receiving this one-time B2B request because your business address is publicly listed on your ${opts.platform} profile.`,
        }),
    });
}

// Agency bulk-roster outreach (AGENCY.md §5.5.5). Sent to an off-platform creator
// email the agency supplied. MUST carry the "not on their roster? unsubscribe + report"
// line — the agency attested the roster, but the creator gets the final say.
export async function sendAgencyOutreachEmail(opts: {
    email: string;
    agencyName: string;
    commissionBps: number;
    message?: string;
    signupUrl: string;
    reportUrl: string;
}): Promise<void> {
    const a = ACCENT_LIME;
    const pct = (opts.commissionBps / 100).toFixed(opts.commissionBps % 100 === 0 ? 0 : 2);
    // agencyName + message are AGENCY-controlled free text → escape before any HTML context
    // (subject stays raw: it is a plain-text header, entities would render literally there).
    const name = escapeHtml(opts.agencyName);
    const note = opts.message ? para(highlight(`“${escapeHtml(opts.message)}”`, a)) : "";
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email: opts.email }],
        subject: `${opts.agencyName} added you to their roster on Klout`,
        headers: { "List-Unsubscribe": `<mailto:${FROM_EMAIL}?subject=unsubscribe>` },
        html: emailShell({
            preheader: `${name} wants to manage your brand deals (${pct}% commission).`,
            accent: a,
            badge: "AGENCY INVITE",
            heading: `${name} invited you to their roster.`,
            body:
                para(`<strong style="color:${INK_0};">${name}</strong> added you to their roster on Klout and offers to manage your brand deals for a <strong style="color:${INK_0};">${pct}%</strong> commission.`) +
                note +
                para(`Sign up with <strong style="color:${INK_0};">this email address</strong> to review and accept — the invite lands in your dashboard automatically once you verify it, and nothing binds until you say yes. <strong>Not represented by ${name}?</strong> Ignore this email, unsubscribe below, or <a href="${opts.reportUrl}" style="color:${a.hex};">report it here</a>.`),
            ctaText: "Sign up & review →",
            ctaUrl: opts.signupUrl,
            unsubscribeUrl: `mailto:${FROM_EMAIL}?subject=unsubscribe`,
            footerNote: `An agency listed you as one of their creators. You are always in control — accepting is one tap, and you can decline or report at any time.`,
        }),
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Generic event mailer (NOTIFICATIONS-PRIVY-PLAN.md §4.2)
// Used by notificationService.notify(). The 3 functions above stay untouched
// (PreLaunchSubscriber pipeline) — this section is additive.
// ─────────────────────────────────────────────────────────────────────────────

const ACCENT_RED: Accent = {
    hex: "#ef4444",
    fill: "rgba(239,68,68,0.10)",
    border: "rgba(239,68,68,0.32)",
    glow: "rgba(239,68,68,0.12)",
};

export type NotificationEvent =
    // Creator-lifecycle
    | "CREATOR_REVENUE_VERIFIED"
    | "CREATOR_READY_FOR_IPO"
    | "CREATOR_IPO_LIVE"
    | "CREATOR_LISTED"
    | "CREATOR_IPO_FAILED"
    | "CREATOR_DIVIDEND_DUE"
    | "CREATOR_DEFAULT_WARNING"
    | "CREATOR_DEFAULTED"
    | "CREATOR_VESTING_FAILED"
    // Investor
    | "PRICE_ALERT"
    | "DIVIDEND_CLAIMABLE"
    | "HELD_CREATOR_IPO"
    | "HELD_CREATOR_LISTED"
    | "HELD_CREATOR_DEFAULT"
    | "HELD_CREATOR_IPO_FAILED"
    | "PORTFOLIO_MOVE"
    // Marketplace (MARKETPLACE-ESCROW.md T-059)
    | "MARKET_INVITE"
    | "MARKET_APPLICATION"
    | "MARKET_DEAL_OPENED"
    | "MARKET_MILESTONE_HOLD"
    | "MARKET_MILESTONE_RELEASED"
    | "MARKET_QUEST_CLAIMABLE"
    | "MARKET_DISPUTE"
    // Agency + Cooperation (AGENCY.md §7 / §E0)
    | "AGENCY_INVITE"
    | "AGENCY_INVITE_RECEIVED"
    | "AGENCY_INVITE_REMINDER"
    | "AGENCY_LINK_ACCEPTED"
    | "AGENCY_LINK_REVOKED"
    | "AGENCY_DEAL_OPENED"
    | "AGENCY_COMMISSION_ACCRUED"
    | "AGENCY_PAYOUT"
    | "COOPERATION_REQUEST"
    | "COOPERATION_ACCEPTED"
    | "COOPERATION_DECLINED";

// URL helpers — all centralised on FRONTEND_URL so renderers stay env-agnostic.
const creatorDashboardUrl = () => `${FRONTEND_URL}/creator`;
const creatorPageUrl = (handle: string) => `${FRONTEND_URL}/creators/${encodeURIComponent(handle)}`;
const ipoPageUrl = (handle: string) => `${FRONTEND_URL}/ipo/${encodeURIComponent(handle)}`;
const dividendPageUrl = (handle: string) => `${FRONTEND_URL}/creators/${encodeURIComponent(handle)}/dividends`;
const portfolioUrl = () => `${FRONTEND_URL}/portfolio`;

interface RenderedEmail {
    subject: string;
    preheader: string;
    badge: string;   // may carry a leading dot <span> — stripped for non-email channels
    heading: string; // HTML allowed (highlight() spans)
    body: string;    // HTML paragraphs (para())
    ctaText: string;
    ctaUrl: string;
    html: string;
}

// Build a RenderedEmail: render the email HTML once via emailShell, and keep the
// content bits (subject/badge/heading/body/CTA) so the SAME copy can feed Telegram
// + in-app via renderEventText() — one source of truth, no per-channel duplication.
function mk(subject: string, o: ShellOpts): RenderedEmail {
    return {
        subject,
        preheader: o.preheader,
        badge: o.badge,
        heading: o.heading,
        body: o.body,
        ctaText: o.ctaText,
        ctaUrl: o.ctaUrl,
        html: emailShell(o),
    };
}

// Reduce our email HTML (para()/highlight()/<strong>/<em> + entities) to clean plain
// text for the Telegram + in-app channels. Paragraphs → blank lines; tags dropped.
function htmlToPlain(html: string): string {
    return html
        .replace(/<\/p>/gi, "\n\n")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/[ \t]+/g, " ")
        .replace(/ *\n */g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/**
 * Map an event + payload → email Shell options. Each case returns the four
 * variable bits (subject/preheader/heading/body/CTA + accent); the rest comes
 * from the shared `emailShell()` template so the look is always Klout-branded.
 *
 * Payload is loosely typed because notify() is called from many sites with
 * different fields; each case picks what it needs and ignores the rest.
 */
function renderEvent(
    event: NotificationEvent,
    p: Record<string, unknown>,
    unsubscribeUrl: string
): RenderedEmail {
    const handle = (p.handle as string | undefined) ?? "";
    const displayName = (p.displayName as string | undefined) ?? `@${handle}`;
    const atHandle = handle ? `@${handle}` : displayName;

    switch (event) {
        // ── Marketplace (T-059) — one shared Klout layout; the specifics come
        // via payload: { subject, badge, heading, body, ctaText, ctaUrl }.
        case "MARKET_INVITE":
        case "MARKET_APPLICATION":
        case "MARKET_DEAL_OPENED":
        case "MARKET_MILESTONE_HOLD":
        case "MARKET_MILESTONE_RELEASED":
        case "MARKET_QUEST_CLAIMABLE":
        case "MARKET_DISPUTE":
        // ── Agency + Cooperation (AGENCY.md §7) — same payload-driven layout;
        // every call site passes subject/badge/heading/body/ctaText/ctaUrl.
        case "AGENCY_INVITE":
        case "AGENCY_INVITE_RECEIVED":
        case "AGENCY_INVITE_REMINDER":
        case "AGENCY_LINK_ACCEPTED":
        case "AGENCY_LINK_REVOKED":
        case "AGENCY_DEAL_OPENED":
        case "AGENCY_COMMISSION_ACCRUED":
        case "AGENCY_PAYOUT":
        case "COOPERATION_REQUEST":
        case "COOPERATION_ACCEPTED":
        case "COOPERATION_DECLINED": {
            const a = event === "MARKET_DISPUTE" ? ACCENT_GREEN : ACCENT_LIME;
            const subject = (p.subject as string) ?? "Klout Marketplace — Update";
            const bodyText = (p.body as string) ?? "";
            return mk(subject, {
                    preheader: bodyText.slice(0, 110),
                    accent: a,
                    badge: (p.badge as string) ?? "MARKETPLACE",
                    heading: (p.heading as string) ?? subject,
                    body: para(bodyText),
                    ctaText: (p.ctaText as string) ?? "Go to the Marketplace →",
                    ctaUrl: (p.ctaUrl as string) ?? `${FRONTEND_URL}/marketplace`,
                    unsubscribeUrl,
                    footerNote: "You're receiving this email because of activity in the Klout Marketplace.",
            });
        }
        case "CREATOR_REVENUE_VERIFIED": {
            const a = ACCENT_GREEN;
            return mk(`Deine Revenue ist verifiziert — auf zum IPO`, {
                    preheader: `Klout hat deine Einnahmen geprüft. Der nächste Schritt: IPO-Setup.`,
                    accent: a,
                    badge: "REVENUE VERIFIZIERT",
                    heading: "Deine Revenue ist bestätigt.",
                    body:
                        para(`Wir haben deine deklarierten Einnahmen geprüft und ${highlight("verifiziert", a)}. Du bist jetzt einen Schritt vor dem IPO.`) +
                        para("Im Dashboard kannst du Offering-Prozent, Preis und Startzeitpunkt festlegen — danach geht's live."),
                    ctaText: "Zum Creator-Dashboard →",
                    ctaUrl: creatorDashboardUrl(),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als verifizierter Creator auf Klout.`,
            });
        }
        case "CREATOR_READY_FOR_IPO": {
            const a = ACCENT_LIME;
            return mk(`IPO-Setup steht — du bist bereit zum Launch`, {
                    preheader: `Preis und Offering sind gesetzt. Du kannst jetzt jederzeit launchen.`,
                    accent: a,
                    badge: "BEREIT FÜR IPO",
                    heading: "Du bist startklar.",
                    body:
                        para(`Dein IPO-Setup ist ${highlight("vollständig", a)} — Preis, Offering und Token sind bereit.`) +
                        para("Im Dashboard kannst du den Launch-Zeitpunkt planen oder direkt starten."),
                    ctaText: "Launch planen →",
                    ctaUrl: creatorDashboardUrl(),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als verifizierter Creator auf Klout.`,
            });
        }
        case "CREATOR_IPO_LIVE": {
            const a = ACCENT_LIME;
            return mk(`Dein IPO ist LIVE — ${atHandle}`, {
                    preheader: `Anteile an ${atHandle} sind ab sofort kaufbar.`,
                    accent: a,
                    badge: `<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background-color:${a.hex};vertical-align:baseline;">&nbsp;</span>&nbsp; IPO LIVE`,
                    heading: "Dein IPO läuft.",
                    body:
                        para(`Der Presale für ${highlight(atHandle, a)} ist ${highlight("live", a)}. Investoren können ab sofort Anteile kaufen.`) +
                        para("Behalte den Fortschritt im Dashboard im Blick — Community-Pflege jetzt zahlt sich aus."),
                    ctaText: "Zur IPO-Seite →",
                    ctaUrl: creatorPageUrl(handle),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als Creator auf Klout.`,
            });
        }
        case "CREATOR_LISTED": {
            const a = ACCENT_GREEN;
            return mk(`${atHandle} ist gelistet — AMM ist aktiv`, {
                    preheader: `Dein Presale ist vorbei, der freie Handel hat begonnen.`,
                    accent: a,
                    badge: "LISTED",
                    heading: "Du bist gelistet.",
                    body:
                        para(`Der Presale ist abgeschlossen und dein AMM ist ${highlight("aktiv", a)}. Anteile an ${highlight(atHandle, a)} werden jetzt frei gehandelt.`) +
                        para("Quartalsweise stehen Dividenden an. Sieh im Dashboard, wann deine erste Runde fällig ist."),
                    ctaText: "Zum Dashboard →",
                    ctaUrl: creatorDashboardUrl(),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als gelisteter Creator auf Klout.`,
            });
        }
        case "CREATOR_DIVIDEND_DUE": {
            const a = ACCENT_PURPLE;
            const quarter = (p.quarter as number | undefined) ?? "?";
            const year = (p.year as number | undefined) ?? "";
            return mk(`Neue Dividenden-Runde Q${quarter} ${year} — bitte setzen`, {
                    preheader: `Eine neue Dividenden-Runde wurde angelegt. Im Dashboard Umsatz & Auszahlung festlegen.`,
                    accent: a,
                    badge: `RUNDE Q${quarter} ${year}`,
                    heading: "Neue Dividenden-Runde steht an.",
                    body:
                        para(`Für ${highlight(atHandle, a)} wurde die Quartalsrunde ${highlight("Q" + quarter + " " + year, a)} automatisch angelegt.`) +
                        para("Im Dashboard kannst du jetzt deinen Quartalsumsatz hinterlegen und die Dividende vorbereiten. Du hast noch Zeit — das ist nur eine Erinnerung."),
                    ctaText: "Dividende vorbereiten →",
                    ctaUrl: creatorDashboardUrl(),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als gelisteter Creator auf Klout.`,
            });
        }
        case "CREATOR_DEFAULT_WARNING": {
            const a = ACCENT_RED;
            const graceDays = (p.graceDays as number | undefined) ?? 10;
            const quarter = (p.quarter as number | undefined) ?? "?";
            const year = (p.year as number | undefined) ?? "";
            return mk(`Erinnerung: Dividende Q${quarter} ${year} steht aus`, {
                    preheader: `Die Quartalsrunde ist beendet — Auszahlung noch offen.`,
                    accent: a,
                    badge: "ERINNERUNG",
                    heading: "Deine Dividende steht noch aus.",
                    body:
                        para(`Die Quartalsrunde ${highlight("Q" + quarter + " " + year, a)} ist beendet, deine Auszahlung an die Holder ist aber noch nicht erfolgt.`) +
                        para(`Du hast noch ${highlight(String(graceDays) + " Tage", a)} Karenzzeit. Bitte im Dashboard die Dividende vorbereiten und auszahlen, damit deine Vesting-Tranche planmäßig freigegeben wird.`),
                    ctaText: "Jetzt vorbereiten →",
                    ctaUrl: creatorDashboardUrl(),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als gelisteter Creator auf Klout.`,
            });
        }
        case "CREATOR_DEFAULTED": {
            const a = ACCENT_RED;
            const quarter = (p.quarter as number | undefined) ?? "?";
            const year = (p.year as number | undefined) ?? "";
            return mk(`Default markiert: Q${quarter} ${year}`, {
                    preheader: `Die Karenzzeit ist abgelaufen — Enforcement wurde ausgelöst.`,
                    accent: a,
                    badge: "DEFAULT",
                    heading: "Runde als Default markiert.",
                    body:
                        para(`Die Quartalsrunde ${highlight("Q" + quarter + " " + year, a)} wurde nicht innerhalb der Karenzzeit ausgezahlt.`) +
                        para("Dein angesammeltes Trading-Fee-Escrow (und ggf. die laufende IPO-Retention-Tranche) wurde als wSOL-Dividende an die Holder verteilt. Deine Vesting-Tranche wurde verbrannt. Im Dashboard siehst du die Details."),
                    ctaText: "Details ansehen →",
                    ctaUrl: creatorDashboardUrl(),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als gelisteter Creator auf Klout.`,
            });
        }
        case "CREATOR_VESTING_FAILED": {
            const a = ACCENT_RED;
            return mk(`Vesting-Release fehlgeschlagen — wir versuchen es erneut`, {
                    preheader: `Deine Token-Vesting-Tranche konnte nicht freigegeben werden.`,
                    accent: a,
                    badge: "AKTION NICHT NÖTIG",
                    heading: "Vesting-Release hängt.",
                    body:
                        para(`Die letzte Vesting-Tranche konnte nicht freigegeben werden — meist eine kurze RPC-Störung.`) +
                        para(`Wir versuchen das ${highlight("automatisch alle 30 Min", a)} erneut. Falls es länger als 24 h hängt, schreib uns.`),
                    ctaText: "Zum Dashboard →",
                    ctaUrl: creatorDashboardUrl(),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als Creator auf Klout.`,
            });
        }
        case "PRICE_ALERT": {
            const a = ACCENT_LIME;
            const direction = (p.direction as string | undefined) ?? "";
            const targetPriceSol = (p.targetPriceSol as string | undefined) ?? "?";
            const arrow = direction === "ABOVE" ? "↑" : "↓";
            return mk(`Price-Alert: ${atHandle} ${arrow} ${targetPriceSol} SOL`, {
                    preheader: `Dein Alert für ${atHandle} wurde ausgelöst.`,
                    accent: a,
                    badge: "PRICE ALERT",
                    heading: `${atHandle} ${arrow} ${targetPriceSol} SOL`,
                    body:
                        para(`Der Preis von ${highlight(atHandle, a)} hat deinen Alert bei ${highlight(targetPriceSol + " SOL", a)} ${direction === "ABOVE" ? "überschritten" : "unterschritten"}.`) +
                        para("Auf der Creator-Seite siehst du den aktuellen Preis und kannst direkt handeln."),
                    ctaText: "Zur Creator-Seite →",
                    ctaUrl: creatorPageUrl(handle),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail wegen deines Price-Alerts.`,
            });
        }
        case "DIVIDEND_CLAIMABLE": {
            const a = ACCENT_PURPLE;
            const quarter = (p.quarter as number | undefined) ?? "?";
            const year = (p.year as number | undefined) ?? "";
            return mk(`Dividende verfügbar — ${atHandle} Q${quarter} ${year}`, {
                    preheader: `Du kannst deinen Anteil an der Quartalsdividende einsammeln.`,
                    accent: a,
                    badge: `DIVIDENDE Q${quarter} ${year}`,
                    heading: "Deine Dividende wartet.",
                    body:
                        para(`${highlight(atHandle, a)} hat die Quartalsdividende ${highlight("Q" + quarter + " " + year, a)} ausgezahlt.`) +
                        para("Als Holder kannst du deinen Anteil jetzt claimen. Das Claim-Fenster ist 90 Tage offen."),
                    ctaText: "Jetzt claimen →",
                    ctaUrl: dividendPageUrl(handle),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail weil du Anteile an ${atHandle} hältst.`,
            });
        }
        case "HELD_CREATOR_IPO": {
            const a = ACCENT_LIME;
            return mk(`${atHandle} startet ein IPO`, {
                    preheader: `Ein Creator aus deinem Portfolio startet jetzt ein IPO.`,
                    accent: a,
                    badge: "PORTFOLIO",
                    heading: `${atHandle} startet ein IPO.`,
                    body:
                        para(`Ein Creator, den du auf der Watchlist hast oder hältst, ist ins ${highlight("IPO", a)} gegangen.`) +
                        para("Schau dir die Details an und entscheide, ob du dabei bist."),
                    ctaText: "Zur IPO-Seite →",
                    ctaUrl: creatorPageUrl(handle),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als Klout-Investor.`,
            });
        }
        case "HELD_CREATOR_LISTED": {
            const a = ACCENT_GREEN;
            return mk(`${atHandle} ist gelistet`, {
                    preheader: `Free Trading hat begonnen.`,
                    accent: a,
                    badge: "PORTFOLIO",
                    heading: `${atHandle} ist gelistet.`,
                    body:
                        para(`${highlight(atHandle, a)} hat den Presale beendet — das AMM ist aktiv.`) +
                        para("Anteile lassen sich jetzt frei traden."),
                    ctaText: "Zur Creator-Seite →",
                    ctaUrl: creatorPageUrl(handle),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als Klout-Investor.`,
            });
        }
        case "HELD_CREATOR_DEFAULT": {
            const a = ACCENT_RED;
            return mk(`${atHandle} hat eine Dividende verfehlt`, {
                    preheader: `Default ausgelöst — Sweep an Holder erfolgt, Vesting-Tranche verbrannt.`,
                    accent: a,
                    badge: "DEFAULT IM PORTFOLIO",
                    heading: `${atHandle} hat eine Dividende verfehlt.`,
                    body:
                        para(`${highlight(atHandle, a)} hat die letzte Quartalsrunde nicht innerhalb der Karenzzeit gezahlt.`) +
                        para("Enforcement ist gelaufen: dein Anteil am Fee-Escrow + IPO-Retention wurde als wSOL-Dividende ausgezahlt (siehe Claim-Seite). Die Creator-Vesting-Tranche wurde verbrannt."),
                    ctaText: "Dividende claimen →",
                    ctaUrl: dividendPageUrl(handle),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail weil du Anteile an ${atHandle} hältst.`,
            });
        }
        case "PORTFOLIO_MOVE": {
            const a = ACCENT_PURPLE;
            const changePct = (p.changePct as number | string | undefined) ?? "?";
            return mk(`Größere Bewegung in deinem Portfolio`, {
                    preheader: `${atHandle}: ${changePct}% in 24h`,
                    accent: a,
                    badge: "PORTFOLIO",
                    heading: "Auffällige Kursbewegung.",
                    body:
                        para(`${highlight(atHandle, a)} hat sich in den letzten 24 h um ${highlight(String(changePct) + "%", a)} bewegt.`) +
                        para("Vielleicht ein guter Moment für einen Check im Portfolio."),
                    ctaText: "Portfolio öffnen →",
                    ctaUrl: portfolioUrl(),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als Klout-Investor.`,
            });
        }
        case "CREATOR_IPO_FAILED": {
            const a = ACCENT_RED;
            return mk(`Dein IPO hat das Minimum nicht erreicht — ${atHandle}`, {
                    preheader: `Der Presale lag unter 70 % — das IPO wurde abgebrochen.`,
                    accent: a,
                    badge: "IPO FEHLGESCHLAGEN",
                    heading: "Dein IPO hat das Minimum verfehlt.",
                    body:
                        para(`Der Presale für ${highlight(atHandle, a)} hat die ${highlight("70 %-Mindestgrenze", a)} bis zum Ablauf nicht erreicht.`) +
                        para("Das IPO wurde abgebrochen — keine Auszahlung, kein Listing. Investoren können ihren Einsatz zurückfordern."),
                    ctaText: "Zum Dashboard →",
                    ctaUrl: creatorDashboardUrl(),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail als Creator auf Klout.`,
            });
        }
        case "HELD_CREATOR_IPO_FAILED": {
            const a = ACCENT_RED;
            return mk(`${atHandle}: IPO gescheitert — hol dir dein SOL zurück`, {
                    preheader: `Der Presale hat das 70 %-Minimum verfehlt — du kannst deinen Einsatz zurückfordern.`,
                    accent: a,
                    badge: "IPO GESCHEITERT",
                    heading: "Du kannst dein Investment zurückholen.",
                    body:
                        para(`Das IPO von ${highlight(atHandle, a)} hat die ${highlight("70 %-Mindestgrenze", a)} nicht erreicht und wurde abgebrochen.`) +
                        para(`Dein investiertes SOL ist nicht verloren — du kannst es jederzeit zurückfordern. Öffne die IPO-Seite und klicke auf „Claim refund“.`),
                    ctaText: "Refund anfordern →",
                    ctaUrl: ipoPageUrl(handle),
                    unsubscribeUrl,
                    footerNote: `Du erhältst diese E-Mail, weil du in diesem Presale Anteile gekauft hast.`,
            });
        }
    }
}

/**
 * The SAME per-event copy the email uses, reduced to plain text — so the Telegram
 * and in-app channels render the identical subject/body/CTA the email does, with
 * NO second source of truth. Marketplace events pass their payload copy through
 * renderEvent unchanged; lifecycle events get the composed German copy.
 */
export function renderEventText(
    event: NotificationEvent,
    payload: Record<string, unknown>
): { subject: string; badge: string; heading: string; body: string; ctaText: string; ctaUrl: string } {
    const r = renderEvent(event, payload, "");
    return {
        subject: r.subject,
        badge: htmlToPlain(r.badge),
        heading: htmlToPlain(r.heading),
        body: htmlToPlain(r.body),
        ctaText: r.ctaText,
        ctaUrl: r.ctaUrl,
    };
}

/**
 * Send one transactional event email via Resend, with RFC 8058 List-Unsubscribe
 * headers attached (one-click POST + GET fallback both hit the same backend
 * route — see routes/notifications.ts).
 *
 * Errors are thrown so the caller (notificationService.notify) can mark the
 * NotificationLog row as failed / not insert it.
 */
export async function sendEventMail(
    to: string,
    event: NotificationEvent,
    payload: Record<string, unknown>,
    unsubscribeUrl: string
): Promise<void> {
    const { subject, html } = renderEvent(event, payload, unsubscribeUrl);
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email: to }],
        subject,
        html,
        headers: {
            "List-Unsubscribe": `<${unsubscribeUrl}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
    });
}

/**
 * One-off transactional mail to confirm a newly-entered email address.
 * Separate from sendEventMail (different lifecycle, no unsubscribe link —
 * the user explicitly asked for this).
 */
export async function sendVerifyMail(to: string, verifyUrl: string, walletAddress?: string): Promise<void> {
    const a = ACCENT_LIME;
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email: to }],
        subject: "Bestätige deine E-Mail-Adresse",
        html: emailShell({
            preheader: "Ein Klick — und du bekommst alle wichtigen Klout-Updates.",
            accent: a,
            badge: "BESTÄTIGUNG",
            heading: "Bist du das?",
            body:
                para(`Du hast diese E-Mail-Adresse als Benachrichtigungs-Kontakt für ${highlight("Klout", a)} hinterlegt.`) +
                // Name the wallet this verification binds to, so a recipient can spot a binding they never
                // initiated (anti-squat: someone else can't quietly capture your invites via your inbox).
                (walletAddress ? para(`Sie wird mit der Wallet ${highlight(`${walletAddress.slice(0, 4)}…${walletAddress.slice(-4)}`, a)} verknüpft. Kennst du diese Wallet nicht? Dann ignoriere diese E-Mail — es wird nichts verknüpft.`) : "") +
                para("Klicke unten, um sie zu bestätigen. Der Link ist nur einmal gültig.") +
                `<p style="margin:18px 0 0;font-family:${FONT};font-size:12px;line-height:1.55;color:${INK_2};">Ohne Bestätigung bekommst du keine Klout-Updates — keine Verifizierung, kein IPO-Launch, keine Dividenden-Erinnerungen.</p>`,
            ctaText: "E-Mail bestätigen →",
            ctaUrl: verifyUrl,
            unsubscribeUrl: verifyUrl, // not user-facing — verify mail has no unsubscribe (single-use)
            footerNote: `Falls du das nicht warst, ignoriere diese E-Mail einfach.`,
        }),
    });
}
