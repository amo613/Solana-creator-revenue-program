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
      const creator = await api.getCreatorMe();
      setCreatorMe(creator);
      writeCache(publicKey, creator);
    } catch {
      // keep cached value on network error so nav stays visible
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

  return (
    <CreatorContext.Provider value={{ creatorMe, loading, refetch }}>
      {children}
    </CreatorContext.Provider>
  );
}

export function useCreatorContext() {
  return useContext(CreatorContext);
}
