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
