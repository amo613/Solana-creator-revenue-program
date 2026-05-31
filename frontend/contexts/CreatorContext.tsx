"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import * as api from "@/lib/api";

interface CreatorContextValue {
  creatorMe: api.Creator | null;
  loading: boolean;
  refetch: () => Promise<void>;
}

const CreatorContext = createContext<CreatorContextValue>({
  creatorMe: null,
  loading: true,
  refetch: async () => {},
});

const CACHE_KEY_PREFIX = "klout_creator_me";

function readCache(pk: import("@solana/web3.js").PublicKey): api.Creator | null {
  try {
    const raw = typeof window !== "undefined"
      ? sessionStorage.getItem(`${CACHE_KEY_PREFIX}_${pk.toBase58()}`)
      : null;
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function writeCache(pk: import("@solana/web3.js").PublicKey, creator: api.Creator | null) {
  try {
    const key = `${CACHE_KEY_PREFIX}_${pk.toBase58()}`;
    if (creator) sessionStorage.setItem(key, JSON.stringify(creator));
    else sessionStorage.removeItem(key);
  } catch { /* ignore */ }
}

export function CreatorProvider({ children }: { children: ReactNode }) {
  const { publicKey, connected } = useWallet();
  const [creatorMe, setCreatorMe] = useState<api.Creator | null>(null);
  const [loading, setLoading] = useState(false);

  const refetch = useCallback(async () => {
    if (!connected || !publicKey) {
      setCreatorMe(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const creator = await api.getCreatorMe(); // 404 → null (real "no creator"); 401 → throws
      setCreatorMe(creator);
      writeCache(publicKey, creator);
    } catch {
      // Not authenticated yet (401) or a network blip — keep the cached value, DON'T
      // wipe to null. The klout:auth-changed listener below re-runs this once the
      // backend JWT lands, so the creator data appears without a page reload.
    } finally {
      setLoading(false);
    }
  }, [connected, publicKey]);

  useEffect(() => {
    if (!connected || !publicKey) {
      setCreatorMe(null);
      setLoading(false);
      return;
    }
    // Hydrate from wallet-scoped cache for instant nav, then refresh in background
    const cached = readCache(publicKey);
    if (cached) setCreatorMe(cached);
    refetch();
  }, [connected, publicKey, refetch]);

  // The backend JWT is issued by the signature challenge, which completes AFTER the
  // wallet connects — so the connect-time refetch above can 401. useAuth dispatches
  // "klout:auth-changed" whenever the session changes; re-fetch then so the creator
  // dashboard/nav reflect reality without needing a page reload.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onAuthChanged = () => { refetch(); };
    window.addEventListener("klout:auth-changed", onAuthChanged);
    return () => window.removeEventListener("klout:auth-changed", onAuthChanged);
  }, [refetch]);

  return (
    <CreatorContext.Provider value={{ creatorMe, loading, refetch }}>
      {children}
    </CreatorContext.Provider>
  );
}

export function useCreatorContext() {
  return useContext(CreatorContext);
}
