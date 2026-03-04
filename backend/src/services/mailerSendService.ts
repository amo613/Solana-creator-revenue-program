const MAILERSEND_API_KEY = process.env.MAILERSEND_API_KEY || "";
const MAILERSEND_DOMAIN = process.env.MAILERSEND_DOMAIN || "";
const FROM_EMAIL = `no-reply@${MAILERSEND_DOMAIN}`;
const FROM_NAME = "Creator Economy";

const FRONTEND_URL = (process.env.FRONTEND_URL || "http://localhost:3000").replace(/\/$/, "");

async function sendMail(payload: object): Promise<void> {
    if (!MAILERSEND_API_KEY) return; // silently skip in dev without key
    const res = await fetch("https://api.mailersend.com/v1/email", {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${MAILERSEND_API_KEY}`,
        },
        body: JSON.stringify(payload),
    });
    if (!res.ok && res.status !== 202) {
        const text = await res.text().catch(() => "");
        throw new Error(`MailerSend error ${res.status}: ${text}`);
    }
}

function ipoUrl(handle: string) {
    return `${FRONTEND_URL}/pre-launch/${encodeURIComponent(handle)}`;
}

function liveUrl(handle: string) {
    return `${FRONTEND_URL}/creators/${encodeURIComponent(handle)}`;
}

export async function send24hNotification(
    email: string,
    handle: string,
    displayName: string,
    launchAt: Date,
    unsubscribeToken: string
): Promise<void> {
    const launchStr = launchAt.toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email }],
        subject: `🚀 ${displayName} IPO startet in 24 Stunden!`,
        html: `
      <div style="font-family:sans-serif;max-width:520px;margin:auto;background:#0c0c1c;color:#fff;border-radius:12px;padding:32px;border:1px solid rgba(255,255,255,0.1)">
        <h2 style="margin:0 0 8px;background:linear-gradient(90deg,#818cf8,#a78bfa);-webkit-background-clip:text;-webkit-text-fill-color:transparent">Noch 24 Stunden!</h2>
        <p style="color:rgba(255,255,255,0.7)">Das IPO von <strong style="color:#fff">@${handle}</strong> (<em>${displayName}</em>) startet am <strong>${launchStr}</strong>.</p>
        <p style="color:rgba(255,255,255,0.7)">Sei dabei und kaufe Anteile direkt beim Launch.</p>
        <a href="${ipoUrl(handle)}" style="display:inline-block;margin-top:16px;padding:12px 28px;background:linear-gradient(90deg,#6366f1,#8b5cf6);color:#fff;border-radius:8px;text-decoration:none;font-weight:600">Zur IPO-Seite →</a>
        <hr style="margin:24px 0;border:none;border-top:1px solid rgba(255,255,255,0.1)">
        <p style="font-size:11px;color:rgba(255,255,255,0.3)">Du erhältst diese Mail weil du dich für Updates zu @${handle} angemeldet hast. <a href="${FRONTEND_URL}/api/pre-launch/${handle}/unsubscribe/${unsubscribeToken}" style="color:rgba(255,255,255,0.4)">Abmelden</a></p>
      </div>`,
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
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email }],
        subject: `⚡ ${displayName} IPO startet in 1 Stunde! (${launchStr})`,
        html: `
      <div style="font-family:sans-serif;max-width:520px;margin:auto;background:#0c0c1c;color:#fff;border-radius:12px;padding:32px;border:1px solid rgba(255,255,255,0.1)">
        <h2 style="margin:0 0 8px;background:linear-gradient(90deg,#f59e0b,#ef4444);-webkit-background-clip:text;-webkit-text-fill-color:transparent">Noch 1 Stunde!</h2>
        <p style="color:rgba(255,255,255,0.7)">Das IPO von <strong style="color:#fff">@${handle}</strong> startet um <strong>${launchStr}</strong>.</p>
        <p style="color:rgba(255,255,255,0.7)">Halte dich bereit — Anteile können nach dem Launch sofort gekauft werden.</p>
        <a href="${ipoUrl(handle)}" style="display:inline-block;margin-top:16px;padding:12px 28px;background:linear-gradient(90deg,#f59e0b,#ef4444);color:#fff;border-radius:8px;text-decoration:none;font-weight:600">Jetzt bereit machen →</a>
        <hr style="margin:24px 0;border:none;border-top:1px solid rgba(255,255,255,0.1)">
        <p style="font-size:11px;color:rgba(255,255,255,0.3)"><a href="${FRONTEND_URL}/api/pre-launch/${handle}/unsubscribe/${unsubscribeToken}" style="color:rgba(255,255,255,0.4)">Abmelden</a></p>
      </div>`,
    });
}

export async function sendLiveNotification(
    email: string,
    handle: string,
    displayName: string,
    unsubscribeToken: string
): Promise<void> {
    await sendMail({
        from: { email: FROM_EMAIL, name: FROM_NAME },
        to: [{ email }],
        subject: `🟢 ${displayName} IPO ist jetzt LIVE!`,
        html: `
      <div style="font-family:sans-serif;max-width:520px;margin:auto;background:#0c0c1c;color:#fff;border-radius:12px;padding:32px;border:1px solid rgba(255,255,255,0.1)">
        <h2 style="margin:0 0 8px;background:linear-gradient(90deg,#4ade80,#22d3ee);-webkit-background-clip:text;-webkit-text-fill-color:transparent">🚀 Jetzt LIVE!</h2>
        <p style="color:rgba(255,255,255,0.7)">Das IPO von <strong style="color:#fff">@${handle}</strong> (<em>${displayName}</em>) ist soeben gestartet!</p>
        <p style="color:rgba(255,255,255,0.7)">Kaufe jetzt Anteile und werde Teil der Creator-Community.</p>
        <a href="${liveUrl(handle)}" style="display:inline-block;margin-top:16px;padding:12px 28px;background:linear-gradient(90deg,#4ade80,#22d3ee);color:#0c0c1c;border-radius:8px;text-decoration:none;font-weight:700">Jetzt kaufen →</a>
        <hr style="margin:24px 0;border:none;border-top:1px solid rgba(255,255,255,0.1)">
        <p style="font-size:11px;color:rgba(255,255,255,0.3)"><a href="${FRONTEND_URL}/api/pre-launch/${handle}/unsubscribe/${unsubscribeToken}" style="color:rgba(255,255,255,0.4)">Abmelden</a></p>
      </div>`,
    });
}
