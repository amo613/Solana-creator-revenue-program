"use client";

import { useState, useRef, useEffect } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatSOL, formatShares } from "@/lib/format";
import { solscanTxUrl } from "@/lib/explorer";
import type { Creator } from "@/lib/api";

const SLIPPAGE_PRESETS = [50, 100, 300, 500] as const; // 0.5%, 1%, 3%, 5%

function SlippageSettings({
  slippageBps,
  onChange,
}: {
  slippageBps: number | null;
  onChange: (bps: number | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [customValue, setCustomValue] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const isMax = slippageBps === null;
  const displayLabel = isMax
    ? "Max"
    : `${(slippageBps / 100).toFixed(slippageBps % 100 === 0 ? 0 : 1)}%`;

  const isCustom =
    !isMax && !SLIPPAGE_PRESETS.includes(slippageBps as any);

  function applyCustom() {
    const parsed = parseFloat(customValue);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 50) return;
    onChange(Math.round(parsed * 100));
    setOpen(false);
  }

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 text-xs text-white/50 hover:text-white/80 transition px-2 py-1 rounded bg-white/5 hover:bg-white/10"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="w-3.5 h-3.5"
        >
          <path
            fillRule="evenodd"
            d="M7.84 1.804A1 1 0 018.82 1h2.36a1 1 0 01.98.804l.331 1.652a6.993 6.993 0 011.929 1.115l1.598-.54a1 1 0 011.186.447l1.18 2.044a1 1 0 01-.205 1.251l-1.267 1.113a7.047 7.047 0 010 2.228l1.267 1.113a1 1 0 01.206 1.25l-1.18 2.045a1 1 0 01-1.187.447l-1.598-.54a6.993 6.993 0 01-1.929 1.115l-.33 1.652a1 1 0 01-.98.804H8.82a1 1 0 01-.98-.804l-.331-1.652a6.993 6.993 0 01-1.929-1.115l-1.598.54a1 1 0 01-1.186-.447l-1.18-2.044a1 1 0 01.205-1.251l1.267-1.114a7.05 7.05 0 010-2.227L1.821 7.773a1 1 0 01-.206-1.25l1.18-2.045a1 1 0 011.187-.447l1.598.54A6.993 6.993 0 017.51 3.456l.33-1.652zM10 13a3 3 0 100-6 3 3 0 000 6z"
            clipRule="evenodd"
          />
        </svg>
        Slippage: {displayLabel}
        {isMax && (
          <span className="text-yellow-400 text-[10px]">!</span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 z-50 w-56 rounded-xl shadow-xl p-3 space-y-3" style={{ background: "rgba(8,8,20,0.98)", border: "1px solid rgba(255,255,255,0.1)", backdropFilter: "blur(16px)" }}>
          <div className="text-xs text-white/60 font-medium">
            Slippage Tolerance
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {SLIPPAGE_PRESETS.map((bps) => (
              <button
                key={bps}
                type="button"
                onClick={() => {
                  onChange(bps);
                  setCustomValue("");
                  setOpen(false);
                }}
                className={`text-xs py-1.5 rounded-lg transition font-medium ${slippageBps === bps
                  ? "text-black font-bold"
                  : "bg-white/6 text-white/60 hover:bg-white/12"
                  }`}
                style={slippageBps === bps ? { background: "linear-gradient(135deg,#00f2ff,#8B5CF6)", boxShadow: "0 0 10px rgba(0,242,255,0.3)" } : {}}
              >
                {(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%
              </button>
            ))}
          </div>

          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <input
                type="number"
                value={customValue}
                onChange={(e) => setCustomValue(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && applyCustom()}
                placeholder="Custom"
                step="0.1"
                min="0.1"
                max="50"
                className={`w-full text-xs px-2 py-1.5 rounded-lg text-white placeholder:text-white/30 outline-none transition-all ${isCustom
                  ? "border-neon-purple"
                  : "border-white/10"
                  }`}
              style={{ background: "rgba(255,255,255,0.05)", border: isCustom ? "1px solid rgba(139,92,246,0.5)" : "1px solid rgba(255,255,255,0.1)" }}
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-white/40">
                %
              </span>
            </div>
            <button
              type="button"
              onClick={applyCustom}
              disabled={
                !customValue ||
                !(parseFloat(customValue) > 0 && parseFloat(customValue) <= 50)
              }
              className="text-xs px-2 py-1.5 rounded bg-white/10 text-white/70 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed transition"
            >
              Set
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onChange(null);
              setCustomValue("");
              setOpen(false);
            }}
            className={`w-full text-xs py-1.5 rounded-lg font-medium transition ${isMax
              ? "text-yellow-400 border border-yellow-500/30"
              : "text-white/60 hover:text-white/90"
              }`}
            style={isMax ? { background: "rgba(234,179,8,0.12)" } : { background: "rgba(255,255,255,0.05)" }}
          >
            Max (no limit)
          </button>

          {isMax && (
            <p className="text-[10px] text-yellow-400/70 leading-tight">
              No slippage protection. The transaction will use whatever price is
              available, regardless of price impact.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export interface TradingPanelProps {
  creator: Creator;
  ipoAmount: string;
  setIpoAmount: (v: string) => void;
  ipoBuying: boolean;
  ipoError: string | null;
  ipoSuccessSig: string | null;
  ammBuyAmount: string;
  setAmmBuyAmount: (v: string) => void;
  ammSellAmount: string;
  setAmmSellAmount: (v: string) => void;
  ammError: string | null;
  ammSig: string | null;
  ammLoading: "buy" | "sell" | null;
  userSellBalanceShares: number | null;
  maxLoading: boolean;
  onIpoBuy: () => void;
  onAmmBuy: () => void;
  onAmmSell: () => void;
  onMaxSell: () => void;
  ammErrorRef: React.RefObject<HTMLDivElement>;
  slippageBps: number | null;
  onSlippageChange: (bps: number | null) => void;
}

export default function TradingPanel({
  creator,
  ipoAmount,
  setIpoAmount,
  ipoBuying,
  ipoError,
  ipoSuccessSig,
  ammBuyAmount,
  setAmmBuyAmount,
  ammSellAmount,
  setAmmSellAmount,
  ammError,
  ammSig,
  ammLoading,
  userSellBalanceShares,
  maxLoading,
  onIpoBuy,
  onAmmBuy,
  onAmmSell,
  onMaxSell,
  ammErrorRef,
  slippageBps,
  onSlippageChange,
}: TradingPanelProps) {
  const wallet = useWallet();

  return (
    <div className="glass-panel rounded-2xl flex flex-col h-full overflow-hidden">
      {/* Terminal-style header */}
      <div className="px-6 py-4 border-b border-white/5" style={{ background: "rgba(0,0,0,0.2)" }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="w-1.5 h-4 rounded-full"
              style={{
                background: creator.status === "IPO_ACTIVE" ? "#00ff88" : "#8B5CF6",
                boxShadow: `0 0 8px ${creator.status === "IPO_ACTIVE" ? "#00ff88" : "#8B5CF6"}`,
              }}
            />
            <h2 className="font-bold text-base text-white tracking-tight">
              {creator.status === "IPO_ACTIVE" ? "IPO — Fixed Price" : "Trade"}
            </h2>
          </div>
          <span className="text-[10px] font-mono text-white/30 uppercase tracking-widest">
            {creator.handle ? `$${creator.handle.toUpperCase().slice(0, 6)}` : "TOKEN"}
          </span>
        </div>
      </div>

      <div className="p-6 flex flex-col flex-1">

      {creator.status === "IPO_ACTIVE" && (
        <div className="space-y-4">
          <div
            className="rounded-lg p-3 text-sm font-semibold text-center"
            style={{ background: "rgba(0,255,136,0.08)", border: "1px solid rgba(0,255,136,0.25)", color: "#00ff88" }}
          >
            IPO Active — Fixed Price Sale
          </div>
          {creator.ipoPricePerShareLamports && (
            <div className="text-center py-3">
              <div className="text-3xl font-bold font-mono text-neon-cyan" style={{ textShadow: "0 0 20px rgba(0,242,255,0.4)" }}>
                {formatSOL(creator.ipoPricePerShareLamports)}
              </div>
              <div className="text-sm text-white/40">SOL per share</div>
            </div>
          )}
          {!wallet.connected && (
            <p className="text-white/50 text-sm text-center">Connect wallet to buy</p>
          )}
          {wallet.connected && (
            <>
              <div>
                <label className="text-sm text-white/50 mb-1 block">
                  Amount (shares)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="100000"
                  className="input"
                  value={ipoAmount}
                  onChange={(e) => setIpoAmount(e.target.value)}
                />
              </div>
              {(() => {
                const numShares = parseInt(ipoAmount, 10) || 0;
                const pricePerShare = creator.ipoPricePerShareLamports
                  ? Number(creator.ipoPricePerShareLamports)
                  : 0;
                const subtotal = numShares * pricePerShare;
                if (numShares <= 0 || subtotal <= 0) return null;
                const feeLamports = Math.floor(subtotal * 0.01);
                const totalLamports = subtotal + feeLamports;
                return (
                  <div
                    className="rounded-xl p-3 space-y-1 text-sm"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}
                  >
                    <div className="flex justify-between text-white/70">
                      <span>Subtotal</span>
                      <span>{formatSOL(subtotal)} SOL</span>
                    </div>
                    <div className="flex justify-between text-white/70">
                      <span>Platform fee (1%)</span>
                      <span>{formatSOL(feeLamports)} SOL</span>
                    </div>
                    <div className="flex justify-between font-semibold border-t border-white/10 pt-2">
                      <span>You pay</span>
                      <span>{formatSOL(totalLamports)} SOL</span>
                    </div>
                    <p className="text-xs text-white/40">+ network gas (paid by you at transaction time)</p>
                  </div>
                );
              })()}
              {ipoError && (
                <div className="p-3 rounded-xl text-sm" style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)", color: "#f87171" }}>
                  {ipoError}
                </div>
              )}
              {ipoSuccessSig && (
                <div className="p-3 rounded-xl text-sm" style={{ background: "rgba(0,255,136,0.07)", border: "1px solid rgba(0,255,136,0.25)", color: "#00ff88" }}>
                  Sent!{" "}
                  <a
                    href={solscanTxUrl(ipoSuccessSig)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    View on Solscan
                  </a>
                </div>
              )}
              <button
                type="button"
                disabled={!(parseInt(ipoAmount, 10) > 0) || ipoBuying}
                onClick={onIpoBuy}
                className="btn-primary w-full active:scale-[0.94] active:transition-none"
              >
                {ipoBuying ? "Processing..." : "Buy Shares"}
              </button>
              <p className="text-xs text-white/40 text-center">
                1% platform fee + network gas (you pay)
              </p>
            </>
          )}
        </div>
      )}

      {creator.status === "LISTED" && creator.tokenMint && (
        <div className="space-y-4">
          {creator.raydiumPoolId && (
            <a
              href={`https://raydium.io/swap/?inputMint=sol&outputMint=${creator.tokenMint}${process.env.NEXT_PUBLIC_SOLANA_CLUSTER && process.env.NEXT_PUBLIC_SOLANA_CLUSTER !== "mainnet-beta" ? `&cluster=${process.env.NEXT_PUBLIC_SOLANA_CLUSTER}` : ""}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-lg bg-[#00c853]/20 border border-[#00c853]/40 text-[#00c853] font-medium hover:bg-[#00c853]/30 transition"
            >
              Trade on Raydium (recommended for Devnet)
            </a>
          )}
          <div className="flex items-center justify-between">
            <div className="bg-white/5 rounded-lg p-3 text-sm text-white/70 flex-1 mr-2">
              {creator.raydiumPoolId
                ? "Buy and sell directly via the Raydium pool."
                : "Swap via Jupiter when the pool is linked."}
            </div>
            <SlippageSettings
              slippageBps={slippageBps}
              onChange={onSlippageChange}
            />
          </div>
          {!wallet.connected ? (
            <div className="text-center py-8">
              <p className="text-white/40 mb-4">
                Connect your wallet to trade this creator token.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Neon Buy Block */}
                <div className="bg-[#00c853]/5 border border-[#00c853]/25 hover:border-[#00c853]/50 rounded-xl p-5 flex flex-col space-y-4 shadow-[0_0_20px_rgba(0,200,83,0.06)] transition-all" style={{ background: "rgba(0,200,83,0.04)" }}>
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-white text-base">Buy</h3>
                    <span className="text-xs text-[#00c853] font-medium bg-[#00c853]/10 px-2 py-1 rounded">Pay SOL</span>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="decimal"
                      pattern="[0-9]*\.?[0-9]*"
                      value={ammBuyAmount}
                      onChange={(e) => setAmmBuyAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-black/40 border border-[#00c853]/30 rounded-lg pl-3 pr-12 py-3 text-lg font-mono text-white focus:outline-none focus:border-[#00c853] focus:ring-1 focus:ring-[#00c853]/50 transition-all text-ellipsis"
                      min="0"
                      step="any"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-white/50 font-bold">SOL</span>
                  </div>
                  <div className="mt-auto pt-2">
                    <button
                      type="button"
                      disabled={ammLoading === "buy" || !(parseFloat(ammBuyAmount) > 0)}
                      onClick={onAmmBuy}
                      className="w-full bg-[#00c853] hover:bg-[#00e676] text-black font-bold py-3 rounded-lg shadow-[0_0_15px_rgba(0,200,83,0.4)] disabled:opacity-50 disabled:shadow-none transition-all active:scale-[0.94] active:transition-none"
                    >
                      {ammLoading === "buy" ? "Processing..." : "Buy Shares"}
                    </button>
                  </div>
                </div>

                {/* Neon Sell Block */}
                <div className="bg-red-500/5 border border-red-500/25 hover:border-red-500/50 rounded-xl p-5 flex flex-col space-y-4 shadow-[0_0_20px_rgba(239,68,68,0.06)] transition-all" style={{ background: "rgba(239,68,68,0.04)" }}>
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-white text-base">Sell</h3>
                    <span className="text-xs text-red-500 font-medium bg-red-500/10 px-2 py-1 rounded">Get SOL</span>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={ammSellAmount}
                      onChange={(e) => setAmmSellAmount(e.target.value)}
                      placeholder="0"
                      className="w-full bg-black/40 border border-red-500/30 rounded-lg pl-3 pr-[3.5rem] py-3 text-lg font-mono text-white focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500/50 transition-all min-w-0 text-ellipsis"
                      min="1"
                      step="any"
                    />
                    <button
                      type="button"
                      disabled={ammLoading === "sell" || maxLoading}
                      onClick={onMaxSell}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] uppercase font-bold text-red-400 bg-red-500/10 hover:bg-red-500/20 px-2 py-1 rounded transition-colors"
                    >
                      {maxLoading ? "..." : "Max"}
                    </button>
                  </div>
                  <div className="mt-auto pt-2">
                    <button
                      type="button"
                      disabled={
                        ammLoading === "sell" ||
                        !(Math.floor(parseFloat(ammSellAmount) || 0) > 0)
                      }
                      onClick={onAmmSell}
                      className="w-full bg-red-500 hover:bg-red-400 text-white font-bold py-3 rounded-lg shadow-[0_0_15px_rgba(239,68,68,0.4)] disabled:opacity-50 disabled:shadow-none transition-all active:scale-[0.94] active:transition-none"
                    >
                      {ammLoading === "sell" ? "Processing..." : "Sell Shares"}
                    </button>
                    {userSellBalanceShares != null && userSellBalanceShares > 0 && (
                      <p className="text-xs text-center text-white/40 mt-3">
                        Balance: <span className="text-white/70 font-mono">{formatShares(userSellBalanceShares)}</span>
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {ammError && (
                <div
                  ref={ammErrorRef}
                  className="p-3 rounded-xl text-sm"
                  style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.25)", color: "#f87171" }}
                >
                  {ammError}
                </div>
              )}
              {ammSig && (
                <div className="p-3 rounded-xl text-sm" style={{ background: "rgba(0,255,136,0.07)", border: "1px solid rgba(0,255,136,0.25)", color: "#00ff88" }}>
                  Trade sent!{" "}
                  <a
                    href={solscanTxUrl(ammSig)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    View on Solscan
                  </a>
                </div>
              )}

              {creator.raydiumPoolId && (
                <p className="text-xs text-white/40 text-center">
                  Pool:{" "}
                  <a
                    href={`https://raydium.io/pools/${creator.raydiumPoolId}${process.env.NEXT_PUBLIC_SOLANA_CLUSTER && process.env.NEXT_PUBLIC_SOLANA_CLUSTER !== "mainnet-beta" ? `?cluster=${process.env.NEXT_PUBLIC_SOLANA_CLUSTER}` : ""}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    view on Raydium
                  </a>
                </p>
              )}
            </>
          )}
        </div>
      )}

      {creator.status !== "IPO_ACTIVE" && creator.status !== "LISTED" && (
        <p className="text-white/40 text-sm text-center py-6">
          Trading not available yet
        </p>
      )}

      {/* Token stats footer */}
      <div className="mt-auto pt-4 border-t border-white/5">
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "Supply", value: "1B" },
            { label: "Offered", value: creator.offeredPct != null ? `${creator.offeredPct}%` : "—" },
            { label: "Fee", value: "1%" },
          ].map(({ label, value }) => (
            <div
              key={label}
              className="text-center rounded-lg py-2"
              style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.05)" }}
            >
              <div className="text-[9px] font-bold uppercase tracking-widest text-white/25 mb-0.5">{label}</div>
              <div className="text-sm font-mono text-white/70 font-semibold">{value}</div>
            </div>
          ))}
        </div>
      </div>

      </div>
    </div>
  );
}
