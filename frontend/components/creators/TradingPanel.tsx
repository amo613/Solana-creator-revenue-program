"use client";

import { useState, useRef, useEffect } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { formatShares } from "@/lib/format";
import { solscanTxUrl } from "@/lib/explorer";
import type { Creator } from "@/lib/api";

const SLIPPAGE_PRESETS = [50, 100, 300, 500] as const;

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
    function onOutside(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [open]);

  const isMax = slippageBps === null;
  const displayLabel = isMax ? "Max" : `${(slippageBps / 100).toFixed(slippageBps % 100 === 0 ? 0 : 1)}%`;
  const isCustom = !isMax && !SLIPPAGE_PRESETS.includes(slippageBps as any);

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
        className="flex items-center gap-1 font-mono text-[10px] px-2 py-1 rounded transition"
        style={{ background: "var(--bg-3)", color: "var(--ink-3)" }}
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3">
          <path fillRule="evenodd" d="M7.84 1.804A1 1 0 018.82 1h2.36a1 1 0 01.98.804l.331 1.652a6.993 6.993 0 011.929 1.115l1.598-.54a1 1 0 011.186.447l1.18 2.044a1 1 0 01-.205 1.251l-1.267 1.113a7.047 7.047 0 010 2.228l1.267 1.113a1 1 0 01.206 1.25l-1.18 2.045a1 1 0 01-1.187.447l-1.598-.54a6.993 6.993 0 01-1.929 1.115l-.33 1.652a1 1 0 01-.98.804H8.82a1 1 0 01-.98-.804l-.331-1.652a6.993 6.993 0 01-1.929-1.115l-1.598.54a1 1 0 01-1.186-.447l-1.18-2.044a1 1 0 01.205-1.251l1.267-1.114a7.05 7.05 0 010-2.227L1.821 7.773a1 1 0 01-.206-1.25l1.18-2.045a1 1 0 011.187-.447l1.598.54A6.993 6.993 0 017.51 3.456l.33-1.652zM10 13a3 3 0 100-6 3 3 0 000 6z" clipRule="evenodd" />
        </svg>
        {displayLabel}
        {isMax && <span style={{ color: "#ffb547" }}>!</span>}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 z-50 w-52 rounded-xl p-3 space-y-2.5"
          style={{ background: "var(--bg-0)", border: "1px solid rgba(255,255,255,0.1)", backdropFilter: "blur(16px)" }}>
          <div className="font-mono text-[10px] uppercase tracking-widest" style={{ color: "var(--ink-3)" }}>Slippage</div>
          <div className="grid grid-cols-4 gap-1">
            {SLIPPAGE_PRESETS.map((bps) => (
              <button key={bps} type="button"
                onClick={() => { onChange(bps); setCustomValue(""); setOpen(false); }}
                className="font-mono text-[11px] py-1.5 rounded transition"
                style={slippageBps === bps
                  ? { background: "rgba(210,255,58,0.15)", border: "1px solid rgba(210,255,58,0.4)", color: "var(--lime)" }
                  : { background: "var(--bg-3)", border: "1px solid transparent", color: "var(--ink-2)" }}
              >
                {(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}%
              </button>
            ))}
          </div>
          <div className="flex gap-1.5">
            <input type="number" value={customValue}
              onChange={(e) => setCustomValue(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyCustom()}
              placeholder="Custom %" step="0.1" min="0.1" max="50"
              className="flex-1 font-mono text-[11px] px-2 py-1.5 rounded outline-none"
              style={{ background: "var(--bg-3)", border: isCustom ? "1px solid rgba(210,255,58,0.4)" : "1px solid rgba(255,255,255,0.08)", color: "var(--ink-0)" }}
            />
            <button type="button" onClick={applyCustom}
              disabled={!customValue || !(parseFloat(customValue) > 0 && parseFloat(customValue) <= 50)}
              className="font-mono text-[11px] px-2 py-1.5 rounded disabled:opacity-30 transition"
              style={{ background: "var(--bg-3)", color: "var(--ink-2)" }}>
              Set
            </button>
          </div>
          <button type="button" onClick={() => { onChange(null); setCustomValue(""); setOpen(false); }}
            className="w-full font-mono text-[11px] py-1.5 rounded transition"
            style={isMax
              ? { background: "rgba(234,179,8,0.12)", border: "1px solid rgba(234,179,8,0.3)", color: "#fbbf24" }
              : { background: "var(--bg-3)", color: "var(--ink-3)" }}>
            Max (no limit)
          </button>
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
  price?: { pricePerToken: string } | null;
  solUsdPrice?: number | null;
}

export default function TradingPanel({
  creator,
  ipoAmount, setIpoAmount, ipoBuying, ipoError, ipoSuccessSig,
  ammBuyAmount, setAmmBuyAmount,
  ammSellAmount, setAmmSellAmount,
  ammError, ammSig, ammLoading,
  userSellBalanceShares, maxLoading,
  onIpoBuy, onAmmBuy, onAmmSell, onMaxSell,
  ammErrorRef, slippageBps, onSlippageChange,
  price, solUsdPrice,
}: TradingPanelProps) {
  const wallet = useWallet();
  const [side, setSide] = useState<"buy" | "sell">("buy");

  const isBuy = side === "buy";
  const isIPO = creator.status === "IPO_ACTIVE";
  const isAMM = creator.status === "LISTED" && !!creator.tokenMint;
  const noTrading = !isIPO && !isAMM;

  const tokenSymbol = creator.handle
    ? `$${creator.handle.toUpperCase().slice(0, 8)}`
    : "TOKEN";

  const pricePerTokenSol = price?.pricePerToken
    ? Number(price.pricePerToken) / 1e9
    : creator.ipoPricePerShareLamports
    ? Number(creator.ipoPricePerShareLamports) / 1e9
    : null;

  const ammBuyPreview = (() => {
    if (!isAMM || !isBuy || !pricePerTokenSol || !ammBuyAmount) return null;
    const solIn = parseFloat(ammBuyAmount);
    if (!solIn || solIn <= 0) return null;
    const receive = solIn / pricePerTokenSol;
    const fee = solIn * 0.01;
    const usd = pricePerTokenSol * (solUsdPrice ?? 0);
    const priceDisplay = solUsdPrice && usd > 0
      ? usd >= 0.01 ? `$${usd.toFixed(4)}` : usd >= 0.0001 ? `$${usd.toFixed(6)}` : `$${usd.toFixed(9)}`
      : `${pricePerTokenSol.toFixed(9)} SOL`;
    return {
      receive: receive >= 1000
        ? receive.toLocaleString(undefined, { maximumFractionDigits: 0 })
        : receive.toFixed(4),
      price: priceDisplay,
      fee: `${fee.toFixed(5)} SOL`,
    };
  })();

  const ammSellPreview = (() => {
    if (!isAMM || isBuy || !pricePerTokenSol || !ammSellAmount) return null;
    const shares = parseFloat(ammSellAmount);
    if (!shares || shares <= 0) return null;
    const receiveGross = shares * pricePerTokenSol;
    const fee = receiveGross * 0.01;
    const receiveNet = receiveGross - fee;
    const usd = pricePerTokenSol * (solUsdPrice ?? 0);
    const priceDisplay = solUsdPrice && usd > 0
      ? usd >= 0.01 ? `$${usd.toFixed(4)}` : usd >= 0.0001 ? `$${usd.toFixed(6)}` : `$${usd.toFixed(9)}`
      : `${pricePerTokenSol.toFixed(9)} SOL`;
    return {
      receive: `${receiveNet.toFixed(5)} SOL`,
      price: priceDisplay,
      fee: `${fee.toFixed(5)} SOL`,
    };
  })();

  const ipoPreview = (() => {
    if (!isIPO || !creator.ipoPricePerShareLamports) return null;
    const numShares = parseInt(ipoAmount, 10) || 0;
    if (numShares <= 0) return null;
    const subtotal = numShares * Number(creator.ipoPricePerShareLamports);
    const fee = Math.floor(subtotal * 0.01);
    const total = subtotal + fee;
    return {
      receive: numShares.toLocaleString(),
      price: `${(Number(creator.ipoPricePerShareLamports) / 1e9).toFixed(8)} SOL`,
      fee: `${(fee / 1e9).toFixed(6)} SOL`,
      total: `${(total / 1e9).toFixed(6)} SOL`,
    };
  })();

  function applyPct(pct: number) {
    if (isBuy) {
      if (isIPO && creator.offeredShares) {
        setIpoAmount(String(Math.floor((pct / 100) * Number(creator.offeredShares))));
      }
    } else {
      if (userSellBalanceShares && userSellBalanceShares > 0) {
        setAmmSellAmount(String(Math.floor((pct / 100) * userSellBalanceShares)));
      }
    }
  }

  return (
    <div className="panel overflow-hidden">

      {/* ── Header ── */}
      <div
        className="flex items-center justify-between"
        style={{ padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.06)" }}
      >
        <span
          className="font-mono text-[11px] uppercase tracking-[0.08em]"
          style={{ color: "var(--ink-3)" }}
        >
          / Order
        </span>
        <div className="flex items-center gap-2">
          {isAMM && (
            <SlippageSettings slippageBps={slippageBps} onChange={onSlippageChange} />
          )}
          <span className="font-mono text-[11px]" style={{ color: "var(--ink-3)" }}>
            {isIPO ? "IPO · fixed price" : isAMM ? "AMM · 1% fee" : "—"}
          </span>
        </div>
      </div>

      {/* ── Buy / Sell buttons ── */}
      {(isIPO || isAMM) && (
        <div className="flex gap-1.5" style={{ padding: "14px 14px 0" }}>
          <button
            type="button"
            onClick={() => setSide("buy")}
            className="flex-1 py-2.5 rounded font-semibold text-[14px] transition-all"
            style={
              side === "buy"
                ? { background: "var(--up)", color: "#051a10" }
                : { background: "var(--bg-2)", color: "var(--ink-1)", border: "1px solid rgba(255,255,255,0.06)" }
            }
          >
            Buy
          </button>
          {isAMM && (
            <button
              type="button"
              onClick={() => setSide("sell")}
              className="flex-1 py-2.5 rounded font-semibold text-[14px] transition-all"
              style={
                side === "sell"
                  ? { background: "var(--down)", color: "#1a0508" }
                  : { background: "var(--bg-2)", color: "var(--ink-1)", border: "1px solid rgba(255,255,255,0.06)" }
              }
            >
              Sell
            </button>
          )}
        </div>
      )}


      {/* ── Main input area ── */}
      <div style={{ padding: "14px" }}>

        {/* Not connected */}
        {!wallet.connected && (
          <p
            className="text-center text-[12px] py-6 font-mono"
            style={{ color: "var(--ink-3)" }}
          >
            Connect wallet to trade
          </p>
        )}

        {/* ── IPO ── */}
        {isIPO && wallet.connected && (
          <div className="space-y-3">
            {creator.ipoPricePerShareLamports && (
              <div className="text-center py-2">
                <div
                  className="font-mono text-[10px] uppercase tracking-[0.08em] mb-1"
                  style={{ color: "var(--ink-3)" }}
                >
                  IPO Price
                </div>
                <div
                  className="font-mono tabular text-[22px] font-medium"
                  style={{ color: "var(--lime)" }}
                >
                  {(Number(creator.ipoPricePerShareLamports) / 1e9).toFixed(8)}
                </div>
                <div className="text-[11px] mt-0.5" style={{ color: "var(--ink-3)" }}>
                  SOL per share
                </div>
              </div>
            )}

            <div>
              <label
                className="font-mono text-[10px] uppercase tracking-[0.08em]"
                style={{ color: "var(--ink-3)" }}
              >
                Amount (shares)
              </label>
              <div
                className="flex items-center rounded mt-1.5 mb-2 px-3"
                style={{
                  background: "var(--bg-2)",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="0"
                  className="flex-1 bg-transparent border-none outline-none font-mono tabular py-2.5"
                  style={{ color: "var(--ink-0)", fontSize: 18, fontWeight: 500 }}
                  value={ipoAmount}
                  onChange={(e) => setIpoAmount(e.target.value)}
                />
                <span className="font-mono text-[11px]" style={{ color: "var(--ink-3)" }}>
                  SHARES
                </span>
              </div>
            </div>

            <div className="flex gap-1">
              {[25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyPct(pct)}
                  className="flex-1 text-center font-mono text-[10px] py-[5px] rounded transition"
                  style={{
                    background: "var(--bg-2)",
                    border: "1px solid rgba(255,255,255,0.06)",
                    color: "var(--ink-2)",
                    cursor: "pointer",
                  }}
                >
                  {pct === 100 ? "MAX" : `${pct}%`}
                </button>
              ))}
            </div>

            {ipoPreview && (
              <div
                className="pt-3 mt-1 space-y-0"
                style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}
              >
                {[
                  { k: "Receive", v: `${ipoPreview.receive} shares`, c: "var(--ink-0)" },
                  { k: "Price",   v: ipoPreview.price,               c: "var(--ink-1)" },
                  { k: "Fee",     v: ipoPreview.fee,                  c: "var(--ink-2)" },
                  { k: "You pay", v: ipoPreview.total,                c: "var(--lime)"  },
                ].map((r) => (
                  <div
                    key={r.k}
                    className="flex justify-between items-center py-[4px] font-mono text-[11px]"
                  >
                    <span style={{ color: "var(--ink-3)" }}>{r.k}</span>
                    <span className="tabular" style={{ color: r.c }}>{r.v}</span>
                  </div>
                ))}
              </div>
            )}

            {ipoError && (
              <div
                className="p-3 rounded text-[12px]"
                style={{
                  background: "rgba(255,90,106,0.08)",
                  border: "1px solid rgba(255,90,106,0.25)",
                  color: "var(--down)",
                }}
              >
                {ipoError}
              </div>
            )}
            {ipoSuccessSig && (
              <div
                className="p-3 rounded text-[12px]"
                style={{
                  background: "rgba(61,220,151,0.07)",
                  border: "1px solid rgba(61,220,151,0.25)",
                  color: "var(--up)",
                }}
              >
                Confirmed!{" "}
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
              className="w-full py-[14px] rounded font-semibold text-[14px] uppercase tracking-[0.05em] transition-all disabled:opacity-40"
              style={{ background: "var(--lime)", color: "var(--bg-0)", marginTop: 4 }}
            >
              {ipoBuying ? "Processing…" : `Buy ${tokenSymbol}`}
            </button>
          </div>
        )}

        {/* ── AMM Buy ── */}
        {isAMM && wallet.connected && isBuy && (
          <div className="space-y-3">
            <div>
              <label
                className="font-mono text-[10px] uppercase tracking-[0.08em]"
                style={{ color: "var(--ink-3)" }}
              >
                Amount (SOL)
              </label>
              <div
                className="flex items-center rounded mt-1.5 mb-2 px-3"
                style={{
                  background: "var(--bg-2)",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <input
                  type="text"
                  inputMode="decimal"
                  pattern="[0-9]*\.?[0-9]*"
                  placeholder="0.00"
                  className="flex-1 bg-transparent border-none outline-none font-mono tabular py-2.5"
                  style={{ color: "var(--ink-0)", fontSize: 18, fontWeight: 500 }}
                  value={ammBuyAmount}
                  onChange={(e) => setAmmBuyAmount(e.target.value)}
                />
                <span className="font-mono text-[11px]" style={{ color: "var(--ink-3)" }}>
                  SOL
                </span>
              </div>
            </div>

            <div className="flex gap-1">
              {[25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyPct(pct)}
                  className="flex-1 text-center font-mono text-[10px] py-[5px] rounded transition"
                  style={{
                    background: "var(--bg-2)",
                    border: "1px solid rgba(255,255,255,0.06)",
                    color: "var(--ink-2)",
                    cursor: "pointer",
                  }}
                >
                  {pct === 100 ? "MAX" : `${pct}%`}
                </button>
              ))}
            </div>

            {ammBuyPreview && (
              <div
                className="pt-3 mt-1 space-y-0"
                style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}
              >
                {[
                  { k: "Receive", v: `${ammBuyPreview.receive} ${tokenSymbol}`, c: "var(--ink-0)" },
                  { k: "Price",   v: ammBuyPreview.price,                        c: "var(--ink-1)" },
                  { k: "Fee",     v: ammBuyPreview.fee,                          c: "var(--ink-2)"},
                ].map((r) => (
                  <div
                    key={r.k}
                    className="flex justify-between items-center py-[4px] font-mono text-[11px]"
                  >
                    <span style={{ color: "var(--ink-3)" }}>{r.k}</span>
                    <span className="tabular" style={{ color: r.c }}>{r.v}</span>
                  </div>
                ))}
              </div>
            )}

            {creator.raydiumPoolId && (
              <a
                href={`https://raydium.io/swap/?inputMint=sol&outputMint=${creator.tokenMint}${process.env.NEXT_PUBLIC_SOLANA_CLUSTER && process.env.NEXT_PUBLIC_SOLANA_CLUSTER !== "mainnet-beta" ? `&cluster=${process.env.NEXT_PUBLIC_SOLANA_CLUSTER}` : ""}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-1.5 w-full py-2 rounded font-mono text-[11px] transition-all"
                style={{
                  background: "var(--bg-2)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  color: "var(--ink-2)",
                }}
              >
                Trade on Raydium ↗
              </a>
            )}

            {ammError && (
              <div
                ref={ammErrorRef}
                className="p-3 rounded text-[12px]"
                style={{
                  background: "rgba(255,90,106,0.08)",
                  border: "1px solid rgba(255,90,106,0.25)",
                  color: "var(--down)",
                }}
              >
                {ammError}
              </div>
            )}
            {ammSig && (
              <div
                className="p-3 rounded text-[12px]"
                style={{
                  background: "rgba(61,220,151,0.07)",
                  border: "1px solid rgba(61,220,151,0.25)",
                  color: "var(--up)",
                }}
              >
                Confirmed!{" "}
                <a
                  href={solscanTxUrl(ammSig)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  Solscan
                </a>
              </div>
            )}

            <button
              type="button"
              disabled={ammLoading === "buy" || !(parseFloat(ammBuyAmount) > 0)}
              onClick={onAmmBuy}
              className="w-full py-[14px] rounded font-semibold text-[14px] uppercase tracking-[0.05em] transition-all disabled:opacity-40"
              style={{ background: "var(--up)", color: "#051a10" }}
            >
              {ammLoading === "buy" ? "Processing…" : `Buy ${tokenSymbol}`}
            </button>
          </div>
        )}

        {/* ── AMM Sell ── */}
        {isAMM && wallet.connected && !isBuy && (
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  className="font-mono text-[10px] uppercase tracking-[0.08em]"
                  style={{ color: "var(--ink-3)" }}
                >
                  Amount (shares)
                </label>
                {userSellBalanceShares != null && userSellBalanceShares > 0 && (
                  <span className="font-mono text-[10px]" style={{ color: "var(--ink-3)" }}>
                    {formatShares(userSellBalanceShares)}
                  </span>
                )}
              </div>
              <div
                className="flex items-center rounded px-3"
                style={{
                  background: "var(--bg-2)",
                  border: "1px solid rgba(255,255,255,0.06)",
                }}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="0"
                  className="flex-1 bg-transparent border-none outline-none font-mono tabular py-2.5"
                  style={{ color: "var(--ink-0)", fontSize: 18, fontWeight: 500 }}
                  value={ammSellAmount}
                  onChange={(e) => setAmmSellAmount(e.target.value)}
                />
                <button
                  type="button"
                  disabled={ammLoading === "sell" || maxLoading}
                  onClick={onMaxSell}
                  className="font-mono text-[9px] uppercase px-2 py-1 rounded font-black disabled:opacity-40 transition"
                  style={{
                    background: "rgba(255,90,106,0.1)",
                    border: "1px solid rgba(255,90,106,0.25)",
                    color: "var(--down)",
                  }}
                >
                  {maxLoading ? "…" : "MAX"}
                </button>
              </div>
            </div>

            <div className="flex gap-1">
              {[25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyPct(pct)}
                  className="flex-1 text-center font-mono text-[10px] py-[5px] rounded transition"
                  style={{
                    background: "var(--bg-2)",
                    border: "1px solid rgba(255,255,255,0.06)",
                    color: "var(--ink-2)",
                    cursor: "pointer",
                  }}
                >
                  {pct === 100 ? "MAX" : `${pct}%`}
                </button>
              ))}
            </div>

            {ammSellPreview && (
              <div
                className="pt-3 mt-1 space-y-0"
                style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}
              >
                {[
                  { k: "Receive", v: ammSellPreview.receive, c: "var(--ink-0)" },
                  { k: "Price",   v: ammSellPreview.price,   c: "var(--ink-1)" },
                  { k: "Fee",     v: ammSellPreview.fee,     c: "var(--ink-2)" },
                ].map((r) => (
                  <div
                    key={r.k}
                    className="flex justify-between items-center py-[4px] font-mono text-[11px]"
                  >
                    <span style={{ color: "var(--ink-3)" }}>{r.k}</span>
                    <span className="tabular" style={{ color: r.c }}>{r.v}</span>
                  </div>
                ))}
              </div>
            )}

            {ammError && (
              <div
                ref={ammErrorRef}
                className="p-3 rounded text-[12px]"
                style={{
                  background: "rgba(255,90,106,0.08)",
                  border: "1px solid rgba(255,90,106,0.25)",
                  color: "var(--down)",
                }}
              >
                {ammError}
              </div>
            )}
            {ammSig && (
              <div
                className="p-3 rounded text-[12px]"
                style={{
                  background: "rgba(61,220,151,0.07)",
                  border: "1px solid rgba(61,220,151,0.25)",
                  color: "var(--up)",
                }}
              >
                Confirmed!{" "}
                <a
                  href={solscanTxUrl(ammSig)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline"
                >
                  Solscan
                </a>
              </div>
            )}

            <button
              type="button"
              disabled={ammLoading === "sell" || !(Math.floor(parseFloat(ammSellAmount) || 0) > 0)}
              onClick={onAmmSell}
              className="w-full py-[14px] rounded font-semibold text-[14px] uppercase tracking-[0.05em] transition-all disabled:opacity-40"
              style={{ background: "var(--down)", color: "#1a0508" }}
            >
              {ammLoading === "sell" ? "Processing…" : `Sell ${tokenSymbol}`}
            </button>
          </div>
        )}

        {noTrading && (
          <p
            className="text-center text-[12px] py-8 font-mono"
            style={{ color: "var(--ink-3)" }}
          >
            Trading not available yet
          </p>
        )}
      </div>

      {/* ── Footer stats ── */}
      <div
        className="grid grid-cols-3 text-center"
        style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}
      >
        {[
          { label: "Supply", value: "1B" },
          { label: "Float",  value: creator.offeredPct != null ? `${creator.offeredPct}%` : "—" },
          { label: "Fee",    value: "1%" },
        ].map(({ label, value }, i) => (
          <div
            key={label}
            className="py-2.5"
            style={i < 2 ? { borderRight: "1px solid rgba(255,255,255,0.06)" } : {}}
          >
            <div
              className="font-mono text-[9px] uppercase tracking-widest mb-0.5"
              style={{ color: "var(--ink-3)" }}
            >
              {label}
            </div>
            <div className="font-mono text-[12px]" style={{ color: "var(--ink-2)" }}>
              {value}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
