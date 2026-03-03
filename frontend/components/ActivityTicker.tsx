"use client";

import { useEffect, useRef, useState } from "react";

interface ActivityEvent {
    type: "BUY" | "SELL" | "PRESALE_BUY" | "IPO_LAUNCHED" | "DIVIDEND_FUNDED" | "NEW_CREATOR";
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

export default function ActivityTicker() {
    const [events, setEvents] = useState<ActivityEvent[]>([]);
    const [connected, setConnected] = useState(false);
    const wsRef = useRef<WebSocket | null>(null);
    const reconnectTimer = useRef<NodeJS.Timeout | null>(null);

    // Prepend new event, cap list
    const addEvent = (ev: ActivityEvent) => {
        setEvents((prev) => [ev, ...prev].slice(0, MAX_EVENTS));
    };

    useEffect(() => {
        // Hydrate from REST on mount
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
                    if (ev.type && ev.detail) addEvent(ev);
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
    }, []);

    // If no events yet, render placeholder items so the bar is always full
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

    // Duplicate the list so the CSS marquee loops seamlessly
    const looped = [...displayEvents, ...displayEvents];

    return (
        <div className="activity-ticker-bar">
            {/* LIVE dot */}
            <div className="activity-ticker-live">
                <span
                    className={`activity-ticker-dot ${connected ? "connected" : "disconnected"}`}
                />
                <span>LIVE</span>
            </div>

            {/* Scrolling track */}
            <div className="activity-ticker-mask">
                <div className="activity-ticker-track">
                    {looped.map((ev, i) => {
                        const cfg = EVENT_CONFIG[ev.type];
                        return (
                            <span key={i} className="activity-ticker-item">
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
        </div>
    );
}
