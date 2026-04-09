"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useSearch } from "@/lib/hooks";
import { shortenAddress } from "@/lib/format";

/** Simple check: 32-44 chars, Base58 alphabet */
function looksLikeWallet(s: string): boolean {
  return s.length >= 32 && s.length <= 44 && /^[1-9A-HJ-NP-Za-km-z]+$/.test(s);
}

export default function SearchField() {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const { results, loading } = useSearch(query);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  // Close on click outside
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Close on Escape
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        inputRef.current?.blur();
      }
    }
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  const hasResults = results.length > 0;
  const isWallet = looksLikeWallet(query.trim());
  const showDropdown = open && (hasResults || isWallet || (loading && query.length >= 2));

  function handleSelect() {
    setOpen(false);
    setQuery("");
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-white/25 pointer-events-none">
          search
        </span>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          placeholder="Search creators..."
          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-white/[0.04] border border-white/[0.06] text-white/80 placeholder:text-white/20 focus:outline-none focus:border-neon-cyan/30 focus:bg-white/[0.06] transition"
        />
      </div>

      {showDropdown && (
        <div
          className="absolute top-full left-0 right-0 mt-1.5 rounded-xl overflow-hidden z-50 shadow-2xl"
          style={{ background: "rgba(8,8,20,0.98)", border: "1px solid rgba(0,242,255,0.12)", backdropFilter: "blur(20px)" }}
        >
          {loading && results.length === 0 && (
            <div className="px-4 py-3 text-xs text-white/30">Searching...</div>
          )}

          {/* Creator results */}
          {results.map((c) => (
            <Link
              key={c.handle}
              href={`/creators/${c.handle}`}
              onClick={handleSelect}
              className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.04] transition-colors"
            >
              {c.avatarUrl ? (
                <Image src={c.avatarUrl} alt="" width={28} height={28} className="w-7 h-7 rounded-full object-cover flex-shrink-0" unoptimized />
              ) : (
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-neon-purple/30 to-neon-cyan/30 flex-shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <div className="text-sm text-white/90 font-medium truncate">{c.displayName}</div>
                <div className="text-[10px] text-white/30 font-mono">@{c.handle}</div>
              </div>
              <span
                className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                style={{
                  background: c.status === "LISTED" ? "rgba(0,255,136,0.1)" : "rgba(139,92,246,0.15)",
                  color: c.status === "LISTED" ? "#00ff88" : "#8B5CF6",
                }}
              >
                {c.status === "IPO_ACTIVE" ? "IPO" : "Listed"}
              </span>
            </Link>
          ))}

          {/* Wallet address link */}
          {isWallet && (
            <Link
              href={`/user/${query.trim()}`}
              onClick={handleSelect}
              className="flex items-center gap-3 px-4 py-2.5 hover:bg-white/[0.04] transition-colors border-t border-white/[0.04]"
            >
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-neon-blue/30 to-neon-purple/30 flex-shrink-0 flex items-center justify-center">
                <span className="material-symbols-outlined text-[14px] text-white/40">person</span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm text-white/70 font-mono truncate">{shortenAddress(query.trim(), 6)}</div>
                <div className="text-[10px] text-white/25">View investor profile</div>
              </div>
              <span className="material-symbols-outlined text-[16px] text-white/20">arrow_forward</span>
            </Link>
          )}

          {/* No results */}
          {!loading && !hasResults && !isWallet && query.length >= 2 && (
            <div className="px-4 py-3 text-xs text-white/25 text-center">No creators found</div>
          )}
        </div>
      )}
    </div>
  );
}
