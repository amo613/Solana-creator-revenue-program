"use client";

// /settings — single-section Notifications page for now. Future tabs (Account,
// Security, KYC, Linked Accounts) get added here when Phase 1 / 3 land.
// NOTIFICATIONS-PRIVY-PLAN.md §4.3 / §4.5.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { usePrivy } from "@privy-io/react-auth";
import { useExportWallet, useStandardWallets } from "@privy-io/react-auth/solana";
import { useAuth, useNotificationSettings, useCreatorMe } from "@/lib/hooks";
import type { NotificationEvent, NotifChannel } from "@/lib/api";
import * as api from "@/lib/api";
import HandleConnect from "@/components/HandleConnect";

// ── Event metadata ───────────────────────────────────────────────────────────
// Grouping + labels mirror backend §4.6. Default-prefs ALSO mirrored — the
// backend resolves the same defaults; this client-side copy is purely for
// displaying the "default" toggle state when a user hasn't customised yet.
const CREATOR_EVENTS: { event: NotificationEvent; label: string; description: string }[] = [
  { event: "CREATOR_REVENUE_VERIFIED", label: "Revenue Verified",     description: "When Klout confirms your declared revenue" },
  { event: "CREATOR_READY_FOR_IPO",    label: "Ready for IPO",         description: "Once your IPO setup is complete" },
  { event: "CREATOR_IPO_LIVE",         label: "IPO Live",              description: "When your IPO presale starts" },
  { event: "CREATOR_LISTED",           label: "Listed",                description: "When your AMM goes live after presale" },
  { event: "CREATOR_DIVIDEND_DUE",     label: "New Dividend Round",    description: "Quarterly heads-up — set revenue + payout" },
  { event: "CREATOR_DEFAULT_WARNING",  label: "Default Warning",       description: "Reminder during the grace window" },
  { event: "CREATOR_DEFAULTED",        label: "Default Recorded",      description: "If a round was missed and enforcement ran" },
  { event: "CREATOR_VESTING_FAILED",   label: "Vesting Hiccup",        description: "If a vesting release fails (we auto-retry)" },
];

const INVESTOR_EVENTS: { event: NotificationEvent; label: string; description: string }[] = [
  { event: "PRICE_ALERT",          label: "Price Alerts",          description: "When a price alert you set triggers" },
  { event: "DIVIDEND_CLAIMABLE",   label: "Dividend Claimable",    description: "When a creator you hold pays a dividend" },
  { event: "HELD_CREATOR_IPO",     label: "Held Creator IPO",      description: "When a creator you watch/hold starts an IPO" },
  { event: "HELD_CREATOR_LISTED",  label: "Held Creator Listed",   description: "When a creator you hold becomes listed" },
  { event: "HELD_CREATOR_DEFAULT", label: "Held Creator Default",  description: "When a creator you hold misses a dividend" },
  { event: "PORTFOLIO_MOVE",       label: "Portfolio Moves",       description: "Bigger 24h moves in your portfolio" },
];

// Marketplace — relevant to brands AND creators who use deals/quests (shown to everyone).
const MARKETPLACE_EVENTS: { event: NotificationEvent; label: string; description: string }[] = [
  { event: "MARKET_INVITE",             label: "Brand Invite",        description: "When a brand invites you to a deal" },
  { event: "MARKET_APPLICATION",        label: "Deal Application",    description: "When a creator applies to your campaign" },
  { event: "MARKET_DEAL_OPENED",        label: "Deal Opened",         description: "When a deal escrow is funded and active" },
  { event: "MARKET_MILESTONE_HOLD",     label: "Milestone Submitted", description: "When a milestone enters its release window" },
  { event: "MARKET_MILESTONE_RELEASED", label: "Milestone Released",  description: "When escrow pays out for a milestone" },
  { event: "MARKET_QUEST_CLAIMABLE",    label: "Quest Reward",        description: "When a quest reward becomes claimable" },
  { event: "MARKET_DISPUTE",            label: "Dispute",             description: "When a deal or milestone is disputed" },
];

