"use client";

import { useState, useEffect, useCallback, useRef, useMemo, type ChangeEvent } from "react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import * as api from "./api";
import { countdown } from "./format";
import { useCreatorContext } from "@/contexts/CreatorContext";

export function useAuth() {
  const { publicKey, signMessage, connected } = useWallet();
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prevPublicKeyRef = useRef<string | null>(null);

  // Capture a ?ref= referral code on first load → sessionStorage (per-tab).
  // The binding is created (best-effort, idempotent) the moment the wallet authenticates.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) sessionStorage.setItem("pendingRef", ref.trim().toUpperCase());
  }, []);

  const flushPendingReferral = useCallback(() => {
    if (typeof window === "undefined") return;
    const ref = sessionStorage.getItem("pendingRef");
    if (!ref) return;
    // viaLink = true: the code came from a shared link, so onboarding locks the field.
    api.attributeReferral(ref, true).catch(() => {}); // 404/self/already-bound → silently ignored
    sessionStorage.removeItem("pendingRef");
  }, []);

  // Check auth status when wallet connects
  useEffect(() => {
    if (connected && publicKey) {
      api
        .getMe()
        .then(() => {
          setAuthenticated(true);
          flushPendingReferral(); // already-authenticated + link → bind now
        })
        .catch(() => setAuthenticated(false));
    } else {
      setAuthenticated(false);
    }
  }, [connected, publicKey, flushPendingReferral]);

  // Auto-logout when wallet disconnects (not on initial mount)
  useEffect(() => {
    const currentKey = publicKey?.toBase58() ?? null;
    if (prevPublicKeyRef.current !== null && currentKey === null) {
      api.logout().catch(() => {});
      setAuthenticated(false);
    }
    prevPublicKeyRef.current = currentKey;
  }, [publicKey]);

  // Cross-instance sync: useAuth holds local state per consumer (no shared
  // context). When one instance changes the session — the Privy auto-login
  // bridge (PrivyAuthBridge) or a "Sign & Authenticate" button on another page —
  // re-check getMe here so every mounted consumer reflects the shared backend
  // cookie instead of being stuck on a stale "not authenticated".
  // #7 — the instance that *dispatched* already set its own state, so it skips the
  // re-check (selfDispatch) to avoid a redundant getMe; other instances still sync.
  const selfDispatch = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const recheck = () => {
      if (selfDispatch.current) { selfDispatch.current = false; return; }
      if (connected && publicKey) {
        api.getMe().then(() => setAuthenticated(true)).catch(() => setAuthenticated(false));
      }
    };
    window.addEventListener("klout:auth-changed", recheck);
    return () => window.removeEventListener("klout:auth-changed", recheck);
  }, [connected, publicKey]);

  const login = useCallback(async () => {
    if (!publicKey || !signMessage) return;
    setLoading(true);
    setError(null);
    try {
      const { message } = await api.getChallenge(publicKey.toBase58());
      const encoded = new TextEncoder().encode(message);
      const sig = await signMessage(encoded);
      await api.verifySignature(publicKey.toBase58(), Array.from(sig));
      setAuthenticated(true);
      flushPendingReferral(); // bind the referral the moment auth succeeds
      selfDispatch.current = true; // #7 — we already set our own state; skip our own re-check
      if (typeof window !== "undefined") window.dispatchEvent(new Event("klout:auth-changed"));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Auth failed:", msg);
      setError(`Authentication failed: ${msg}`);
    } finally {
      setLoading(false);
    }
  }, [publicKey, signMessage, flushPendingReferral]);

  const logoutFn = useCallback(async () => {
    try {
      await api.logout();
    } catch (err) {
      console.error("Logout request failed:", err);
    }
    setAuthenticated(false);
    selfDispatch.current = true; // #7 — we already set our own state; skip our own re-check
    if (typeof window !== "undefined") window.dispatchEvent(new Event("klout:auth-changed"));
  }, []);

  return { authenticated, login, logout: logoutFn, loading, error };
}

export function useCreators(page = 1, sort = "newest", category?: string) {
  const [data, setData] = useState<{
    creators: (api.CreatorSummary & { rank?: number; volume7dLamports?: string | null })[];
    total: number;
    page: number;
    pages: number;
    sort?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .getCreators(page, 20, undefined, sort, category)
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [page, sort, category]);

  return useMemo(() => ({ data, loading, error }), [data, loading, error]);
}

