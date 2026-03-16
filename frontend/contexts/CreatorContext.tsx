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

export function CreatorProvider({ children }: { children: ReactNode }) {
  const { publicKey, connected } = useWallet();
  const [creatorMe, setCreatorMe] = useState<api.Creator | null>(null);
  const [loading, setLoading] = useState(true);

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
    } catch {
      setCreatorMe(null);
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
