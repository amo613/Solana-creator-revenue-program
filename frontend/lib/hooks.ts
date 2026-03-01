"use client";

import { useState, useEffect, useCallback } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import * as api from "./api";

export function useAuth() {
  const { publicKey, signMessage, connected } = useWallet();
  const [authenticated, setAuthenticated] = useState(false);
  const [loading, setLoading] = useState(false);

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

  const [error, setError] = useState<string | null>(null);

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

export function useCreators(page = 1) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    api
      .getCreators(page)
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [page]);

  return { data, loading, error };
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
  const { authenticated } = useAuth();
  const [data, setData] = useState<api.Creator | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    if (!authenticated) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const creator = await api.getCreatorMe();
      setData(creator);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated) {
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }
    refetch();
  }, [authenticated, refetch]);

  return { data, loading, error, refetch };
}

export function usePrice(mint: string | null) {
  const [price, setPrice] = useState<any>(null);

  useEffect(() => {
    if (!mint) {
      setPrice(null);
      return;
    }
    let cancelled = false;
    const apply = (p: any) => {
      if (!cancelled) setPrice(p);
    };
    api.getPrice(mint).then(apply).catch((e) => { if (!cancelled) console.error(e); });

    const interval = setInterval(() => {
      api.getPrice(mint).then(apply).catch((e) => { if (!cancelled) console.error(e); });
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [mint]);

  return price;
}

export function useHolders(mint: string | null) {
  const [data, setData] = useState<any>(null);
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

export function useTradeHistory(mint: string | null) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!mint) {
      setLoading(false);
      setData(null);
      return;
    }

    let cancelled = false;

    const fetchHistory = () => {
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

export function useTradingStats(mint: string | null) {
  const [data, setData] = useState<any>(null);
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

export function useDividends(creatorId: string | null) {
  const [data, setData] = useState<any>(null);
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
