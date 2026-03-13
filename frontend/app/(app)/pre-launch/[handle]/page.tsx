"use client";

import { useEffect, useState, useCallback } from "react";
import * as api from "@/lib/api";

// ─── Countdown hook ────────────────────────────────────────────────────────
function useCountdown(targetDate: Date | null) {
    const [timeLeft, setTimeLeft] = useState({ d: 0, h: 0, m: 0, s: 0, done: false });

    useEffect(() => {
        if (!targetDate) return;
        const tick = () => {
            const diff = targetDate.getTime() - Date.now();
            if (diff <= 0) {
                setTimeLeft({ d: 0, h: 0, m: 0, s: 0, done: true });
                return;
            }
            const totalSec = Math.floor(diff / 1000);
            setTimeLeft({
                d: Math.floor(totalSec / 86400),
                h: Math.floor((totalSec % 86400) / 3600),
                m: Math.floor((totalSec % 3600) / 60),
                s: totalSec % 60,
                done: false,
            });
        };
        tick();
        const id = setInterval(tick, 1000);
        return () => clearInterval(id);
    }, [targetDate]);

    return timeLeft;
}

function pad(n: number) {
    return String(n).padStart(2, "0");
}

// ─── Page ──────────────────────────────────────────────────────────────────
interface PageProps {
    params: { handle: string };
}

