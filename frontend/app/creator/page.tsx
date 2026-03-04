"use client";

import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAuth, useCreatorMe } from "@/lib/hooks";
import StatusBadge from "@/components/StatusBadge";
import * as api from "@/lib/api";

export default function CreatorDashboardPage() {
  const { connected } = useWallet();
  const { authenticated, login, loading: authLoading } = useAuth();
  const { data: creator, loading: creatorLoading, error: creatorError, refetch } = useCreatorMe();
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Pre-launch form state
  const [showPreLaunchForm, setShowPreLaunchForm] = useState(false);
  const [preLaunchDate, setPreLaunchDate] = useState("");
  const [preLaunchTagline, setPreLaunchTagline] = useState("");

  const handleCreateToken = async () => {
    if (!creator) return;
    setActionLoading("create-token"); setActionError(null);
    try {
      const symbol = (creator.handle ?? "").slice(0, 10).toUpperCase() || "CREATOR";
      await api.createTokenForCreator(creator.id, creator.handle ?? "", symbol);
      await refetch();
    } catch (e) { setActionError(e instanceof Error ? e.message : "Create token failed"); }
    finally { setActionLoading(null); }
  };

  const handleSetPrice = async () => {
    if (!creator) return;
    setActionLoading("set-price"); setActionError(null);
    try { await api.calculateAndSetPrice(creator.id); await refetch(); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Set price failed"); }
    finally { setActionLoading(null); }
  };

  const handleLaunchIpo = async () => {
    if (!creator) return;
    setActionLoading("launch-ipo"); setActionError(null);
    try { await api.launchIpo(creator.id); await refetch(); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Launch IPO failed"); }
    finally { setActionLoading(null); }
  };

  const handleSchedulePreLaunch = async () => {
    if (!creator || !preLaunchDate) return;
    setActionLoading("schedule-prelaunch"); setActionError(null);
    try {
      await api.schedulePreLaunch(creator.id, new Date(preLaunchDate).toISOString(), preLaunchTagline || undefined);
      setShowPreLaunchForm(false);
      await refetch();
    } catch (e) { setActionError(e instanceof Error ? e.message : "Scheduling failed"); }
    finally { setActionLoading(null); }
  };

  const handleCancelPreLaunch = async () => {
    if (!creator) return;
    if (!confirm("Pre-Launch wirklich abbrechen?")) return;
    setActionLoading("cancel-prelaunch"); setActionError(null);
    try { await api.cancelPreLaunch(creator.id); await refetch(); }
    catch (e) { setActionError(e instanceof Error ? e.message : "Cancel failed"); }
    finally { setActionLoading(null); }
  };

  if (!connected) return (
    <div className="max-w-xl mx-auto px-4 py-10">
      <div className="card text-center py-12">
        <p className="text-white/50 mb-4">Connect your wallet to view your creator dashboard.</p>
      </div>
    </div>
  );

  if (!authenticated) return (
    <div className="max-w-xl mx-auto px-4 py-10">
      <div className="card text-center py-12">
        <p className="text-white/50 mb-4">Sign a message to authenticate</p>
        <button onClick={login} disabled={authLoading} className="btn-primary">
          {authLoading ? "Signing..." : "Sign & Authenticate"}
        </button>
      </div>
    </div>
  );

  if (creatorLoading) return (
    <div className="max-w-xl mx-auto px-4 py-10">
      <div className="card text-center py-12"><p className="text-white/50">Loading…</p></div>
    </div>
  );

  if (creatorError || !creator) return (
    <div className="max-w-xl mx-auto px-4 py-10">
      <div className="card text-center py-12">
        <p className="text-white/50 mb-4">Du bist noch kein Creator.</p>
        <Link href="/creator-onboarding/step-1" className="btn-primary">List yourself</Link>
      </div>
    </div>
  );

  const showCreateToken = creator.status === "REVENUE_VERIFIED" && !creator.tokenMint;
  const showSetPrice = !!creator.tokenMint
    && creator.status !== "VERIFIED_READY_FOR_IPO"
    && creator.status !== "IPO_ACTIVE"
    && creator.status !== "LISTED";
  const showLaunchOptions = creator.status === "VERIFIED_READY_FOR_IPO";
  const preLaunchActive = creator.preLaunchEnabled && creator.preLaunchAt;

  // Min datetime for picker: now + 30 min
  const minDateTime = new Date(Date.now() + 30 * 60 * 1000).toISOString().slice(0, 16);

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <h1 className="text-2xl font-bold mb-2">Creator Dashboard</h1>
      <p className="text-white/50 mb-6">Verifizierung &amp; IPO</p>

      <div className="card space-y-6">
        {/* Status row */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-white/50 text-sm">Status</p>
            <StatusBadge status={creator.status} />
          </div>
          <div className="text-right text-sm text-white/50">@{creator.handle}</div>
        </div>

        {actionError && (
          <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-3 text-sm text-red-400">
            {actionError}
          </div>
        )}

        <div className="space-y-3">
          {/* Step 1 – Create token */}
          {showCreateToken && (
            <button onClick={handleCreateToken} disabled={actionLoading !== null} className="btn-primary w-full">
              {actionLoading === "create-token" ? "Creating…" : "Create Token"}
            </button>
          )}

          {/* Step 2 – Set price */}
          {showSetPrice && (
            <button onClick={handleSetPrice} disabled={actionLoading !== null} className="btn-primary w-full">
              {actionLoading === "set-price" ? "Setting…" : "Set IPO Price"}
            </button>
          )}

          {/* Step 3 – Launch options (VERIFIED_READY_FOR_IPO) */}
          {showLaunchOptions && !preLaunchActive && (
            <div className="space-y-3">
              {/* Option A – Immediate launch */}
              <div className="border border-white/10 rounded-xl p-4 space-y-2">
                <p className="text-white font-semibold text-sm">🚀 Sofort launchen</p>
                <p className="text-white/40 text-xs">Starte das IPO direkt jetzt. Käufer können sofort Anteile kaufen.</p>
                <button onClick={handleLaunchIpo} disabled={actionLoading !== null} className="btn-primary w-full">
                  {actionLoading === "launch-ipo" ? "Launching…" : "IPO jetzt starten"}
                </button>
              </div>

              {/* Option B – Schedule pre-launch */}
              <div className="border border-indigo-500/20 rounded-xl p-4 space-y-3 bg-indigo-500/5">
                <p className="text-indigo-300 font-semibold text-sm">⏳ Pre-Launch Seite erstellen</p>
                <p className="text-white/40 text-xs">
                  Erstelle eine Hype-Seite mit Countdown. IPO startet automatisch zum gewählten Zeitpunkt, Subscriber werden per E-Mail benachrichtigt.
                </p>

                {!showPreLaunchForm ? (
                  <button
                    onClick={() => setShowPreLaunchForm(true)}
                    className="w-full py-2 px-4 border border-indigo-500/40 rounded-lg text-indigo-300 text-sm font-medium hover:bg-indigo-500/10 transition-colors"
                  >
                    Pre-Launch planen
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs text-white/50 mb-1">Launch-Datum &amp; Uhrzeit *</label>
                      <input
                        type="datetime-local"
                        id="prelaunch-datetime"
                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm outline-none focus:border-indigo-500/60"
                        min={minDateTime}
                        value={preLaunchDate}
                        onChange={(e) => setPreLaunchDate(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-white/50 mb-1">Tagline (optional, max. 200 Zeichen)</label>
                      <input
                        type="text"
                        id="prelaunch-tagline"
                        maxLength={200}
                        placeholder="Sei dabei wenn ich an die Boerse gehe!"
                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-white text-sm outline-none focus:border-indigo-500/60 placeholder:text-white/30"
                        value={preLaunchTagline}
                        onChange={(e) => setPreLaunchTagline(e.target.value)}
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={handleSchedulePreLaunch}
                        disabled={!preLaunchDate || actionLoading !== null}
                        className="btn-primary flex-1"
                      >
                        {actionLoading === "schedule-prelaunch" ? "Wird geplant…" : "Pre-Launch aktivieren"}
                      </button>
                      <button
                        onClick={() => setShowPreLaunchForm(false)}
                        className="px-4 py-2 text-white/40 hover:text-white/60 text-sm transition-colors"
                      >
                        Abbrechen
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Active pre-launch info card */}
          {preLaunchActive && (
            <div className="border border-indigo-500/30 rounded-xl p-4 bg-indigo-500/5 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-indigo-300 font-semibold text-sm">⏳ Pre-Launch aktiv</p>
                <span className="text-xs text-white/30">Auto-Start wenn Countdown endet</span>
              </div>
              <div className="text-sm text-white/60">
                Launch:{" "}
                {new Date(creator.preLaunchAt!).toLocaleString("de-DE", {
                  weekday: "short", day: "2-digit", month: "short",
                  year: "numeric", hour: "2-digit", minute: "2-digit",
                })}
              </div>
              <div className="flex gap-2 flex-wrap">
                <Link
                  href={`/pre-launch/${encodeURIComponent(creator.handle ?? "")}`}
                  target="_blank"
                  className="text-indigo-400 text-sm hover:underline border border-indigo-500/30 rounded-lg px-3 py-1.5 hover:bg-indigo-500/10 transition-colors"
                >
                  Hype-Seite ansehen ↗
                </Link>
                <button
                  onClick={handleCancelPreLaunch}
                  disabled={actionLoading !== null}
                  className="text-red-400/60 text-sm hover:text-red-400 border border-red-500/20 rounded-lg px-3 py-1.5 hover:bg-red-500/10 transition-colors"
                >
                  {actionLoading === "cancel-prelaunch" ? "Wird abgebrochen…" : "Pre-Launch abbrechen"}
                </button>
              </div>
            </div>
          )}

          {!showCreateToken && !showSetPrice && !showLaunchOptions && !preLaunchActive && (
            <p className="text-white/40 text-sm">
              All steps complete or not applicable for your current status.
            </p>
          )}
        </div>

        <div className="pt-4 border-t border-white/10">
          <Link
            href={`/creators/${encodeURIComponent(creator.handle ?? "")}`}
            className="text-primary-400 hover:underline text-sm"
          >
            Öffentliche Profilseite
          </Link>
        </div>
      </div>
    </div>
  );
}
