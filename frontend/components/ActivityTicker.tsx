"use client";

import { useEffect, useRef, useState, useCallback } from "react";

interface ActivityEvent {
    type: "BUY" | "SELL" | "PRESALE_BUY" | "IPO_LAUNCHED" | "DIVIDEND_FUNDED" | "NEW_CREATOR" | "ANNOUNCEMENT";
    handle: string;
    label: string;
    detail: string;
    timestamp: number;
}

const EVENT_CONFIG: Record<
    ActivityEvent["type"],
    { icon: string; badgeClass: string; badgeText: string }
> = {
    BUY: { icon: "▲", badgeClass: "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30", badgeText: "BUY" },
    SELL: { icon: "▼", badgeClass: "bg-red-500/20 text-red-400 border border-red-500/30", badgeText: "SELL" },
    PRESALE_BUY: { icon: "⚡", badgeClass: "bg-blue-500/20 text-blue-400 border border-blue-500/30", badgeText: "PRESALE" },
    IPO_LAUNCHED: { icon: "🚀", badgeClass: "bg-purple-500/20 text-purple-400 border border-purple-500/30", badgeText: "IPO" },
    DIVIDEND_FUNDED: { icon: "💰", badgeClass: "bg-amber-500/20 text-amber-400 border border-amber-500/30", badgeText: "DIVIDEND" },
    NEW_CREATOR: { icon: "✨", badgeClass: "bg-pink-500/20 text-pink-400 border border-pink-500/30", badgeText: "NEW" },
    ANNOUNCEMENT: { icon: "📢", badgeClass: "bg-violet-500/20 text-violet-400 border border-violet-500/30", badgeText: "UPDATE" },
};

function timeAgo(ts: number): string {
    const diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return `${diff}s`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m`;
    return `${Math.floor(diff / 3600)}h`;
}

const API_WS_URL =
    (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001")
        .replace(/^http/, "ws")
        .replace(/\/$/, "") + "/api/activity/ws";

const API_REST_URL =
    (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001").replace(/\/$/, "") +
    "/api/activity/recent";

const MAX_EVENTS = 40;
const MUTE_KEY = "activity_muted";
const FLASH_DURATION_MS = 1200;

export default function ActivityTicker() {
    const [events, setEvents] = useState<ActivityEvent[]>([]);
    const [connected, setConnected] = useState(false);
    const [muted, setMuted] = useState<boolean>(() => {
        if (typeof window === "undefined") return false;
        return localStorage.getItem(MUTE_KEY) === "true";
    });
    // Track the ID of the newest event to animate it
    const [flashKey, setFlashKey] = useState<number | null>(null);

    const wsRef = useRef<WebSocket | null>(null);
    const reconnectTimer = useRef<NodeJS.Timeout | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const mutedRef = useRef(muted);

    // Keep mutedRef in sync so the WS onmessage closure always has the current value
    useEffect(() => {
        mutedRef.current = muted;
        localStorage.setItem(MUTE_KEY, String(muted));
    }, [muted]);

    // Lazy-init audio element once (only in browser)
    useEffect(() => {
        if (typeof window === "undefined") return;
        const audio = new Audio("/cash-sound.mp3");
        audio.volume = 0.35;
        audio.preload = "auto";
        audioRef.current = audio;
    }, []);

    const playSound = useCallback(() => {
        if (mutedRef.current) return;
        const audio = audioRef.current;
        if (!audio) return;
        // Rewind and play — catches rapid-fire events cleanly
        audio.currentTime = 0;
        audio.play().catch(() => {
            // Browser autoplay policy: silently swallow until user gesture
        });
    }, []);

    const toggleMute = useCallback(() => {
        setMuted((prev) => !prev);
    }, []);

    // Prepend new live WS event — play sound and trigger flash
    const addLiveEvent = useCallback((ev: ActivityEvent) => {
        setEvents((prev) => [ev, ...prev].slice(0, MAX_EVENTS));
        setFlashKey(ev.timestamp);
        playSound();
        // Clear flash after animation completes
        setTimeout(() => setFlashKey(null), FLASH_DURATION_MS);
    }, [playSound]);

    useEffect(() => {
        // Hydrate from REST on mount (no sound for history)
        fetch(API_REST_URL)
            .then((r) => r.json())
            .then((data: { events: ActivityEvent[] }) => {
                if (Array.isArray(data.events)) {
                    setEvents(data.events.slice(0, MAX_EVENTS));
                }
            })
            .catch(() => { });

        let destroyed = false;

        function connect() {
            if (destroyed) return;
            const ws = new WebSocket(API_WS_URL);
            wsRef.current = ws;

            ws.onopen = () => setConnected(true);

            ws.onmessage = (e) => {
                try {
                    const ev: ActivityEvent = JSON.parse(e.data);
                    if (ev.type && ev.detail) addLiveEvent(ev);
                } catch { /* ignore */ }
            };

            ws.onclose = () => {
                setConnected(false);
                if (!destroyed) {
                    reconnectTimer.current = setTimeout(connect, 3000);
                }
            };

            ws.onerror = () => ws.close();
        }

        connect();

        return () => {
            destroyed = true;
            if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
            wsRef.current?.close();
        };
    }, [addLiveEvent]);

    // Placeholder events when empty
    const displayEvents: ActivityEvent[] =
        events.length > 0
            ? events
            : Array.from({ length: 8 }, (_, i) => ({
                type: (["BUY", "SELL", "PRESALE_BUY", "DIVIDEND_FUNDED", "IPO_LAUNCHED"] as const)[i % 5],
                handle: "—",
                label: "—",
                detail: "Waiting for activity…",
                timestamp: Date.now(),
            }));

    const looped = [...displayEvents, ...displayEvents];

    return (
        <div className="activity-ticker-bar">
            {/* LIVE dot */}
            <div className="activity-ticker-live">
                <span className={`activity-ticker-dot ${connected ? "connected" : "disconnected"}`} />
                <span>LIVE</span>
            </div>

            {/* Scrolling track */}
            <div className="activity-ticker-mask">
                <div className="activity-ticker-track">
                    {looped.map((ev, i) => {
                        const cfg = EVENT_CONFIG[ev.type];
                        // Flash only the very first item (index 0) when it matches the latest
                        const isFlashing = i === 0 && flashKey === ev.timestamp;
                        return (
                            <span
                                key={i}
                                className={`activity-ticker-item${isFlashing ? " ticker-flash" : ""}`}
                            >
                                {/* Separator */}
                                <span className="activity-ticker-sep">●</span>

                                {/* Badge */}
                                <span className={`activity-ticker-badge ${cfg.badgeClass}`}>
                                    {cfg.icon} {cfg.badgeText}
                                </span>

                                {/* Content */}
                                <span className="activity-ticker-text">
                                    {ev.detail}
                                </span>

                                {/* Time */}
                                <span className="activity-ticker-time">
                                    {timeAgo(ev.timestamp)}
                                </span>
                            </span>
                        );
                    })}
                </div>
            </div>

            {/* Sound toggle */}
            <button
                onClick={toggleMute}
                className="activity-ticker-sound-btn"
                title={muted ? "Sound einschalten" : "Sound ausschalten"}
                aria-label={muted ? "Unmute" : "Mute"}
            >
                {muted ? (
                    // Muted icon
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                        <line x1="23" y1="9" x2="17" y2="15" />
                        <line x1="17" y1="9" x2="23" y2="15" />
                    </svg>
                ) : (
                    // Speaker with waves
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                    </svg>
                )}
            </button>
        </div>
    );
}
