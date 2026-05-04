"use client";

import { useEffect, useState, useCallback } from "react";
import Image from "next/image";
import Link from "next/link";
import * as api from "@/lib/api";

function useCountdown(targetDate: Date | null) {
    const [timeLeft, setTimeLeft] = useState({ d: 0, h: 0, m: 0, s: 0, done: false });
    useEffect(() => {
        if (!targetDate) return;
        const tick = () => {
            const diff = targetDate.getTime() - Date.now();
            if (diff <= 0) { setTimeLeft({ d: 0, h: 0, m: 0, s: 0, done: true }); return; }
            const totalSec = Math.floor(diff / 1000);
            setTimeLeft({ d: Math.floor(totalSec / 86400), h: Math.floor((totalSec % 86400) / 3600), m: Math.floor((totalSec % 3600) / 60), s: totalSec % 60, done: false });
        };
        tick();
        const id = setInterval(tick, 1000);
        return () => clearInterval(id);
    }, [targetDate]);
    return timeLeft;
}

function pad(n: number) { return String(n).padStart(2, "0"); }

interface PageProps { params: { handle: string }; }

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

    useEffect(() => {
        api.getPreLaunch(handle).then((d) => {
            if (!d) { setNotFound(true); return; }
            setData(d);
            setSubscriberCount(d.subscriberCount);
        });
    }, [handle]);

    const countdown = useCountdown(data ? new Date(data.preLaunchAt) : null);

    const handleShare = useCallback(() => {
        if (!data) return;
        const launchDate = new Date(data.preLaunchAt).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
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
        setSubmitting(true); setSubmitError(null);
        try {
            const res = await api.subscribePreLaunch(handle, email);
            if (res.success) { setSubmitted(true); if (!res.alreadySubscribed) setSubscriberCount((c) => c + 1); }
        } catch (err) {
            setSubmitError(err instanceof Error ? err.message : "Fehler beim Anmelden.");
        } finally { setSubmitting(false); }
    };

    if (notFound) {
        return (
            <div style={{ background: "var(--bg-0)", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <div className="panel rounded-2xl" style={{ padding: "48px 32px", textAlign: "center", maxWidth: 400 }}>
                    <span className="material-symbols-outlined" style={{ fontSize: 32, color: "var(--ink-3)", display: "block", marginBottom: 12 }}>search_off</span>
                    <p style={{ color: "var(--ink-2)", fontSize: 15 }}>Diese Pre-Launch-Seite ist nicht aktiv.</p>
                    <Link href="/creators" style={{ color: "var(--lime)", fontSize: 13, marginTop: 16, display: "inline-block" }}>← Alle Creator ansehen</Link>
                </div>
            </div>
        );
    }

    if (!data) {
        return (
            <div style={{ background: "var(--bg-0)", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <svg className="animate-spin" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--lime)" strokeWidth="2.5">
                    <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                </svg>
            </div>
        );
    }

    const launchDateStr = new Date(data.preLaunchAt).toLocaleString("de-DE", {
        weekday: "long", day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
    });

    return (
        <div className="grid-bg" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "40px 16px" }}>

            {/* Minimal top bar */}
            <div style={{ position: "fixed", top: 0, left: 0, right: 0, height: 52, display: "flex", alignItems: "center", padding: "0 24px", background: "rgba(5,5,7,0.85)", backdropFilter: "blur(20px)", borderBottom: "1px solid var(--line-1)", zIndex: 50, justifyContent: "space-between" }}>
                <Link href="/" style={{ display: "flex", alignItems: "center", gap: 8, textDecoration: "none" }}>
                    <Image src="/Klout-logo.svg" alt="Klout" width={90} height={28} className="object-contain" unoptimized priority />
                </Link>
                <Link href="/creators" style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.1em", textDecoration: "none" }}>
                    Browse Creators →
                </Link>
            </div>

            {/* Card */}
            <div style={{ width: "100%", maxWidth: 520, marginTop: 52 }}>
                <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>

                    {/* Top lime accent */}
                    <div style={{ height: 2, background: "linear-gradient(90deg, var(--lime), rgba(210,255,58,0.3), transparent)" }} />

                    <div style={{ padding: "40px 36px" }}>

                        {/* Breadcrumb */}
                        <div style={{ fontSize: 10, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.14em", marginBottom: 28, textAlign: "center" }}>
                            / IPO Pre-Launch
                        </div>

                        {/* Avatar */}
                        <div style={{ width: 88, height: 88, borderRadius: "50%", margin: "0 auto 20px", overflow: "hidden", border: "2px solid rgba(210,255,58,0.2)", boxShadow: "0 0 32px rgba(210,255,58,0.1)", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(210,255,58,0.06)", fontSize: 36, fontWeight: 700, color: "var(--lime)" }}>
                            {data.avatarUrl ? (
                                <Image src={data.avatarUrl} alt={data.displayName} width={88} height={88} style={{ width: "100%", height: "100%", objectFit: "cover" }} unoptimized />
                            ) : (
                                data.displayName.charAt(0).toUpperCase()
                            )}
                        </div>

                        {/* Name */}
                        <div style={{ textAlign: "center", marginBottom: 24 }}>
                            <p style={{ fontSize: 12, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 6 }}>@{handle}</p>
                            <h1 style={{ fontSize: 32, fontWeight: 800, letterSpacing: "-0.025em", color: "var(--ink-0)", margin: "0 0 8px", lineHeight: 1.1 }}>
                                {data.displayName}
                            </h1>
                            {data.tagline && (
                                <p style={{ fontSize: 14, color: "var(--ink-2)", lineHeight: 1.6, margin: 0 }}>{data.tagline}</p>
                            )}
                        </div>

                        {/* Status */}
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginBottom: 28, flexWrap: "wrap" }}>
                            {countdown.done ? (
                                <div style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "rgba(61,220,151,0.1)", border: "1px solid rgba(61,220,151,0.3)", borderRadius: 999, padding: "7px 16px", fontSize: 13, fontWeight: 700, color: "var(--up)" }}>
                                    <span style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--up)", animation: "dot-pulse 1.5s ease-in-out infinite" }} />
                                    IPO ist jetzt LIVE!
                                </div>
                            ) : (
                                <>
                                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "rgba(210,255,58,0.08)", border: "1px solid rgba(210,255,58,0.2)", borderRadius: 999, padding: "6px 14px", fontSize: 12, color: "var(--lime)", fontFamily: "var(--font-mono)" }}>
                                        <span style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)" }} />
                                        {subscriberCount} vorgemerkt
                                    </div>
                                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 999, padding: "6px 14px", fontSize: 12, color: "var(--ink-2)", fontFamily: "var(--font-mono)" }}>
                                        {launchDateStr}
                                    </div>
                                </>
                            )}
                        </div>

                        {/* Countdown */}
                        {!countdown.done && (
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 10, marginBottom: 28 }}>
                                {[{ v: countdown.d, l: "Tage" }, { v: countdown.h, l: "Std" }, { v: countdown.m, l: "Min" }, { v: countdown.s, l: "Sek" }].map(({ v, l }) => (
                                    <div key={l} style={{ background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 12, padding: "16px 8px", textAlign: "center" }}>
                                        <div style={{ fontSize: 36, fontWeight: 800, fontFamily: "var(--font-mono)", color: "var(--lime)", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{pad(v)}</div>
                                        <div style={{ fontSize: 9, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.12em", color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 6 }}>{l}</div>
                                    </div>
                                ))}
                            </div>
                        )}

                        <div style={{ height: 1, background: "var(--line-1)", marginBottom: 24 }} />

                        {/* Subscribe form */}
                        {!countdown.done && (
                            <div style={{ marginBottom: 24 }}>
                                <h2 style={{ fontSize: 16, fontWeight: 700, color: "var(--ink-0)", margin: "0 0 4px" }}>Benachrichtigt werden</h2>
                                <p style={{ fontSize: 13, color: "var(--ink-3)", margin: "0 0 16px" }}>Erhalte E-Mails 24h vorher, 1h vorher und wenn es live geht.</p>

                                {submitted ? (
                                    <div style={{ background: "rgba(61,220,151,0.06)", border: "1px solid rgba(61,220,151,0.2)", borderRadius: 12, padding: "20px", textAlign: "center" }}>
                                        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" style={{ margin: "0 auto 10px", display: "block" }}>
                                            <path d="M5 13l4 4L19 7" stroke="var(--up)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                        <p style={{ fontSize: 14, fontWeight: 700, color: "var(--up)", margin: "0 0 4px" }}>Erfolgreich angemeldet!</p>
                                        <p style={{ fontSize: 12, color: "var(--ink-3)", margin: 0 }}>Du wirst rechtzeitig benachrichtigt.</p>
                                    </div>
                                ) : (
                                    <form onSubmit={handleSubscribe} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                                        <input
                                            type="email"
                                            id="prelaunch-email"
                                            placeholder="deine@email.de"
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            required
                                            style={{ width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 10, padding: "13px 16px", fontSize: 14, color: "var(--ink-0)", outline: "none", fontFamily: "var(--font-sans)", boxSizing: "border-box" }}
                                            onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }}
                                            onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }}
                                        />
                                        <label
                                            style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}
                                            onClick={() => setConsent(v => !v)}
                                        >
                                            <div style={{ marginTop: 2, width: 18, height: 18, borderRadius: 5, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: consent ? "rgba(210,255,58,0.15)" : "var(--bg-2)", border: consent ? "1.5px solid var(--lime)" : "1.5px solid var(--line-2)", transition: "all 0.15s" }}>
                                                {consent && <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="#07080a" strokeWidth="2.5"><polyline points="1.5,6 4.5,9 10.5,3"/></svg>}
                                            </div>
                                            <span style={{ fontSize: 12, color: "var(--ink-2)", lineHeight: 1.6, userSelect: "none" }}>
                                                Mit meiner Eintragung bestätige ich, dass ich einverstanden bin, Mails zum Update über diesen Creator zu erhalten.
                                            </span>
                                        </label>
                                        {submitError && (
                                            <p style={{ fontSize: 12, color: "var(--down)", margin: 0 }}>{submitError}</p>
                                        )}
                                        <button
                                            type="submit"
                                            id="prelaunch-subscribe-btn"
                                            disabled={submitting || !consent}
                                            style={{ width: "100%", padding: "14px", borderRadius: 10, fontWeight: 800, fontSize: 14, border: "none", cursor: submitting || !consent ? "not-allowed" : "pointer", background: consent ? "var(--lime)" : "var(--bg-3)", color: consent ? "#07080a" : "var(--ink-3)", opacity: submitting ? 0.6 : 1, transition: "all 0.15s" }}
                                        >
                                            {submitting ? "Anmelden…" : "Jetzt vormerken lassen →"}
                                        </button>
                                    </form>
                                )}
                            </div>
                        )}

                        {/* Share on X */}
                        <div style={{ textAlign: "center" }}>
                            <p style={{ fontSize: 9, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.14em", marginBottom: 12 }}>Teilen & Hype machen</p>
                            <button
                                id="prelaunch-share-btn"
                                onClick={handleShare}
                                style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "11px 22px", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 10, color: "var(--ink-1)", fontSize: 14, fontWeight: 600, cursor: "pointer", transition: "all 0.15s" }}
                                onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--line-1)"; (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-3)"; }}
                                onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--line-2)"; (e.currentTarget as HTMLButtonElement).style.background = "var(--bg-2)"; }}
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.736l7.73-8.835L1.254 2.25H8.08l4.259 5.631zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                                </svg>
                                Auf X teilen
                            </button>
                        </div>
                    </div>
                </div>

                {/* Footer */}
                <p style={{ textAlign: "center", fontSize: 11, color: "var(--ink-3)", marginTop: 20, fontFamily: "var(--font-mono)" }}>
                    Powered by{" "}
                    <Link href="/" style={{ color: "var(--lime)", textDecoration: "none" }}>Klout</Link>
                </p>
            </div>
        </div>
    );
}
