"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { formatNumber, formatShares, shortenAddress } from "@/lib/format";
import { getCreatorsByMints } from "@/lib/api";
import { solscanTokenUrl } from "@/lib/explorer";

interface TokenHolding {
  mint: string;
  balance: string;
  balanceRaw: string;
  decimals: number;
  creator?: { handle: string; displayName: string; status: string } | null;
}

export default function PortfolioPage() {
  const { publicKey, connected } = useWallet();
  const { connection } = useConnection();
  const [holdings, setHoldings] = useState<TokenHolding[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!publicKey || !connected) {
      setHoldings([]);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);
    connection
      .getParsedTokenAccountsByOwner(publicKey, {
        programId: TOKEN_2022_PROGRAM_ID,
      })
      .then(async (res) => {
        const tokens: TokenHolding[] = res.value
          .map((acc) => {
            const info = acc.account.data.parsed.info;
            return {
              mint: info.mint,
              balance: info.tokenAmount.uiAmountString || "0",
              balanceRaw: info.tokenAmount.amount || "0",
              decimals: info.tokenAmount.decimals,
            };
          })
          .filter((t) => t.balance !== "0" && parseFloat(t.balance) > 0);

        const creatorsByMint = await getCreatorsByMints(tokens.map((t) => t.mint));
        const withCreators = tokens.map((t) => ({
          ...t,
          creator: creatorsByMint[t.mint] ?? undefined,
        }));
        setHoldings(withCreators);
      })
      .catch((e) => {
        setLoadError(e?.message ?? "Failed to load portfolio");
        setHoldings([]);
      })
      .finally(() => setLoading(false));
  }, [publicKey, connected, connection]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <h1 className="text-3xl font-bold mb-2">My Portfolio</h1>
      <p className="text-white/50 mb-8">
        Your creator share holdings on Solana
      </p>

      {!connected ? (
        <div className="card text-center py-16">
          <p className="text-white/50 text-lg mb-2">
            Connect your wallet to view your portfolio
          </p>
          <p className="text-white/30 text-sm">
            Use the button in the top navigation
          </p>
        </div>
      ) : loading ? (
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="card animate-pulse h-16" />
          ))}
        </div>
      ) : loadError ? (
        <div className="card text-center py-16 border-red-500/30">
          <p className="text-red-400 mb-4">Failed to load portfolio: {loadError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-secondary"
          >
            Retry
          </button>
        </div>
      ) : holdings.length === 0 ? (
        <div className="card text-center py-16">
          <p className="text-white/50 text-lg mb-4">
            No creator shares found in your wallet
          </p>
          <Link href="/ipo" className="btn-primary">
            Browse IPOs
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="card bg-gradient-to-r from-primary-600/20 to-accent-500/20 border-primary-500/30">
            <div className="text-sm text-white/60 mb-1">Total Holdings</div>
            <div className="text-2xl font-bold">
              {holdings.length} Creator Token{holdings.length !== 1 ? "s" : ""}
            </div>
          </div>

          {holdings.map((token) => (
            <div
              key={token.mint}
              className="card flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
            >
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary-500 to-accent-500 flex items-center justify-center text-sm font-bold shrink-0">
                  {token.creator?.displayName?.[0]?.toUpperCase() ?? "?"}
                </div>
                <div className="min-w-0">
                  {token.creator ? (
                    <>
                      <Link
                        href={`/creators/${encodeURIComponent(token.creator.handle)}`}
                        className="font-semibold hover:text-primary-400 transition block truncate"
                      >
                        {token.creator.displayName}
                      </Link>
                      <div className="text-xs text-white/40">@{token.creator.handle} · Creator Shares</div>
                    </>
                  ) : (
                    <>
                      <a
                        href={solscanTokenUrl(token.mint)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-sm hover:text-primary-400 transition"
                      >
                        {shortenAddress(token.mint, 6)}
                      </a>
                      <div className="text-xs text-white/40">Creator Shares</div>
                    </>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-4 sm:gap-6">
                <div className="text-right">
                  <div className="font-semibold">{formatShares(token.balance)}</div>
                  <div className="text-xs text-white/40">shares</div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {token.creator && (
                    <>
                      <Link
                        href={`/creators/${encodeURIComponent(token.creator.handle)}`}
                        className="btn-secondary text-sm py-1.5 px-3"
                      >
                        View
                      </Link>
                      {token.creator.status === "IPO_ACTIVE" && (
                        <Link
                          href={`/ipo/${encodeURIComponent(token.creator.handle)}`}
                          className="btn-primary text-sm py-1.5 px-3"
                        >
                          Buy more
                        </Link>
                      )}
                      {token.creator.status === "LISTED" && (
                        <>
                          <a
                            href={`https://raydium.io/swap/?inputMint=sol&outputMint=${token.mint}&cluster=devnet`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-secondary text-sm py-1.5 px-3"
                          >
                            Buy
                          </a>
                          <a
                            href={`https://raydium.io/swap/?inputMint=${token.mint}&outputMint=sol&cluster=devnet`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-primary text-sm py-1.5 px-3"
                          >
                            Sell
                          </a>
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}

          <div className="text-center pt-4">
            <p className="text-white/30 text-sm">
              Showing Token-2022 holdings only. Visit{" "}
              <Link
                href="/creators"
                className="text-primary-400 hover:underline"
              >
                Creators
              </Link>{" "}
              for detailed trading views.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
