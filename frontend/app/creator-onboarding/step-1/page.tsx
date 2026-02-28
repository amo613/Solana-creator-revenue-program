"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useWallet } from "@solana/wallet-adapter-react";
import { useAuth } from "@/lib/hooks";
import * as api from "@/lib/api";

export default function OnboardingStep1() {
  const router = useRouter();
  const { publicKey, connected } = useWallet();
  const { authenticated, login, loading: authLoading } = useAuth();
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleNext() {
    if (!handle || !displayName) {
      setError("Please fill in all fields");
      return;
    }
    if (!/^[a-zA-Z0-9_]+$/.test(handle)) {
      setError("Handle can only contain letters, numbers, and underscores");
      return;
    }

    setSaving(true);
    setError("");
    try {
      // Create user in database first
      const creator = await api.initCreator({ handle, displayName });

      sessionStorage.setItem(
        "onboarding",
        JSON.stringify({ handle, displayName, creatorId: creator.id })
      );
      router.push("/creator-onboarding/step-2");
    } catch (err: any) {
      setError(err.message || String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      {/* Progress */}
      <div className="flex items-center gap-2 mb-8">
        {[1, 2, 3, 4].map((s) => (
          <div key={s} className="flex items-center gap-2 flex-1">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                s === 1
                  ? "bg-primary-600 text-white"
                  : "bg-white/10 text-white/40"
              }`}
            >
              {s}
            </div>
            {s < 4 && <div className="flex-1 h-px bg-white/10" />}
          </div>
        ))}
      </div>

      <h1 className="text-2xl font-bold mb-2">Create Your Profile</h1>
      <p className="text-white/50 mb-8">
        Step 1 of 4 — Set up your creator profile
      </p>

      {!connected ? (
        <div className="card text-center py-12">
          <p className="text-white/50 mb-4">
            Connect your Solana wallet to get started
          </p>
        </div>
      ) : !authenticated ? (
        <div className="card text-center py-12">
          <p className="text-white/50 mb-4">Sign a message to authenticate</p>
          <button
            onClick={login}
            disabled={authLoading}
            className="btn-primary"
          >
            {authLoading ? "Signing..." : "Sign & Authenticate"}
          </button>
        </div>
      ) : (
        <div className="card space-y-6">
          <div>
            <label className="text-sm text-white/50 mb-1 block">
              Creator Handle
            </label>
            <div className="flex items-center">
              <span className="text-white/30 mr-2">@</span>
              <input
                type="text"
                value={handle}
                onChange={(e) => {
                  setHandle(e.target.value);
                  setError("");
                }}
                placeholder="mrbeast"
                className="input"
              />
            </div>
          </div>

          <div>
            <label className="text-sm text-white/50 mb-1 block">
              Display Name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                setError("");
              }}
              placeholder="MrBeast"
              className="input"
            />
          </div>

          <div>
            <label className="text-sm text-white/50 mb-2 block">
              Wallet Address
            </label>
            <div className="font-mono text-sm bg-white/5 rounded-lg px-4 py-2.5 text-white/60 break-all">
              {publicKey?.toBase58()}
            </div>
          </div>

          {error && (
            <div className="text-red-400 text-sm bg-red-500/10 rounded-lg px-4 py-2">
              {error}
            </div>
          )}

          <button
            onClick={handleNext}
            disabled={saving}
            className="btn-primary w-full"
          >
            Continue to Step 2
          </button>
        </div>
      )}
    </div>
  );
}
