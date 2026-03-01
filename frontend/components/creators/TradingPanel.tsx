"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { formatSOL, formatShares } from "@/lib/format";
import type { Creator } from "@/lib/api";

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
  ammErrorRef: React.RefObject<HTMLDivElement | null>;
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
}: TradingPanelProps) {
  const wallet = useWallet();

  return (
    <div className="card">
      <h2 className="font-semibold text-lg mb-4">
        {creator.status === "IPO_ACTIVE" ? "Buy IPO Shares" : "Trade"}
      </h2>

      {creator.status === "IPO_ACTIVE" && (
        <div className="space-y-4">
          <div className="bg-green-500/10 border border-green-500/20 rounded-lg p-3 text-sm text-green-400">
            IPO Active — Fixed Price
          </div>
          {creator.ipoPricePerShareLamports && (
            <div className="text-center py-3">
              <div className="text-3xl font-bold">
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
                  type="number"
                  placeholder="100,000"
                  className="input"
                  value={ipoAmount}
                  onChange={(e) => setIpoAmount(e.target.value)}
                  min={1}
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
                  <div className="bg-white/5 rounded-lg p-3 space-y-1 text-sm">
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
                <div className="p-2 rounded bg-red-500/10 border border-red-500/20 text-red-400 text-sm">
                  {ipoError}
                </div>
              )}
              {ipoSuccessSig && (
                <div className="p-2 rounded bg-green-500/10 border border-green-500/20 text-green-400 text-sm">
                  Sent!{" "}
                  <a
                    href={`https://solscan.io/tx/${ipoSuccessSig}?cluster=devnet`}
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
                className="btn-primary w-full"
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
              href={`https://raydium.io/swap/?inputMint=sol&outputMint=${creator.tokenMint}&cluster=devnet`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 w-full py-3 px-4 rounded-lg bg-[#00c853]/20 border border-[#00c853]/40 text-[#00c853] font-medium hover:bg-[#00c853]/30 transition"
            >
              Trade on Raydium (recommended for Devnet)
            </a>
          )}
          <div className="bg-white/5 rounded-lg p-3 text-sm text-white/70">
            {creator.raydiumPoolId
              ? "Buy and sell directly via the Raydium pool (same as IPO: on this page)."
              : "Swap via Jupiter when the pool is linked. Or use the Raydium button above."}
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
                <div className="bg-white/5 rounded-lg p-4 space-y-3">
                  <h3 className="font-semibold text-sm mb-1">Buy shares (SOL)</h3>
                  <input
                    type="number"
                    value={ammBuyAmount}
                    onChange={(e) => setAmmBuyAmount(e.target.value)}
                    placeholder="SOL amount (e.g. 0.1)"
                    className="input text-sm"
                    min="0"
                    step="any"
                  />
                  <button
                    type="button"
                    disabled={ammLoading === "buy" || !(parseFloat(ammBuyAmount) > 0)}
                    onClick={onAmmBuy}
                    className="btn-primary w-full text-sm"
                  >
                    {ammLoading === "buy" ? "Buying..." : "Buy"}
                  </button>
                </div>
                <div className="bg-white/5 rounded-lg p-4 space-y-3">
                  <h3 className="font-semibold text-sm mb-1">Sell shares</h3>
                  <input
                    type="number"
                    value={ammSellAmount}
                    onChange={(e) => setAmmSellAmount(e.target.value)}
                    placeholder="Amount of shares"
                    className="input text-sm w-full min-w-0"
                    min="1"
                    step="any"
                  />
                  <div className="flex gap-2 items-center">
                    <button
                      type="button"
                      disabled={ammLoading === "sell" || maxLoading}
                      onClick={onMaxSell}
                      className="btn-secondary text-sm px-4 py-2"
                      title="Set to your full balance"
                    >
                      {maxLoading ? "…" : "Max"}
                    </button>
                    <button
                      type="button"
                      disabled={
                        ammLoading === "sell" ||
                        (!(Math.floor(parseFloat(ammSellAmount) || 0) > 0) &&
                          !(userSellBalanceShares != null && userSellBalanceShares > 0))
                      }
                      onClick={onAmmSell}
                      className="btn-secondary text-sm flex-1 min-w-0"
                    >
                      {ammLoading === "sell" ? "Selling..." : "Sell"}
                    </button>
                  </div>
                  {userSellBalanceShares != null && userSellBalanceShares > 0 && (
                    <p className="text-xs text-white/40">
                      Balance: {formatShares(userSellBalanceShares)} shares
                    </p>
                  )}
                </div>
              </div>

              {ammError && (
                <div
                  ref={ammErrorRef}
                  className="p-2 rounded bg-red-500/10 border border-red-500/20 text-red-400 text-sm"
                >
                  {ammError}
                </div>
              )}
              {ammSig && (
                <div className="p-2 rounded bg-green-500/10 border border-green-500/20 text-green-400 text-sm">
                  Trade sent!{" "}
                  <a
                    href={`https://solscan.io/tx/${ammSig}?cluster=devnet`}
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
                    href={`https://raydium.io/pools/${creator.raydiumPoolId}?cluster=devnet`}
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

      <div className="mt-6 pt-4 border-t border-white/10 space-y-2 text-sm">
        <div className="flex justify-between">
          <span className="text-white/40">Total Supply</span>
          <span>1,000,000,000</span>
        </div>
        <div className="flex justify-between">
          <span className="text-white/40">Offered</span>
          <span>{creator.offeredPct != null ? `${creator.offeredPct}%` : "—"}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-white/40">Transfer Fee</span>
          <span>1%</span>
        </div>
      </div>
    </div>
  );
}