// Mirrors backend notificationService.DEFAULT_PREFS — keep in sync.
const DEFAULT_PREFS: Record<NotificationEvent, Record<NotifChannel, boolean>> = {
  CREATOR_REVENUE_VERIFIED: { email: true,  telegram: true,  inapp: true },
  CREATOR_READY_FOR_IPO:    { email: true,  telegram: true,  inapp: true },
  CREATOR_IPO_LIVE:         { email: true,  telegram: true,  inapp: true },
  CREATOR_LISTED:           { email: true,  telegram: true,  inapp: true },
  CREATOR_DIVIDEND_DUE:     { email: true,  telegram: true,  inapp: true },
  CREATOR_DEFAULT_WARNING:  { email: true,  telegram: true,  inapp: true },
  CREATOR_DEFAULTED:        { email: true,  telegram: true,  inapp: true },
  CREATOR_VESTING_FAILED:   { email: true,  telegram: true,  inapp: true },
  PRICE_ALERT:              { email: false, telegram: false, inapp: true },
  DIVIDEND_CLAIMABLE:       { email: true,  telegram: true,  inapp: true },
  HELD_CREATOR_IPO:         { email: false, telegram: false, inapp: true },
  HELD_CREATOR_LISTED:      { email: false, telegram: false, inapp: true },
  HELD_CREATOR_DEFAULT:     { email: false, telegram: false, inapp: true },
  PORTFOLIO_MOVE:           { email: false, telegram: false, inapp: true },
  MARKET_INVITE:             { email: true, telegram: true, inapp: true },
  MARKET_APPLICATION:        { email: true, telegram: true, inapp: true },
  MARKET_DEAL_OPENED:        { email: true, telegram: true, inapp: true },
  MARKET_MILESTONE_HOLD:     { email: true, telegram: true, inapp: true },
  MARKET_MILESTONE_RELEASED: { email: true, telegram: true, inapp: true },
  MARKET_QUEST_CLAIMABLE:    { email: true, telegram: true, inapp: true },
  MARKET_DISPUTE:            { email: true, telegram: true, inapp: true },
};

const labelStyle: React.CSSProperties = {
  display: "block", fontSize: 10, fontWeight: 700,
  textTransform: "uppercase", letterSpacing: "0.12em",
  color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 8,
};

const inputStyle: React.CSSProperties = {
  width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-2)",
  borderRadius: 10, padding: "12px 16px", fontSize: 14,
  color: "var(--ink-0)", outline: "none", fontFamily: "var(--font-sans)",
  transition: "border-color 0.15s",
};

export default function SettingsPage() {
  const { connected } = useWallet();
  const { authenticated, login, loading: authLoading } = useAuth();
  const { contact, loading, error, updateEmail, updatePref, refetch } = useNotificationSettings();
  const { data: creatorMe, refetch: refetchCreator } = useCreatorMe();

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100vh" }}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "40px 24px 80px" }}>
        {/* Header */}
        <div style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.12em", marginBottom: 10 }}>
            / Settings
          </div>
          <h1 style={{ fontSize: 36, fontWeight: 800, letterSpacing: "-0.025em", color: "var(--ink-0)", margin: 0, lineHeight: 1.1 }}>
            Settings
          </h1>
          <p style={{ color: "var(--ink-2)", fontSize: 14, marginTop: 10, marginBottom: 0 }}>
            Your wallet, connected accounts, and how Klout reaches you.
          </p>
        </div>

        {!connected ? (
          <div className="panel rounded-2xl" style={{ padding: "48px 32px", textAlign: "center" }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", margin: "0 auto 16px", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(210,255,58,0.06)", border: "1px solid rgba(210,255,58,0.15)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 26, color: "var(--lime)" }}>account_balance_wallet</span>
            </div>
            <p style={{ color: "var(--ink-1)", fontSize: 15, fontWeight: 600, marginBottom: 6 }}>Connect your Solana wallet</p>
            <p style={{ color: "var(--ink-3)", fontSize: 13 }}>Your wallet is your identity for notification settings</p>
          </div>
        ) : !authenticated ? (
          <div className="panel rounded-2xl" style={{ padding: "48px 32px", textAlign: "center" }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", margin: "0 auto 16px", display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(139,92,246,0.08)", border: "1px solid rgba(139,92,246,0.2)" }}>
              <span className="material-symbols-outlined" style={{ fontSize: 26, color: "#8B5CF6" }}>shield_lock</span>
            </div>
            <p style={{ color: "var(--ink-1)", fontSize: 15, fontWeight: 600, marginBottom: 16 }}>Sign a message to authenticate your wallet</p>
            <button
              onClick={login}
              disabled={authLoading}
              style={{ background: "var(--lime)", color: "#07080a", border: "none", borderRadius: 10, padding: "12px 32px", fontWeight: 800, fontSize: 14, cursor: authLoading ? "not-allowed" : "pointer", opacity: authLoading ? 0.5 : 1 }}
            >
              {authLoading ? "Signing…" : "Sign & Authenticate"}
            </button>
          </div>
        ) : loading ? (
          <div className="panel rounded-2xl" style={{ padding: "32px 24px", color: "var(--ink-3)", textAlign: "center" }}>
            Loading…
          </div>
        ) : error ? (
          <div style={{ background: "rgba(255,90,106,0.08)", border: "1px solid rgba(255,90,106,0.2)", borderRadius: 10, padding: "16px 20px", color: "var(--down)" }}>
            {error}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <WalletExportSection />
            <EmailSection contact={contact} updateEmail={updateEmail} refetch={refetch} />
            <TelegramSection contact={contact} refetch={refetch} />
            {creatorMe?.id && <ConnectedAccountsSection creator={creatorMe} refetch={refetchCreator} />}
            <PreferencesSection
              contact={contact}
              updatePref={updatePref}
              isCreator={!!creatorMe?.id}
            />
          </div>
        )}
      </div>
    </div>
  );
}