export function useCreator(handle: string) {
  const [data, setData] = useState<api.Creator | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!handle) {
      setLoading(false);
      setData(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getCreator(handle)
      .then((creator) => {
        if (!cancelled) setData(creator);
      })
      .catch((e) => {
        if (!cancelled) setError(e?.message ?? "Failed to load creator");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [handle]);

  return { data, loading, error };
}

export function useCreatorMe() {
  const { creatorMe: data, loading, refetch } = useCreatorContext();
  return { data, loading, error: null, refetch };
}

export interface PriceData {
  mint: string;
  pricePerToken: string;
  phase: string | null;
  timestamp: string | null;
  changePct24h?: number;
}

export function usePrice(mint: string | null) {
  const [price, setPrice] = useState<PriceData | null>(null);
  const lastPriceRef = useRef<string | null>(null);

  useEffect(() => {
    if (!mint) {
      setPrice(null);
      lastPriceRef.current = null;
      return;
    }

    const WS_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001")
      .replace(/^http/, "ws")
      .replace(/\/$/, "");

    let destroyed = false;
    let reconnectAttempts = 0;
    const MAX_RECONNECT = 10;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let ws: WebSocket | null = null;

    // Initial HTTP fetch so price shows immediately before WS connects
    api.getPrice(mint).then((p) => {
      if (!destroyed && p?.pricePerToken && p.pricePerToken !== lastPriceRef.current) {
        lastPriceRef.current = p.pricePerToken;
        setPrice(p);
      }
    }).catch(() => {});

    function connect() {
      if (destroyed) return;
      ws = new WebSocket(`${WS_BASE}/api/trading/ws/${mint}`);

      ws.onopen = () => { reconnectAttempts = 0; };

      ws.onmessage = (e) => {
        try {
          const payload = JSON.parse(e.data) as PriceData;
          // Only trigger re-render when price actually changed
          if (!destroyed && payload?.pricePerToken && payload.pricePerToken !== lastPriceRef.current) {
            lastPriceRef.current = payload.pricePerToken;
            setPrice(payload);
          }
        } catch { /* ignore malformed frames */ }
      };

      ws.onclose = () => {
        if (!destroyed && reconnectAttempts < MAX_RECONNECT) {
          const delay = Math.min(1000 * Math.pow(2, reconnectAttempts) + Math.random() * 500, 30_000);
          reconnectAttempts++;
          reconnectTimer = setTimeout(connect, delay);
        }
      };

      ws.onerror = () => ws?.close();
    }

    connect();

    return () => {
      destroyed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [mint]);

  return price;
}

export interface HoldersData {
  mint: string;
  holders: { wallet: string; balanceRaw: string; label: string | null }[];
  totalHolders: number;
}

export function useHolders(mint: string | null) {
  const [data, setData] = useState<HoldersData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mint) {
      setLoading(false);
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    api
      .getHolders(mint)
      .then(setData)
      .catch((e) => {
        console.error("Holders fetch failed:", e);
        setError(e?.message ?? "Failed to load holders");
      })
      .finally(() => setLoading(false));
  }, [mint]);

  return { data, loading, error };
}

const TRADE_HISTORY_POLL_MS = 5000;

export interface TradeHistoryData {
  mint: string;
  trades: {
    pricePerToken: string;
    tokenAmount: string;
    solAmount: string;
    isBuy: boolean;
    timestamp: string;
    phase: string;
    txSignature: string;
  }[];
  count: number;
}

export function useTradeHistory(mint: string | null, refreshKey?: number) {
  const [data, setData] = useState<TradeHistoryData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!mint) {
      setLoading(false);
      setData(null);
      return;
    }

    let cancelled = false;

    const fetchHistory = () => {
      if (document.hidden) return;
      api
        .getTradeHistory(mint)
        .then((res) => {
          if (!cancelled) setData(res);
        })
        .catch((e) => {
          if (!cancelled) console.error(e);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };

    setLoading(true);
    fetchHistory();

    const interval = setInterval(fetchHistory, TRADE_HISTORY_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [mint, refreshKey]);

  return { data, loading };
}

export interface TradingStatsData {
  mint: string;
  totalTrades: number;
  volume24hLamports: string;
  recentBuys: number;
  recentSells: number;
  presaleSharesSold: number;
}

export function useTradingStats(mint: string | null) {
  const [data, setData] = useState<TradingStatsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!mint) {
      setLoading(false);
      setData(null);
      return;
    }
    setLoading(true);
    api
      .getStats(mint)
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [mint]);

  return { data, loading };
}

export interface DividendRoundData {
  id: string;
  quarter: number;
  year: number;
  periodStart: string;
  periodEnd: string;
  verifiedRevenueUsdc: string | null;
  payoutPct: number | null;
  totalPayoutUsdc: string | null;
  status: string;
  snapshotAt: string | null;
  fundedAt: string | null;
  claimStartAt: string | null;
  claimEndAt: string | null;
  distributorPda: string | null;
  createdAt: string;
}

export function useDividends(creatorId: string | null) {
  const [data, setData] = useState<{ creatorId: string; rounds: DividendRoundData[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchRounds = useCallback(() => {
    if (!creatorId) {
      setLoading(false);
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    api
      .getDividendRounds(creatorId)
      .then(setData)
      .catch((e) => {
        console.error("Dividend rounds fetch failed:", e);
        setError(e?.message ?? "Failed to load dividend rounds");
      })
      .finally(() => setLoading(false));
  }, [creatorId]);

  useEffect(() => {
    fetchRounds();
  }, [fetchRounds]);

  return { data, loading, error, mutate: fetchRounds };
}

// Watchlist (B1)
export function useWatchlist() {
  const { authenticated } = useAuth();
  const [watchlist, setWatchlist] = useState<api.CreatorSummary[]>([]);
  const [watchedHandles, setWatchedHandles] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  const refetch = useCallback(async () => {
    if (!authenticated) {
      setWatchlist([]);
      setWatchedHandles(new Set());
      return;
    }
    setLoading(true);
    try {
      const { watchlist: list } = await api.getWatchlist();
      setWatchlist(list);
      setWatchedHandles(new Set(list.map((c) => c.handle)));
    } catch {
      setWatchlist([]);
      setWatchedHandles(new Set());
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const toggle = useCallback(async (handle: string) => {
    const isWatched = watchedHandles.has(handle);
    // Optimistic update
    setWatchedHandles((prev) => {
      const next = new Set(prev);
      isWatched ? next.delete(handle) : next.add(handle);
      return next;
    });
    try {
      if (isWatched) {
        await api.removeFromWatchlist(handle);
      } else {
        await api.addToWatchlist(handle);
      }
      refetch();
    } catch {
      // Revert optimistic update
      setWatchedHandles((prev) => {
        const next = new Set(prev);
        isWatched ? next.add(handle) : next.delete(handle);
        return next;
      });
    }
  }, [watchedHandles, refetch]);

  return { watchlist, watchedHandles, loading, toggle, refetch };
}

// Announcements (B3)
export function useAnnouncements(handle: string | null) {
  const [announcements, setAnnouncements] = useState<api.Announcement[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (!handle) return;
    setLoading(true);
    setError(null);
    try {
      const { announcements: list } = await api.getAnnouncements(handle);
      setAnnouncements(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load announcements");
    } finally {
      setLoading(false);
    }
  }, [handle]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { announcements, loading, error, refetch };
}

// In-app toasts (B4) — price alerts AND the general notify() fan-out (dividends, IPO,
// deals, …). One WS, two message shapes, distinguished by `kind`.
export interface AlertNotification {
  id: string;
  triggeredAt: number;
  kind: "price" | "event";
  // price-alert shape
  creatorHandle?: string;
  targetPriceSol?: string;
  direction?: "ABOVE" | "BELOW";
  // notify() event shape (payload = { badge, heading, body, ctaText, ctaUrl })
  event?: string;
  badge?: string;
  heading?: string;
  body?: string;
  ctaText?: string;
  ctaUrl?: string;
}

export function usePriceAlerts() {
  const { authenticated } = useAuth();
  const { publicKey } = useWallet();
  const [alerts, setAlerts] = useState<api.PriceAlert[]>([]);
  const [loading, setLoading] = useState(false);
  const [notifications, setNotifications] = useState<AlertNotification[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<NodeJS.Timeout | null>(null);

  const refetch = useCallback(async () => {
    if (!authenticated) {
      setAlerts([]);
      return;
    }
    setLoading(true);
    try {
      const { alerts: list } = await api.getPriceAlerts();
      setAlerts(list);
    } catch {
      setAlerts([]);
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  // WebSocket: real-time alert push
  useEffect(() => {
    if (!publicKey) return;
    const walletStr = publicKey.toBase58();
    const WS_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001")
      .replace(/^http/, "ws")
      .replace(/\/$/, "");
    let destroyed = false;
    let reconnectAttempts = 0;
    const MAX_RECONNECT_ATTEMPTS = 10;

    function connect() {
      if (destroyed) return;
      const ws = new WebSocket(`${WS_BASE}/api/alerts/ws?wallet=${walletStr}`);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttempts = 0; // reset on successful connection
      };

      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          let notif: AlertNotification | null = null;
          if (msg.type === "PRICE_ALERT") {
            // targetPrice is in lamports; convert to SOL for display
            const solPrice = msg.targetPrice ? (Number(msg.targetPrice) / 1e9).toFixed(8) : "?";
            notif = {
              id: msg.alertId ?? String(Date.now()), kind: "price",
              creatorHandle: msg.creatorHandle ?? "unknown",
              targetPriceSol: solPrice, direction: msg.direction ?? "ABOVE",
              triggeredAt: Date.now(),
            };
            refetch(); // a triggered alert changes the active-alerts list
          } else if (msg.event && msg.payload) {
            // general notify() fan-out (notifs:<wallet>) — dividends, IPO, deals, …
            const p = msg.payload;
            notif = {
              id: `${msg.event}:${msg.timestamp ?? Date.now()}`, kind: "event",
              event: msg.event, badge: p.badge, heading: p.heading, body: p.body,
              ctaText: p.ctaText, ctaUrl: p.ctaUrl, triggeredAt: Date.now(),
            };
          }
          if (!notif) return;
          const n = notif;
          setNotifications((prev) => prev.some((x) => x.id === n.id) ? prev : [n, ...prev].slice(0, 5));
          setTimeout(() => setNotifications((prev) => prev.filter((x) => x.id !== n.id)), 8000);
        } catch { /* ignore */ }
      };

      ws.onclose = () => {
        if (!destroyed && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          // Exponential backoff with jitter: 1s, 2s, 4s, ..., capped at 30s
          const delay = Math.min(
            1000 * Math.pow(2, reconnectAttempts) + Math.random() * 500,
            30_000
          );
          reconnectAttempts++;
          reconnectRef.current = setTimeout(connect, delay);
        }
      };
      ws.onerror = () => ws.close();
    }

    connect();
    return () => {
      destroyed = true;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      wsRef.current?.close();
    };
  }, [publicKey, refetch]);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const createAlert = useCallback(
    async (data: Parameters<typeof api.createPriceAlert>[0]) => {
      const result = await api.createPriceAlert(data);
      refetch();
      return result;
    },
    [refetch]
  );

  const deleteAlert = useCallback(
    async (id: string) => {
      await api.deletePriceAlert(id);
      setAlerts((prev) => prev.filter((a) => a.id !== id));
    },
    []
  );

  return { alerts, loading, notifications, dismissNotification, createAlert, deleteAlert, refetch };
}

// Portfolio prices: ONE batched request for all holdings (backend is DB-only, no RPC).
// On-demand only — fetches on mount and whenever refreshKey changes (refresh button /
// tab focus). No background polling. Replaces the old per-mint fan-out.
export interface PortfolioMarket {
  priceSolByMint: Record<string, number>;
  changePctByMint: Record<string, number>;
  loading: boolean;
  updatedAt: number | null;
}

export function usePortfolioMarket(mints: string[], refreshKey = 0): PortfolioMarket {
  const key = useMemo(() => [...mints].sort().join(","), [mints]);
  const [priceSolByMint, setPriceSolByMint] = useState<Record<string, number>>({});
  const [changePctByMint, setChangePctByMint] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  useEffect(() => {
    const list = key.split(",").filter(Boolean);
    if (list.length === 0) { setPriceSolByMint({}); setChangePctByMint({}); return; }
    let cancelled = false;
    setLoading(true);
    api.getBatchPrices(list)
      .then(({ prices }) => {
        if (cancelled) return;
        const psol: Record<string, number> = {};
        const chg: Record<string, number> = {};
        for (const [mint, p] of Object.entries(prices)) {
          psol[mint] = Number(p.pricePerToken) / 1e9;
          chg[mint] = p.changePct24h;
        }
        setPriceSolByMint(psol);
        setChangePctByMint(chg);
        setUpdatedAt(Date.now());
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [key, refreshKey]);

  return { priceSolByMint, changePctByMint, loading, updatedAt };
}

// Portfolio value-over-time for the selected range — ONE request to the server-side
// reconstruction endpoint (DB-only, cached). Re-fetches on holdings/range/refreshKey change.
export function usePortfolioValueSeries(
  holdings: { mint: string; shares: number }[],
  range: string,
  refreshKey = 0
) {
  const key = useMemo(
    () => holdings.filter((h) => h.shares > 0).map((h) => `${h.mint}:${h.shares}`).sort().join(","),
    [holdings]
  );
  const [points, setPoints] = useState<api.ValueSeriesPoint[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const list = key.split(",").filter(Boolean).map((s) => {
      const i = s.lastIndexOf(":");
      return { mint: s.slice(0, i), shares: Number(s.slice(i + 1)) };
    });
    if (list.length === 0) { setPoints([]); return; }
    let cancelled = false;
    setLoading(true);
    api.getPortfolioValueSeries(list, range)
      .then((res) => { if (!cancelled) setPoints(res.points ?? []); })
      .catch(() => { if (!cancelled) setPoints([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [key, range, refreshKey]);

  return { points, loading };
}

// Portfolio Stats
export function usePortfolioStats(wallet: string | null, refreshKey = 0) {
  const [data, setData] = useState<api.PortfolioStatsData | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!wallet) { setData(null); return; }
    setLoading(true);
    api.getPortfolioStats(wallet)
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [wallet, refreshKey]);

  return { data, loading };
}

// Milestones
export function useMilestones(handle: string | null) {
  const [data, setData] = useState<{ milestones: api.MilestoneData[]; circulatingSupply: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const refetch = useCallback(async () => {
    if (!handle) { setData(null); return; }
    setLoading(true);
    try {
      const res = await api.getMilestones(handle);
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [handle]);

  useEffect(() => { refetch(); }, [refetch]);

  return { data, loading, refetch };
}

/** Live countdown that re-renders every second. Returns "—" for invalid dates, "Ended" when past. */
export function useCountdown(targetDate: string | Date | null | undefined): string {
  const [text, setText] = useState(() =>
    targetDate ? countdown(targetDate) : "—"
  );
  const targetRef = useRef(targetDate);
  targetRef.current = targetDate;

  useEffect(() => {
    if (!targetDate) {
      setText("—");
      return;
    }
    setText(countdown(targetDate));
    const id = setInterval(() => {
      const t = targetRef.current;
      if (!t) return;
      const val = countdown(t);
      setText(val);
      if (val === "Ended") clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [targetDate]);

  return text;
}

/** Total current SOL value of all creator token holdings in the connected wallet. */
export function usePortfolioValue() {
  const { publicKey, connected } = useWallet();
  const { connection } = useConnection();
  const [totalSol, setTotalSol] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!connected || !publicKey) { setTotalSol(null); return; }

    let cancelled = false;
    setLoading(true);

    (async () => {
      try {
        const res = await connection.getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_2022_PROGRAM_ID });
        const mints = res.value
          .map((acc) => ({
            mint: acc.account.data.parsed.info.mint as string,
            balance: parseFloat(acc.account.data.parsed.info.tokenAmount.uiAmountString || "0"),
          }))
          .filter((t) => t.balance > 0);

        if (mints.length === 0) { if (!cancelled) { setTotalSol(0); setLoading(false); } return; }

        // Fetch prices for all mints in parallel, ignore failures
        const prices = await Promise.all(
          mints.map((t) =>
            api.getPrice(t.mint)
              .then((p) => ({ mint: t.mint, price: parseFloat(p?.pricePerToken ?? "0") / 1e9 }))
              .catch(() => ({ mint: t.mint, price: 0 }))
          )
        );

        const priceMap = Object.fromEntries(prices.map((p) => [p.mint, p.price]));
        const total = mints.reduce((sum, t) => sum + t.balance * (priceMap[t.mint] ?? 0), 0);

        if (!cancelled) setTotalSol(total);
      } catch {
        if (!cancelled) setTotalSol(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [connected, publicKey, connection]);

  return { totalSol, loading };
}

/**
 * Animates a number from 0 to `target` over `duration` ms using easeOutCubic.
 * Returns the current animated value. Restarts whenever `target` changes from null→value.
 */
export function useCountUp(target: number | null, duration = 600): number | null {
  const [value, setValue] = useState<number | null>(null);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    if (target === null) { setValue(null); return; }
    const start = performance.now();
    const from = 0;
    const to = target;

    const tick = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3); // easeOutCubic
      setValue(from + (to - from) * eased);
      if (progress < 1) rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, duration]);

  return value;
}

// Search (debounced)
export function useSearch(query: string) {
  const [results, setResults] = useState<api.SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);

    if (!query || query.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    timerRef.current = setTimeout(() => {
      api.searchCreators(query)
        .then((res) => setResults(res.creators))
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 300);

    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [query]);

  return { results, loading };
}

export function useDividendCalendar(wallet: string, refreshKey = 0) {
  const [rounds, setRounds] = useState<api.CalendarRound[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!wallet) { setRounds([]); return; }
    let cancelled = false;
    setLoading(true);
    api.getDividendCalendar(wallet)
      .then((res) => { if (!cancelled) setRounds(res.rounds); })
      .catch(() => { if (!cancelled) setRounds([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [wallet, refreshKey]);

  return { rounds, loading };
}

export function useLeaderboard(tab: "creators" | "investors", period: string) {
  const [creators, setCreators] = useState<api.LeaderboardCreator[]>([]);
  const [investors, setInvestors] = useState<api.LeaderboardInvestor[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    if (tab === "creators") {
      api.getLeaderboardCreators(period)
        .then((res) => { if (!cancelled) setCreators(res.creators); })
        .catch(() => { if (!cancelled) setCreators([]); })
        .finally(() => { if (!cancelled) setLoading(false); });
    } else {
      api.getLeaderboardInvestors(period)
        .then((res) => { if (!cancelled) setInvestors(res.investors); })
        .catch(() => { if (!cancelled) setInvestors([]); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }
    return () => { cancelled = true; };
  }, [tab, period]);

  return { creators, investors, loading };
}

interface CreatorEarnings {
  presaleSolRaised: number;
  ipoReceivedSol: number;        // IPO SOL actually in the wallet (share − still-retained)
  feeEscrowSol: number;          // trade fees accrued on-chain, released on a paid dividend / swept on default
  retainedRemainingSol: number;  // high-trust IPO SOL still held, releases 25% per paid quarter
  tradingFeesLifetime: number;   // lifetime fee counter (informational)
  totalValueSol: number;         // received + escrow + retained
}

export function useCreatorEarnings(creatorExists: boolean) {
  const { connected } = useWallet();
  const [data, setData] = useState<CreatorEarnings | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    if (!connected || !creatorExists) { setData(null); return; }
    setLoading(true);
    api.fetchAPI<CreatorEarnings>("/api/creators/earnings")
      .then(setData)
      // Don't wipe on error: /earnings needs the backend JWT, which lands AFTER the
      // wallet connects. A 401 here just means "not authed yet" — keep what we have
      // and let the klout:auth-changed listener refetch once the JWT is issued.
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [connected, creatorExists]);

  useEffect(() => { load(); }, [load]);

  // Refetch when the backend session changes (the signature challenge completes after
  // connect, so the connect-time fetch above can 401).
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onAuthChanged = () => load();
    window.addEventListener("klout:auth-changed", onAuthChanged);
    return () => window.removeEventListener("klout:auth-changed", onAuthChanged);
  }, [load]);

  return { data, loading };
}

// ── Discussion / Comments ────────────────────────────────────────────────────
export function useComments(handle: string | null) {
  const [comments, setComments] = useState<api.CreatorComment[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [discussionMinShares, setDiscussionMinShares] = useState("1");
  const [creatorWallet, setCreatorWallet] = useState("");
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const PAGE_SIZE = 10;

  const fetchIdRef = useRef(0);
  const fetchPage = useCallback(async (p: number, append = false) => {
    if (!handle) return;
    const id = ++fetchIdRef.current;
    setLoading(true);
    try {
      const res = await api.getComments(handle, p, PAGE_SIZE);
      if (id !== fetchIdRef.current) return; // stale response
      if (append) {
        setComments((prev) => [...prev, ...res.comments]);
      } else {
        setComments(res.comments);
      }
      setTotalCount(res.totalCount);
      setDiscussionMinShares(res.discussionMinShares);
      setCreatorWallet(res.creatorWallet);
      setHasMore(p * PAGE_SIZE < res.totalCount);
    } catch { /* ignore */ }
    finally { if (id === fetchIdRef.current) setLoading(false); }
  }, [handle]);

  useEffect(() => {
    setPage(1);
    fetchPage(1);
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    const next = page + 1;
    setPage(next);
    fetchPage(next, true);
  }, [page, fetchPage]);

  const postAndPrepend = useCallback(async (body: string) => {
    if (!handle) return;
    await api.postComment(handle, body);
    // Refetch first page to get the new comment
    setPage(1);
    await fetchPage(1);
  }, [handle, fetchPage]);

  const removeComment = useCallback(async (commentId: string) => {
    await api.deleteComment(commentId);
    setComments((prev) => prev.filter((c) => c.id !== commentId));
    setTotalCount((prev) => Math.max(0, prev - 1));
  }, []);

  return { comments, totalCount, discussionMinShares, creatorWallet, loading, hasMore, loadMore, postComment: postAndPrepend, deleteComment: removeComment };
}

// ── Whale Watch ──────────────────────────────────────────────────────────────
export function useWhaleWatch() {
  const [trades, setTrades] = useState<api.WhaleTrade[]>([]);
  const [loading, setLoading] = useState(true);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // REST hydration
    api.getWhaleTrades(50)
      .then((res) => setTrades(res.events ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));

    // WebSocket live stream
    const WS_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001")
      .replace(/^http/, "ws")
      .replace(/\/$/, "");
    let destroyed = false;

    function connect() {
      if (destroyed) return;
      const ws = new WebSocket(`${WS_BASE}/api/activity/whales/ws`);
      wsRef.current = ws;

      ws.onmessage = (e) => {
        try {
          const ev: api.WhaleTrade = JSON.parse(e.data);
          if (ev.type === "WHALE_TRADE") {
            setTrades((prev) => [ev, ...prev].slice(0, 50));
          }
        } catch { /* ignore */ }
      };

      ws.onclose = () => {
        if (!destroyed) {
          reconnectRef.current = setTimeout(connect, 3000);
        }
      };
      ws.onerror = () => ws.close();
    }

    connect();
    return () => {
      destroyed = true;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      wsRef.current?.close();
    };
  }, []);

  return { trades, loading };
}

// ── Live Feed (unified) ──────────────────────────────────────────────────────
export function useLiveFeed(filter: api.FeedFilter = "all") {
  const [items, setItems] = useState<api.FeedItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const cursorRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<NodeJS.Timeout | null>(null);

  // Reset on filter change
  useEffect(() => {
    setItems([]);
    setLoading(true);
    setHasMore(true);
    cursorRef.current = null;

    api.getLiveFeed(20, filter)
      .then((res) => {
        setItems(res.items ?? []);
        cursorRef.current = res.nextCursor;
        setHasMore(res.items.length >= 20 && res.nextCursor !== null);
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    // WebSocket live stream
    const WS_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001")
      .replace(/^http/, "ws")
      .replace(/\/$/, "");
    let destroyed = false;

    function connect() {
      if (destroyed) return;
      const ws = new WebSocket(`${WS_BASE}/api/activity/feed/ws`);
      wsRef.current = ws;

      ws.onmessage = (e) => {
        try {
          const item: api.FeedItem = JSON.parse(e.data);
          if (!item.type || !item.id) return;
          if (filter !== "all") {
            const typeMap: Record<string, string[]> = {
              whales: ["WHALE_TRADE"],
              announcements: ["ANNOUNCEMENT"],
              creators: ["NEW_CREATOR", "IPO_LAUNCHED", "MILESTONE_HIT"],
              dividends: ["DIVIDEND_FUNDED"],
            };
            if (typeMap[filter] && !typeMap[filter].includes(item.type)) return;
          }
          setItems((prev) => {
            if (prev.some((p) => p.id === item.id)) return prev;
            return [item, ...prev];
          });
        } catch { /* ignore */ }
      };

      ws.onclose = () => {
        if (!destroyed) {
          reconnectRef.current = setTimeout(connect, 3000);
        }
      };
      ws.onerror = () => ws.close();
    }

    connect();
    return () => {
      destroyed = true;
      if (reconnectRef.current) clearTimeout(reconnectRef.current);
      wsRef.current?.close();
    };
  }, [filter]);

  const loadMore = useCallback(() => {
    if (loadingMore || !hasMore || !cursorRef.current) return;
    setLoadingMore(true);
    api.getLiveFeed(20, filter, cursorRef.current)
      .then((res) => {
        setItems((prev) => {
          const existingIds = new Set(prev.map((i) => i.id));
          const newItems = (res.items ?? []).filter((i) => !existingIds.has(i.id));
          return [...prev, ...newItems];
        });
        cursorRef.current = res.nextCursor;
        setHasMore(res.items.length >= 20 && res.nextCursor !== null);
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false));
  }, [filter, loadingMore, hasMore]);

  return { items, loading, loadingMore, hasMore, loadMore };
}

// ── User token balance map (for gating) ──────────────────────────────────────
export function useTokenBalanceMap() {
  const { publicKey, connected } = useWallet();
  const { connection } = useConnection();
  const [balances, setBalances] = useState<Map<string, bigint>>(new Map());

  useEffect(() => {
    if (!connected || !publicKey) { setBalances(new Map()); return; }
    let cancelled = false;

    connection.getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_2022_PROGRAM_ID })
      .then((res) => {
        if (cancelled) return;
        const map = new Map<string, bigint>();
        for (const acc of res.value) {
          const info = acc.account.data.parsed.info;
          const mint = info.mint as string;
          const amount = BigInt(info.tokenAmount.amount || "0");
          if (amount > BigInt(0)) map.set(mint, amount);
        }
        setBalances(map);
      })
      .catch(() => {});

    return () => { cancelled = true; };
  }, [connected, publicKey, connection]);

  return balances;
}

// ── SOL/USD Price (Polymarket WebSocket) ──────────────────────────────────────

const POLYMARKET_WS_URL = "wss://ws-live-data.polymarket.com";
const PING_INTERVAL_MS = 5_000;

type PriceListener = (price: number) => void;

const solPriceState = {
  price: null as number | null,
  listeners: new Set<PriceListener>(),
  started: false,
};

function broadcast(val: number) {
  solPriceState.price = val;
  solPriceState.listeners.forEach((fn) => fn(val));
}

function startSolPriceWs() {
  if (solPriceState.started || typeof window === "undefined") return;
  solPriceState.started = true;

  function connect() {
    const ws = new WebSocket(POLYMARKET_WS_URL);
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    ws.onopen = () => {
      ws.send(JSON.stringify({
        action: "subscribe",
        subscriptions: [{
          topic: "crypto_prices",
          type: "update",
          filters: JSON.stringify({ symbol: "solusdt" }),
        }],
      }));
      pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send("PING");
      }, PING_INTERVAL_MS);
    };

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data as string);
        // Live update: { payload: { symbol, value } }
        if (msg.payload?.symbol === "solusdt" && typeof msg.payload.value === "number") {
          broadcast(msg.payload.value);
          return;
        }
        // Initial bulk: { payload: { data: [{ value }] } }
        if (msg.payload?.data && Array.isArray(msg.payload.data)) {
          const last = msg.payload.data[msg.payload.data.length - 1];
          if (last && typeof last.value === "number" && last.value > 0) {
            broadcast(last.value);
          }
        }
      } catch { /* ignore non-JSON like PONG */ }
    };

    ws.onclose = () => {
      if (pingTimer) clearInterval(pingTimer);
      setTimeout(connect, 5000);
    };

    ws.onerror = () => ws.close();
  }

  connect();
}

export function useSolPrice(): number | null {
  const [price, setPrice] = useState<number | null>(solPriceState.price);

  useEffect(() => {
    startSolPriceWs();

    if (solPriceState.price !== null) setPrice(solPriceState.price);

    const listener: PriceListener = (p) => setPrice(p);
    solPriceState.listeners.add(listener);
    return () => { solPriceState.listeners.delete(listener); };
  }, []);

  return price;
}

// ── Bundles ──────────────────────────────────────────────────────────────────

export function useBundles() {
  const [data, setData] = useState<import("./api").BundleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setData([]);
    setError(null);
    setLoading(true);
    api.getBundles()
      .then((res) => { if (!controller.signal.aborted) setData(res.bundles); })
      .catch((err) => { if (!controller.signal.aborted) setError(err?.message ?? "Failed to load bundles"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  return { bundles: data, loading, error };
}

export function useBundle(slug: string) {
  const [data, setData] = useState<import("./api").BundleDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    setData(null);
    setError(null);
    setLoading(true);
    api.getBundle(slug)
      .then((res) => { if (!controller.signal.aborted) setData(res.bundle); })
      .catch((err) => { if (!controller.signal.aborted) setError(err?.message ?? "Failed to load bundle"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [slug]);

  return { bundle: data, loading, error };
}

// ── Notification Settings (NOTIFICATIONS-PRIVY-PLAN §4.5) ────────────────────
export function useNotificationSettings() {
  const { authenticated } = useAuth();
  const [contact, setContact] = useState<api.NotificationContact | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (!authenticated) { setContact(null); setLoading(false); return; }
    setLoading(true);
    try {
      const res = await api.getNotificationMe();
      setContact(res.contact);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load notification settings");
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => { refetch(); }, [refetch]);

  // Email change → backend re-verifies (sends new verify mail).
  const updateEmail = useCallback(async (email: string) => {
    const { contact } = await api.saveNotificationContact({ email });
    setContact(contact);
  }, []);

  // Per-event channel toggle. Optimistic UI: flip locally first, fall back if request fails.
  const updatePref = useCallback(async (
    event: api.NotificationEvent,
    channel: api.NotifChannel,
    enabled: boolean
  ) => {
    setContact((prev) => prev ? {
      ...prev,
      prefs: {
        ...prev.prefs,
        [event]: { ...(prev.prefs[event] ?? {}), [channel]: enabled },
      },
    } : prev);
    try {
      const { contact } = await api.setNotificationPref(event, channel, enabled);
      setContact(contact);
    } catch (err) {
      // revert on failure
      setContact((prev) => prev ? {
        ...prev,
        prefs: {
          ...prev.prefs,
          [event]: { ...(prev.prefs[event] ?? {}), [channel]: !enabled },
        },
      } : prev);
      throw err;
    }
  }, []);

  return { contact, loading, error, refetch, updateEmail, updatePref };
}

// Shared click-to-change creator avatar (used by creator/page identity card AND
// marketplace/my-deals — "Beide haben die gleiche Funktion"). Mirrors the brand
// useLogoUpload pattern; api.uploadAvatar both uploads to R2 and persists avatarUrl.
export function useAvatarUpload(onUploaded?: (url: string) => void) {
  const [preview, setPreview] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  async function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    // Clear any stale preview from a prior selection on a FAILED selection (review fix).
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setPreview(null); setError("JPG, PNG or WebP only."); setState("error"); return; }
    if (file.size > 10 * 1024 * 1024) { setPreview(null); setError("Image must be under 10 MB."); setState("error"); return; }
    setError(""); setState("uploading");
    const reader = new FileReader();
    reader.onload = (ev) => setPreview(ev.target?.result as string);
    reader.onerror = () => setPreview(null);
    reader.readAsDataURL(file);
    try {
      const { avatarUrl } = await api.uploadAvatar(file);
      setState("done");
      onUploaded?.(avatarUrl);
    } catch (ex: any) {
      setPreview(null); setState("error"); setError(ex?.message || "Upload failed.");
    }
  }

  return { preview, state, error, inputRef, onFileChange, open: () => state !== "uploading" && inputRef.current?.click() };
}
