"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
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

  // Check auth status when wallet connects
  useEffect(() => {
    if (connected && publicKey) {
      api
        .getMe()
        .then(() => setAuthenticated(true))
        .catch(() => setAuthenticated(false));
    } else {
      setAuthenticated(false);
    }
  }, [connected, publicKey]);

  // Auto-logout when wallet disconnects (not on initial mount)
  useEffect(() => {
    const currentKey = publicKey?.toBase58() ?? null;
    if (prevPublicKeyRef.current !== null && currentKey === null) {
      api.logout().catch(() => {});
      setAuthenticated(false);
    }
    prevPublicKeyRef.current = currentKey;
  }, [publicKey]);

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
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Auth failed:", msg);
      setError(`Authentication failed: ${msg}`);
    } finally {
      setLoading(false);
    }
  }, [publicKey, signMessage]);

  const logoutFn = useCallback(async () => {
    try {
      await api.logout();
    } catch (err) {
      console.error("Logout request failed:", err);
    }
    setAuthenticated(false);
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

export function useTradeHistory(mint: string | null) {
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
  }, [mint]);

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

// Price Alerts (B4)
export interface AlertNotification {
  id: string;
  creatorHandle: string;
  targetPriceSol: string;
  direction: "ABOVE" | "BELOW";
  triggeredAt: number;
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
          const payload = JSON.parse(e.data);
          if (payload.type === "PRICE_ALERT") {
            // targetPrice is in lamports; convert to SOL for display
            const solPrice = payload.targetPrice
              ? (Number(payload.targetPrice) / 1e9).toFixed(8)
              : "?";
            const notif: AlertNotification = {
              id: payload.alertId ?? String(Date.now()),
              creatorHandle: payload.creatorHandle ?? "unknown",
              targetPriceSol: solPrice,
              direction: payload.direction ?? "ABOVE",
              triggeredAt: Date.now(),
            };
            setNotifications((prev) =>
              prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev].slice(0, 5)
            );
            // Auto-dismiss after 8s
            setTimeout(() => {
              setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
            }, 8000);
            // Refresh active alerts list
            refetch();
          }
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

// Portfolio Stats
export function usePortfolioStats(wallet: string | null) {
  const [data, setData] = useState<api.PortfolioStatsData | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!wallet) { setData(null); return; }
    setLoading(true);
    api.getPortfolioStats(wallet)
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [wallet]);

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

export function useDividendCalendar(mints: string[]) {
  const [rounds, setRounds] = useState<api.CalendarRound[]>([]);
  const [loading, setLoading] = useState(false);
  const mintsKey = mints.join(",");

  useEffect(() => {
    if (!mintsKey) { setRounds([]); return; }
    setLoading(true);
    api.getDividendCalendar(mintsKey.split(","))
      .then((res) => setRounds(res.rounds))
      .catch(() => setRounds([]))
      .finally(() => setLoading(false));
  }, [mintsKey]);

  return { rounds, loading };
}

export function useLeaderboard(tab: "creators" | "investors", period: string) {
  const [creators, setCreators] = useState<api.LeaderboardCreator[]>([]);
  const [investors, setInvestors] = useState<api.LeaderboardInvestor[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    if (tab === "creators") {
      api.getLeaderboardCreators(period)
        .then((res) => setCreators(res.creators))
        .catch(() => setCreators([]))
        .finally(() => setLoading(false));
    } else {
      api.getLeaderboardInvestors(period)
        .then((res) => setInvestors(res.investors))
        .catch(() => setInvestors([]))
        .finally(() => setLoading(false));
    }
  }, [tab, period]);

  return { creators, investors, loading };
}

interface CreatorEarnings {
  presaleSolRaised: number;
  ipoEarnedSol: number;
  tradingFeesEarned: number;
  totalEarnedSol: number;
}

export function useCreatorEarnings(creatorExists: boolean) {
  const { connected } = useWallet();
  const [data, setData] = useState<CreatorEarnings | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!connected || !creatorExists) { setData(null); return; }
    setLoading(true);
    api.fetchAPI<CreatorEarnings>("/api/creators/earnings")
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [connected, creatorExists]);

  return { data, loading };
}