// ── Connected Accounts ───────────────────────────────────────────────────────
// X + YouTube via OAuth (re-startable here); TikTok + Instagram via public handle.
// Disconnect clears the stored connection + that platform's metrics.
const PLATFORM_META = [
  { key: "youtube", label: "YouTube", metric: "YOUTUBE", mode: "oauth", color: "#FF0000",
    icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z" /></svg> },
  { key: "x", label: "X / Twitter", metric: "TWITTER", mode: "oauth", color: "#E7E9EA",
    icon: <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.748l7.73-8.835L1.254 2.25H8.08l4.253 5.622zm-1.161 17.52h1.833L7.084 4.126H5.117z" /></svg> },
  { key: "tiktok", label: "TikTok", metric: "TIKTOK", mode: "handle", color: "#FF0050",
    icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.33 6.33 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.33-6.34V9.15a8.19 8.19 0 004.79 1.54V7.24a4.85 4.85 0 01-1.02-.55z" /></svg> },
  { key: "instagram", label: "Instagram", metric: "INSTAGRAM", mode: "handle", color: "#E1306C",
    icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="2" width="20" height="20" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" /></svg> },
] as const;

function ConnectedAccountsSection({ creator, refetch }: { creator: api.Creator; refetch: () => void }) {
  const c = creator as any;
  const platforms: string[] = (c?.metrics ?? []).map((m: any) => m.platform);
  const handleFor: Record<string, string | null> = {
    youtube: c?.youtubeChannelId ?? null, x: c?.xHandle ?? null,
    tiktok: c?.tiktokHandle ?? null, instagram: c?.instagramHandle ?? null,
  };
  return (
    <SectionShell title="Connected Accounts" subtitle="The platforms behind your Klout Score. Connect, reconnect, or disconnect any time.">
      <div>
        {PLATFORM_META.map((p) => (
          <AccountRow key={p.key} meta={p} creatorId={c.id} refetch={refetch}
            connected={platforms.includes(p.metric) || !!handleFor[p.key]}
            handle={handleFor[p.key]} />
        ))}
      </div>
    </SectionShell>
  );
}

function AccountRow({ meta, creatorId, connected, handle, refetch }: {
  meta: typeof PLATFORM_META[number]; creatorId: string; connected: boolean; handle: string | null; refetch: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function doDisconnect() {
    setBusy(true); setErr("");
    try { await api.disconnectSocial(creatorId, meta.key); refetch(); }
    catch (e: any) { setErr(e.message || "Failed to disconnect."); } finally { setBusy(false); }
  }
  function doConnectOauth() {
    const t = typeof window !== "undefined" ? localStorage.getItem("jwt_token") : null;
    const qs = new URLSearchParams();
    if (t) qs.set("token", t);
    qs.set("returnTo", "/settings"); // come back here, not onboarding step-2
    window.location.href = `${process.env.NEXT_PUBLIC_API_URL}/api/creators/${creatorId}/connect-${meta.key}?${qs.toString()}`;
  }

  return (
    <div style={{ padding: "14px 20px", borderTop: "1px solid var(--line-1)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ width: 34, height: 34, borderRadius: 8, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-2)", border: "1px solid var(--line-2)", color: connected ? "var(--up)" : meta.color }}>
          {meta.icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-0)" }}>{meta.label}</div>
          <div style={{ fontSize: 11, color: connected ? "var(--up)" : "var(--ink-3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {connected ? (handle ? `Connected · ${handle}` : "Connected") : "Not connected"}
          </div>
        </div>
        {connected ? (
          <button onClick={doDisconnect} disabled={busy}
            style={{ flexShrink: 0, padding: "7px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: busy ? "wait" : "pointer", background: "rgba(255,90,106,0.08)", border: "1px solid rgba(255,90,106,0.25)", color: "var(--down)", opacity: busy ? 0.5 : 1 }}>
            {busy ? "…" : "Disconnect"}
          </button>
        ) : meta.mode === "oauth" ? (
          <button onClick={doConnectOauth}
            style={{ flexShrink: 0, padding: "7px 14px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer", background: `${meta.color}18`, border: `1px solid ${meta.color}30`, color: meta.color }}>
            Connect
          </button>
        ) : null}
      </div>
      {!connected && meta.mode === "handle" && (
        <HandleConnect creatorId={creatorId} platform={meta.key as "tiktok" | "instagram"} accentColor={meta.color} onConnected={() => refetch()} outerStyle={{ paddingTop: 10 }} />
      )}
      {err && <p style={{ fontSize: 11, color: "var(--down)", margin: "8px 0 0" }}>{err}</p>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function SectionShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="panel rounded-2xl" style={{ overflow: "hidden" }}>
      <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line-1)", background: "var(--bg-2)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ width: 6, height: 6, borderRadius: "50%", background: "var(--lime)", boxShadow: "0 0 6px rgba(210,255,58,0.5)" }} />
          <span style={{ fontSize: 13, fontWeight: 700, color: "var(--ink-0)" }}>{title}</span>
        </div>
        {subtitle && <p style={{ margin: "4px 0 0 14px", fontSize: 11, color: "var(--ink-3)" }}>{subtitle}</p>}
      </div>
      <div style={{ padding: "24px 20px" }}>{children}</div>
    </div>
  );
}

// ── Wallet & Security — Privy EMBEDDED wallets only ──────────────────────────
// Self-custody export. SECURITY MODEL: the private key is assembled and shown
// exclusively inside Privy's modal, which runs in a cross-origin iframe on a
// SEPARATE domain — this app's JS cannot read it (same-origin policy), and we
// never store, log or transmit anything here (no backend call, no analytics,
// no state). This component does exactly one thing: open that modal.
// External-wallet users (Phantom/Solflare) don't see this — they hold their own key.
function WalletExportSection() {
  const { authenticated: privyAuthed } = usePrivy();
  const { wallet, publicKey } = useWallet();
  const { wallets: stdWallets } = useStandardWallets();
  const { exportWallet } = useExportWallet();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Embedded-wallet detection — the same proven pattern as PrivyWalletStandardBridge:
  // the standard wallet named "Privy" carrying the "privy:" feature namespace.
  const embedded = (stdWallets as unknown as { name?: string; accounts?: { address?: string }[]; features?: Record<string, unknown> }[])
    .find((w) => w?.name === "Privy" && !!w.features && "privy:" in w.features);
  const address = embedded?.accounts?.[0]?.address ?? null;
  const activeAddress = publicKey?.toBase58() ?? null;
  const isActiveEmbeddedWallet = wallet?.adapter.name === "Privy" && !!address && activeAddress === address;
  const exportAddress = isActiveEmbeddedWallet ? address : null;

  if (!privyAuthed || !exportAddress) return null;
  const safeExportAddress = exportAddress;

  async function doExport() {
    setBusy(true); setErr(null);
    try {
      await exportWallet({ address: safeExportAddress }); // resolves when the user closes Privy's modal
    } catch (e: any) {
      setErr(e?.message || "Export could not be opened — please try again.");
    } finally { setBusy(false); }
  }

  return (
    <SectionShell title="Wallet & Security" subtitle="Your Klout wallet is self-custodial — you, and only you, hold the key.">
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <span style={labelStyle}>Your wallet address</span>
          <div className="mono" style={{ fontSize: 13, color: "var(--ink-1)", wordBreak: "break-all", background: "var(--bg-2)", border: "1px solid var(--line-2)", borderRadius: 10, padding: "10px 14px" }}>
            {safeExportAddress}
          </div>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: "var(--ink-2)", lineHeight: 1.6 }}>
          You can export your private key and load this wallet into another app (e.g. Phantom) to see and move
          everything it holds — SOL, USDC and your shares. The key is revealed <strong style={{ color: "var(--ink-0)" }}>only to you</strong>,
          through Privy's secure export flow on a separate domain. Klout never receives, stores, logs or transmits it.
        </p>
        <div>
          <button onClick={doExport} disabled={busy}
            style={{ background: "var(--bg-2)", color: "var(--ink-0)", border: "1px solid var(--line-2)", borderRadius: 10, padding: "11px 20px", fontWeight: 700, fontSize: 13.5, cursor: busy ? "wait" : "pointer", opacity: busy ? 0.6 : 1 }}>
            {busy ? "Opening secure window…" : "Export private key"}
          </button>
        </div>
        {err && <div style={{ fontSize: 12.5, color: "var(--down)" }}>{err}</div>}
        <div style={{ fontSize: 11.5, color: "var(--warn)", lineHeight: 1.55, background: "rgba(255,181,71,0.06)", border: "1px solid rgba(255,181,71,0.2)", borderRadius: 10, padding: "10px 14px" }}>
          Never share your private key or enter it on any website. Anyone with the key controls your funds —
          and Klout support will <strong>never</strong> ask for it.
        </div>
      </div>
    </SectionShell>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function EmailSection({
  contact,
  updateEmail,
  refetch,
}: {
  contact: api.NotificationContact | null;
  updateEmail: (email: string) => Promise<void>;
  refetch: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => { setDraft(contact?.email ?? ""); }, [contact?.email]);

  async function save() {
    setErr(null); setInfo(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft)) {
      setErr("Please enter a valid email"); return;
    }
    setSaving(true);
    try {
      await updateEmail(draft.trim().toLowerCase());
      setEditing(false);
      setInfo("Check your inbox for a confirmation email. The link is single-use.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionShell title="Email" subtitle="We use this for verification, IPO, dividend and default updates.">
      {contact?.email && !editing ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 14, color: "var(--ink-0)", fontFamily: "var(--font-mono)" }}>{contact.email}</span>
              {contact.emailVerified ? (
                <span style={{ background: "rgba(61,220,151,0.10)", color: "#3ddc97", border: "1px solid rgba(61,220,151,0.30)", padding: "2px 8px", borderRadius: 999, fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>
                  Verified
                </span>
              ) : (
                <span style={{ background: "rgba(245,158,11,0.10)", color: "#f59e0b", border: "1px solid rgba(245,158,11,0.30)", padding: "2px 8px", borderRadius: 999, fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>
                  Pending
                </span>
              )}
            </div>
            <button
              onClick={() => { setEditing(true); setErr(null); setInfo(null); }}
              style={{ background: "transparent", color: "var(--ink-2)", border: "1px solid var(--line-2)", borderRadius: 8, padding: "8px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
            >Change</button>
          </div>
          {!contact.emailVerified && (
            <p style={{ margin: 0, fontSize: 12, color: "var(--ink-3)" }}>
              Email isn't verified yet — click the link in the confirmation message. Until then, no event mails will be sent.
            </p>
          )}
          {info && (
            <p style={{ margin: 0, fontSize: 12, color: "#3ddc97" }}>{info}</p>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <label style={labelStyle}>Email address</label>
          <input
            type="email"
            value={draft}
            onChange={(e) => { setDraft(e.target.value); setErr(null); }}
            placeholder="you@example.com"
            style={inputStyle}
            onFocus={(e) => { e.target.style.borderColor = "var(--lime)"; }}
            onBlur={(e) => { e.target.style.borderColor = "var(--line-2)"; }}
          />
          {err && <p style={{ margin: 0, fontSize: 12, color: "var(--down)" }}>{err}</p>}
          <div style={{ display: "flex", gap: 10 }}>
            <button
              onClick={save}
              disabled={saving}
              style={{ background: "var(--lime)", color: "#07080a", border: "none", borderRadius: 10, padding: "10px 22px", fontWeight: 800, fontSize: 13, cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.6 : 1 }}
            >
              {saving ? "Saving…" : contact?.email ? "Update + re-verify" : "Save + send verify mail"}
            </button>
            {contact?.email && (
              <button
                onClick={() => { setEditing(false); setDraft(contact.email ?? ""); setErr(null); }}
                style={{ background: "transparent", color: "var(--ink-2)", border: "1px solid var(--line-2)", borderRadius: 10, padding: "10px 18px", fontSize: 13, cursor: "pointer" }}
              >Cancel</button>
            )}
          </div>
        </div>
      )}
    </SectionShell>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function TelegramSection({
  contact,
  refetch,
}: {
  contact: api.NotificationContact | null;
  refetch: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function connect() {
    setErr(null); setInfo(null); setBusy(true);
    try {
      const { url, alreadyLinked } = await api.getTelegramLink();
      // Race-case: another tab/session linked it since the page loaded. Pull the
      // fresh state so the UI flips to the "Linked" pill instead of silently no-op'ing.
      if (alreadyLinked) {
        setInfo("Telegram is already linked — refreshing…");
        await refetch();
        return;
      }
      if (url) {
        window.open(url, "_blank", "noopener,noreferrer");
        setInfo("Open the Klout bot in Telegram, press Start, then come back.");
      } else {
        setErr("Telegram bot isn't configured yet. Coming in Phase 2.");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // Backend returns 503 when TELEGRAM_BOT_USERNAME isn't set — that's expected in Phase 0.
      setErr(/503|not configured/i.test(msg) ? "Telegram support is coming soon (Phase 2)." : msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionShell title="Telegram" subtitle="Get the same notifications as a chat message. Optional.">
      {contact?.telegramLinked ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ background: "rgba(61,220,151,0.10)", color: "#3ddc97", border: "1px solid rgba(61,220,151,0.30)", padding: "2px 8px", borderRadius: 999, fontSize: 10, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            Linked
          </span>
          <span style={{ fontSize: 13, color: "var(--ink-2)" }}>Your Klout bot is connected.</span>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <button
            onClick={connect}
            disabled={busy}
            style={{
              alignSelf: "flex-start",
              background: "transparent",
              color: "var(--ink-1)",
              border: "1px solid var(--line-2)",
              borderRadius: 10, padding: "10px 18px", fontSize: 13, fontWeight: 600,
              cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.6 : 1,
            }}
          >
            {busy ? "Loading…" : "Connect Telegram →"}
          </button>
          {info && <p style={{ margin: 0, fontSize: 12, color: "#3ddc97" }}>{info}</p>}
          {err && <p style={{ margin: 0, fontSize: 12, color: "var(--ink-3)" }}>{err}</p>}
        </div>
      )}
    </SectionShell>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
function PreferencesSection({
  contact,
  updatePref,
  isCreator,
}: {
  contact: api.NotificationContact | null;
  updatePref: (event: NotificationEvent, channel: NotifChannel, enabled: boolean) => Promise<void>;
  isCreator: boolean;
}) {
  // Currently we only expose Email and Telegram toggles in the UI.
  // In-app stays on by default (and is the most lightweight channel); exposing
  // it as a toggle would just confuse users — the only way to silence in-app is
  // to close the browser, which is implicit. Skip it from the grid.
  const visibleChannels: { key: NotifChannel; label: string }[] = useMemo(() => [
    { key: "email",    label: "Email" },
    { key: "telegram", label: "Telegram" },
  ], []);

  const resolved = (event: NotificationEvent, channel: NotifChannel): boolean => {
    const userPref = contact?.prefs?.[event]?.[channel];
    return typeof userPref === "boolean" ? userPref : DEFAULT_PREFS[event][channel];
  };

  return (
    <SectionShell title="Preferences" subtitle="Per event — defaults make sense for most people.">
      {isCreator && (
        <PrefsGroup
          title="Creator events"
          rows={CREATOR_EVENTS}
          channels={visibleChannels}
          resolved={resolved}
          updatePref={updatePref}
          telegramLinked={!!contact?.telegramLinked}
          emailVerified={!!contact?.emailVerified}
        />
      )}
      <div style={{ height: isCreator ? 24 : 0 }} />
      <PrefsGroup
        title="Investor events"
        rows={INVESTOR_EVENTS}
        channels={visibleChannels}
        resolved={resolved}
        updatePref={updatePref}
        telegramLinked={!!contact?.telegramLinked}
        emailVerified={!!contact?.emailVerified}
      />
      <div style={{ height: 24 }} />
      <PrefsGroup
        title="Marketplace events"
        rows={MARKETPLACE_EVENTS}
        channels={visibleChannels}
        resolved={resolved}
        updatePref={updatePref}
        telegramLinked={!!contact?.telegramLinked}
        emailVerified={!!contact?.emailVerified}
      />
      {!isCreator && (
        <p style={{ margin: "16px 0 0", fontSize: 11, color: "var(--ink-3)" }}>
          Creator events appear here once you finish creator onboarding.
        </p>
      )}
    </SectionShell>
  );
}

function PrefsGroup({
  title,
  rows,
  channels,
  resolved,
  updatePref,
  telegramLinked,
  emailVerified,
}: {
  title: string;
  rows: { event: NotificationEvent; label: string; description: string }[];
  channels: { key: NotifChannel; label: string }[];
  resolved: (e: NotificationEvent, c: NotifChannel) => boolean;
  updatePref: (e: NotificationEvent, c: NotifChannel, enabled: boolean) => Promise<void>;
  telegramLinked: boolean;
  emailVerified: boolean;
}) {
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  async function toggle(event: NotificationEvent, channel: NotifChannel, next: boolean) {
    const key = `${event}:${channel}`;
    setPendingKey(key);
    try { await updatePref(event, channel, next); }
    catch { /* hook reverts optimistic update */ }
    finally { setPendingKey(null); }
  }

  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginBottom: 10 }}>
        {title}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {/* Column headers */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 80px 80px", gap: 12, padding: "4px 0", fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", letterSpacing: "0.08em", textTransform: "uppercase" }}>
          <span></span>
          {channels.map((c) => <span key={c.key} style={{ textAlign: "center" }}>{c.label}</span>)}
        </div>
        {rows.map((row) => (
          <div
            key={row.event}
            style={{ display: "grid", gridTemplateColumns: "1fr 80px 80px", gap: 12, alignItems: "center", padding: "10px 0", borderTop: "1px solid var(--line-1)" }}
          >
            <div>
              <div style={{ fontSize: 13, color: "var(--ink-0)", fontWeight: 600 }}>{row.label}</div>
              <div style={{ fontSize: 11, color: "var(--ink-3)", marginTop: 2 }}>{row.description}</div>
            </div>
            {channels.map((c) => {
              const value = resolved(row.event, c.key);
              const key = `${row.event}:${c.key}`;
              const isPending = pendingKey === key;
              // Channel-level "disabled" hint: if telegram isn't linked or email isn't verified,
              // the toggle is still functional (saves the pref for later) but visually muted.
              const channelReady =
                c.key === "telegram" ? telegramLinked :
                c.key === "email"    ? emailVerified  : true;
              const labelText = `${value ? "Disable" : "Enable"} ${c.label} notifications for ${row.label}`;
              return (
                <div key={c.key} style={{ display: "flex", justifyContent: "center" }}>
                  <Toggle
                    on={value}
                    pending={isPending}
                    muted={!channelReady}
                    label={labelText}
                    onChange={(next) => toggle(row.event, c.key, next)}
                  />
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Toggle({
  on,
  pending,
  muted,
  label,
  onChange,
}: {
  on: boolean;
  pending: boolean;
  muted: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => !pending && onChange(!on)}
      aria-pressed={on}
      aria-label={label}
      title={label}
      style={{
        position: "relative",
        width: 38, height: 22, borderRadius: 999,
        background: on ? (muted ? "rgba(210,255,58,0.30)" : "var(--lime)") : "var(--bg-3)",
        border: "1px solid " + (on ? (muted ? "rgba(210,255,58,0.40)" : "var(--lime)") : "var(--line-2)"),
        cursor: pending ? "wait" : "pointer",
        transition: "all 0.15s",
        padding: 0,
        opacity: muted ? 0.7 : 1,
      }}
    >
      <span
        style={{
          position: "absolute", top: 2, left: on ? 18 : 2,
          width: 16, height: 16, borderRadius: "50%",
          background: on ? "#07080a" : "var(--ink-2)",
          transition: "left 0.15s",
        }}
      />
    </button>
  );
}
