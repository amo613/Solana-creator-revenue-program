// frontend/lib/useAgencyMe.ts
"use client";

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { getAgencyMe, getMyAgencyLinks, Agency } from "./agency";

const CACHE_KEY_PREFIX = "klout_agency_me";

function readCache(pk: import("@solana/web3.js").PublicKey): Agency | null {
  try {
    const raw = typeof window !== "undefined"
      ? sessionStorage.getItem(`${CACHE_KEY_PREFIX}_${pk.toBase58()}`)
      : null;
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function writeCache(pk: import("@solana/web3.js").PublicKey, agency: Agency | null) {
  try {
    const key = `${CACHE_KEY_PREFIX}_${pk.toBase58()}`;
    if (agency) sessionStorage.setItem(key, JSON.stringify(agency));
    else sessionStorage.removeItem(key);
  } catch { /* ignore */ }
}

/**
 * Self-contained agency-role probe. Same semantics as useCreatorMe (sessionStorage
 * cache + refetch on klout:auth-changed) but NO provider — agency is read only by
 * the two nav components + the agency pages.
 */
export function useAgencyMe() {
  const { publicKey, connected } = useWallet();
  const [data, setData] = useState<Agency | null>(null);
  const [loading, setLoading] = useState(false);

  const refetch = useCallback(async () => {
    if (!connected || !publicKey) { setData(null); setLoading(false); return; }
    setLoading(true);
    try {
      const agency = await getAgencyMe();   // 404 → null; 401 → throws
      setData(agency);
      writeCache(publicKey, agency);
    } catch {
      // Not authed yet (401) or a blip — keep cached value; klout:auth-changed re-runs.
    } finally {
      setLoading(false);
    }
  }, [connected, publicKey]);

  useEffect(() => {
    if (!connected || !publicKey) { setData(null); setLoading(false); return; }
    const cached = readCache(publicKey);
    if (cached) setData(cached);
    refetch();
  }, [connected, publicKey, refetch]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onAuthChanged = () => { refetch(); };
    window.addEventListener("klout:auth-changed", onAuthChanged);
    return () => window.removeEventListener("klout:auth-changed", onAuthChanged);
  }, [refetch]);

  return { data, loading, refetch };
}

/**
 * Count of PENDING agency invites awaiting the creator's Accept/Decline — for a nav badge on
 * "My Deals" (the only surface where they can be answered). Cheap DB read; re-runs on auth change.
 */
export function usePendingAgencyInviteCount(): number {
  const { connected, publicKey } = useWallet();
  const [count, setCount] = useState(0);

  const refetch = useCallback(async () => {
    if (!connected || !publicKey) { setCount(0); return; }
    try {
      const { links } = await getMyAgencyLinks();
      setCount(links.filter((l) => l.status === "PENDING").length);
    } catch { /* not authed yet / blip — keep the prior count */ }
  }, [connected, publicKey]);

  useEffect(() => { refetch(); }, [refetch]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    // Re-read on auth change AND when a creator accepts/declines an invite (nav stays mounted, so
    // the badge would otherwise go stale until a hard reload). my-deals dispatches the latter.
    const onChanged = () => { refetch(); };
    window.addEventListener("klout:auth-changed", onChanged);
    window.addEventListener("klout:agency-invites-changed", onChanged);
    return () => {
      window.removeEventListener("klout:auth-changed", onChanged);
      window.removeEventListener("klout:agency-invites-changed", onChanged);
    };
  }, [refetch]);

  return count;
}