export default function PreLaunchPage({ params }: PageProps) {
    const { handle } = params;

    const [data, setData] = useState<api.PreLaunchData | null>(null);
    const [notFound, setNotFound] = useState(false);
    const [email, setEmail] = useState("");
    const [consent, setConsent] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [subscriberCount, setSubscriberCount] = useState(0);

    // Load page data
    useEffect(() => {
        api.getPreLaunch(handle).then((d) => {
            if (!d) { setNotFound(true); return; }
            setData(d);
            setSubscriberCount(d.subscriberCount);
        });
    }, [handle]);

    const countdown = useCountdown(data ? new Date(data.preLaunchAt) : null);

    // X / Twitter share
    const handleShare = useCallback(() => {
        if (!data) return;
        const launchDate = new Date(data.preLaunchAt).toLocaleDateString("de-DE", {
            day: "2-digit", month: "2-digit", year: "numeric",
        });
        const text = `🚀 @${data.handle} geht am ${launchDate} an die Börse!\nSei beim IPO dabei und sichere dir Anteile am Creator – jetzt vormerken 👇\n#CreatorEconomy #IPO`;
        const url = `${window.location.origin}/pre-launch/${handle}`;
        const shareUrl = new URL("https://x.com/intent/post");
        shareUrl.searchParams.set("text", text);
        shareUrl.searchParams.set("url", url);
        shareUrl.searchParams.set("hashtags", "CreatorEconomy,IPO");
        window.open(shareUrl.toString(), "_blank", "width=550,height=450");
    }, [data, handle]);

    const handleSubscribe = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!consent) { setSubmitError("Bitte bestätige die Einwilligung."); return; }
        if (!email) { setSubmitError("Bitte gib eine E-Mail-Adresse ein."); return; }
        setSubmitting(true);
        setSubmitError(null);
        try {
            const res = await api.subscribePreLaunch(handle, email);
            if (res.success) {
                setSubmitted(true);
                if (!res.alreadySubscribed) setSubscriberCount((c) => c + 1);
            }
        } catch (err) {
            setSubmitError(err instanceof Error ? err.message : "Fehler beim Anmelden.");
        } finally {
            setSubmitting(false);
        }
    };

    if (notFound) {
        return (
            <div className="min-h-screen flex items-center justify-center prelaunch-bg">
                <div className="prelaunch-card text-center py-20 px-8 max-w-md mx-auto">
                    <p className="text-white/50 text-lg">Diese Pre-Launch-Seite ist nicht aktiv.</p>
                </div>
            </div>
        );
    }

    if (!data) {
        return (
            <div className="min-h-screen flex items-center justify-center prelaunch-bg">
                <div className="prelaunch-card flex items-center justify-center py-20 px-8 max-w-md mx-auto">
                    <div className="prelaunch-spinner" />
                </div>
            </div>
        );
    }

    const launchDateStr = new Date(data.preLaunchAt).toLocaleString("de-DE", {
        weekday: "long", day: "2-digit", month: "long", year: "numeric",
        hour: "2-digit", minute: "2-digit",
    });

    return (
        <>
            <style>{`
        .prelaunch-bg {
          background: radial-gradient(ellipse 80% 60% at 50% -10%, rgba(99,102,241,0.35) 0%, transparent 70%), #070711;
          min-height: 100vh;
        }
        .prelaunch-card {
          background: rgba(255,255,255,0.04);
          border: 1px solid rgba(255,255,255,0.09);
          border-radius: 20px;
          backdrop-filter: blur(20px);
          padding: 48px 40px;
        }
        .prelaunch-avatar {
          width: 88px; height: 88px; border-radius: 50%;
          background: linear-gradient(135deg, #6366f1, #a78bfa);
          display: flex; align-items: center; justify-center;
          font-size: 36px; font-weight: 700; color: white;
          margin: 0 auto 20px;
          box-shadow: 0 0 40px rgba(99,102,241,0.4);
        }
        .prelaunch-gradient-text {
          background: linear-gradient(90deg, #818cf8, #a78bfa, #c084fc);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          background-clip: text;
        }
        .countdown-box {
          background: rgba(99,102,241,0.1);
          border: 1px solid rgba(99,102,241,0.25);
          border-radius: 14px;
          padding: 20px 24px;
          text-align: center;
          min-width: 72px;
          flex: 1;
        }
        .countdown-number {
          font-size: 42px; font-weight: 800; line-height: 1;
          background: linear-gradient(180deg, #fff 0%, rgba(255,255,255,0.7) 100%);
          -webkit-background-clip: text; -webkit-text-fill-color: transparent;
          font-variant-numeric: tabular-nums;
        }
        .countdown-label {
          font-size: 10px; text-transform: uppercase; letter-spacing: 0.12em;
          color: rgba(255,255,255,0.4); margin-top: 6px;
        }
        .prelaunch-input {
          width: 100%; background: rgba(255,255,255,0.06);
          border: 1px solid rgba(255,255,255,0.12); border-radius: 10px;
          padding: 13px 16px; color: white; font-size: 15px;
          outline: none; transition: border-color 0.2s;
        }
        .prelaunch-input:focus { border-color: rgba(99,102,241,0.6); }
        .prelaunch-input::placeholder { color: rgba(255,255,255,0.3); }
        .prelaunch-btn {
          width: 100%; padding: 14px;
          background: linear-gradient(90deg, #6366f1, #8b5cf6);
          border: none; border-radius: 10px; color: white;
          font-size: 15px; font-weight: 600; cursor: pointer;
          transition: opacity 0.2s, transform 0.15s;
        }
        .prelaunch-btn:hover:not(:disabled) { opacity: 0.9; transform: translateY(-1px); }
        .prelaunch-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .share-btn {
          display: flex; align-items: center; gap: 8px;
          padding: 11px 20px;
          background: #000; border: 1px solid rgba(255,255,255,0.15);
          border-radius: 10px; color: white; font-size: 14px;
          font-weight: 600; cursor: pointer;
          transition: background 0.2s, transform 0.15s;
        }
        .share-btn:hover { background: #1a1a1a; transform: translateY(-1px); }
        .consent-label {
          display: flex; gap: 10px; align-items: flex-start;
          color: rgba(255,255,255,0.5); font-size: 12px; line-height: 1.5;
          cursor: pointer; text-align: left;
        }
        .consent-check {
          width: 18px; height: 18px; flex-shrink: 0;
          border-radius: 5px; border: 1.5px solid rgba(99,102,241,0.5);
          background: rgba(99,102,241,0.1);
          accent-color: #6366f1; cursor: pointer; margin-top: 1px;
        }
        .subscriber-pill {
          display: inline-flex; align-items: center; gap: 6px;
          background: rgba(99,102,241,0.12); border: 1px solid rgba(99,102,241,0.25);
          border-radius: 100px; padding: 6px 14px;
          font-size: 13px; color: rgba(255,255,255,0.7);
        }
        .subscriber-dot { width: 7px; height: 7px; border-radius: 50%; background: #818cf8; }
        .live-badge {
          display: inline-flex; align-items: center; gap: 6px;
          background: rgba(74,222,128,0.12); border: 1px solid rgba(74,222,128,0.3);
          border-radius: 100px; padding: 6px 14px;
          font-size: 13px; color: #4ade80; font-weight: 600;
        }
        .pulse-dot { width: 8px; height: 8px; border-radius: 50%; background: #4ade80;
          animation: pulseDot 1.5s ease-in-out infinite; }
        @keyframes pulseDot {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.4); opacity: 0.6; }
        }
        .prelaunch-spinner {
          width: 36px; height: 36px; border-radius: 50%;
          border: 3px solid rgba(255,255,255,0.1);
          border-top-color: #6366f1;
          animation: spin 0.8s linear infinite;
        }
        @keyframes spin { to { transform: rotate(360deg); } }
        .success-icon { font-size: 42px; margin-bottom: 12px; animation: popIn 0.4s ease; }
        @keyframes popIn {
          0% { transform: scale(0.5); opacity: 0; }
          70% { transform: scale(1.15); }
          100% { transform: scale(1); opacity: 1; }
        }
      `}</style>

            <div className="prelaunch-bg py-16 px-4">
                <div className="max-w-lg mx-auto prelaunch-card">

                    {/* Avatar */}
                    <div className="prelaunch-avatar">
                        {data.avatarUrl ? (
                            <img src={data.avatarUrl} alt={data.displayName} style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
                        ) : (
                            data.displayName.charAt(0).toUpperCase()
                        )}
                    </div>

                    {/* Header */}
                    <div className="text-center mb-6">
                        <p className="text-white/40 text-sm mb-1">@{handle}</p>
                        <h1 className="text-3xl font-bold prelaunch-gradient-text mb-2">{data.displayName}</h1>
                        {data.tagline && (
                            <p className="text-white/60 text-base leading-relaxed">{data.tagline}</p>
                        )}
                    </div>

                    {/* Status badges */}
                    <div className="flex items-center justify-center gap-3 mb-8 flex-wrap">
                        {countdown.done ? (
                            <div className="live-badge">
                                <div className="pulse-dot" />
                                IPO ist jetzt LIVE!
                            </div>
                        ) : (
                            <>
                                <div className="subscriber-pill">
                                    <div className="subscriber-dot" />
                                    {subscriberCount} {subscriberCount === 1 ? "Abonnent" : "Abonnenten"}
                                </div>
                                <div className="subscriber-pill" style={{ background: "rgba(251,191,36,0.1)", borderColor: "rgba(251,191,36,0.25)", color: "rgba(255,255,255,0.7)" }}>
                                    🗓 {launchDateStr}
                                </div>
                            </>
                        )}
                    </div>

                    {/* Countdown */}
                    {!countdown.done && (
                        <div className="flex gap-3 mb-8">
                            {[{ v: countdown.d, l: "Tage" }, { v: countdown.h, l: "Stunden" }, { v: countdown.m, l: "Minuten" }, { v: countdown.s, l: "Sekunden" }].map(({ v, l }) => (
                                <div key={l} className="countdown-box">
                                    <div className="countdown-number">{pad(v)}</div>
                                    <div className="countdown-label">{l}</div>
                                </div>
                            ))}
                        </div>
                    )}

                    <hr style={{ border: "none", borderTop: "1px solid rgba(255,255,255,0.07)", marginBottom: "28px" }} />

                    {/* Subscribe form */}
                    {!countdown.done && (
                        <div className="mb-6">
                            <h2 className="text-white font-semibold text-lg mb-1">Benachrichtigt werden</h2>
                            <p className="text-white/40 text-sm mb-4">Erhalte E-Mails 24h vorher, 1h vorher und wenn es live geht.</p>

                            {submitted ? (
                                <div className="text-center py-4">
                                    <div className="success-icon">🎉</div>
                                    <p className="text-green-400 font-semibold text-base">Erfolgreich angemeldet!</p>
                                    <p className="text-white/40 text-sm mt-1">Du wirst rechtzeitig benachrichtigt.</p>
                                </div>
                            ) : (
                                <form onSubmit={handleSubscribe} className="space-y-3">
                                    <input
                                        type="email"
                                        id="prelaunch-email"
                                        className="prelaunch-input"
                                        placeholder="deine@email.de"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        required
                                    />
                                    <label className="consent-label" htmlFor="prelaunch-consent">
                                        <input
                                            id="prelaunch-consent"
                                            type="checkbox"
                                            className="consent-check"
                                            checked={consent}
                                            onChange={(e) => setConsent(e.target.checked)}
                                        />
                                        <span>
                                            Mit meiner Eintragung bestätige ich, dass ich einverstanden bin, Mails zum Update über diesen Creator zu erhalten.
                                        </span>
                                    </label>
                                    {submitError && (
                                        <p className="text-red-400 text-sm">{submitError}</p>
                                    )}
                                    <button
                                        type="submit"
                                        id="prelaunch-subscribe-btn"
                                        className="prelaunch-btn"
                                        disabled={submitting || !consent}
                                    >
                                        {submitting ? "Anmelden…" : "Jetzt vormerken lassen"}
                                    </button>
                                </form>
                            )}
                        </div>
                    )}

                    {/* Share on X */}
                    <div className="text-center">
                        <p className="text-white/30 text-xs mb-3 uppercase tracking-wider">Teilen & Hype machen</p>
                        <button id="prelaunch-share-btn" className="share-btn mx-auto" onClick={handleShare}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="white">
                                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.736l7.73-8.835L1.254 2.25H8.08l4.259 5.631zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                            </svg>
                            Auf X teilen
                        </button>
                    </div>

                    {/* Footer */}
                    <p className="text-center text-white/20 text-xs mt-8">
                        Powered by <span style={{ color: "rgba(129,140,248,0.6)" }}>Creator Economy</span>
                    </p>
                </div>
            </div>
        </>
    );
}
