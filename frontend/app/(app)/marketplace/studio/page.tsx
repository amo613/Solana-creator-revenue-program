"use client";

// Marketplace — Brand Studio: dashboard + create/fund wizard
// (ported from page-studio.jsx + page-studio-wizard.jsx; fund step signs the
// backend-built create_campaign instructions with the brand wallet).

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { usePrivy } from "@privy-io/react-auth";
import {
  getMktMyBrand, upsertMktBrand, uploadBrandLogo, createMktCampaign, fundInit, fundConfirm,
  createMktBundle, bundleFundInit, bundleFundConfirm,
  getMktHireCreators, getMktDiscoverCreators, inviteDiscoveryCreator, signAndSendInstructions, fmtUsdc, toRawUsdc,
  getMktCapabilities, MktBrand, MktCampaign, MktHireCreator,
  RequiredElements, MktCapabilities,
} from "@/lib/marketplace";
import { MPanel, MStatus, ModeBadge, Bar, Icon, Segmented, TASK_LABELS, BrandLogo } from "@/components/marketplace/ui";

type MyBrand = (MktBrand & { campaigns: MktCampaign[] }) | null;

export default function StudioPage() {
  const [brand, setBrand] = React.useState<MyBrand>(null);
  const [noBrand, setNoBrand] = React.useState(false);
  const [view, setView] = React.useState<"dashboard" | "wizard">("dashboard");
  const reload = React.useCallback(() => {
    getMktMyBrand().then((b) => { setBrand(b); setNoBrand(false); }).catch(() => setNoBrand(true));
  }, []);
  React.useEffect(reload, [reload]);

  if (noBrand) return <BrandOnboard onCreated={reload} />;
  if (!brand) return <div style={{ padding: 60, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>loading…</div>;
  if (view === "wizard") return <StudioWizard brand={brand} onExit={() => { setView("dashboard"); reload(); }} />;
  return <StudioDashboard brand={brand} onCreate={() => setView("wizard")} onChanged={reload} />;
}

// Logo picker used by BrandOnboard (create) and StudioDashboard (change later).
// logoUrl is the PERSISTED R2 url — a local preview alone is never "done", and the
// caller must stay locked while state === "uploading" (avatar-bug lesson, §20.6).
function useLogoUpload(onUploaded?: (url: string) => void) {
  const [logoUrl, setLogoUrl] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [state, setState] = React.useState<"idle" | "uploading" | "done" | "error">("idle");
  const [error, setError] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  async function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setError("JPG, PNG or WebP only."); setState("error"); return; }
    if (file.size > 10 * 1024 * 1024) { setError("Image must be under 10 MB."); setState("error"); return; }
    setError(""); setState("uploading");
    const reader = new FileReader();
    reader.onload = (ev) => setPreview(ev.target?.result as string);
    reader.readAsDataURL(file);
    try {
      const url = await uploadBrandLogo(file);
      setLogoUrl(url); setState("done");
      onUploaded?.(url);
    } catch (ex: any) {
      setLogoUrl(null); setState("error"); setError(ex.message || "Upload failed.");
    }
  }
  return { logoUrl, preview, state, error, inputRef, onFileChange, open: () => state !== "uploading" && inputRef.current?.click() };
}

function BrandOnboard({ onCreated }: { onCreated: () => void }) {
  const { user: privyUser } = usePrivy();
  const [name, setName] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [bio, setBio] = React.useState("");
  const [notificationEmail, setNotificationEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const logo = useLogoUpload();
  // Email autofill — mirror of the creator/agency onboarding (Privy email or Google email).
  const prefilled = React.useRef(false);
  React.useEffect(() => {
    if (prefilled.current) return;
    const e = privyUser?.email?.address ?? privyUser?.google?.email ?? null;
    if (e && !notificationEmail) { setNotificationEmail(e); prefilled.current = true; }
  }, [privyUser, notificationEmail]);
  return (
    <div style={{ maxWidth: 520, margin: "60px auto", padding: "0 32px" }}>
      <MPanel title="Create Your Brand Profile">
        <div style={{ padding: 20, display: "grid", gap: 14 }}>
          <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.55 }}>
            One profile, no KYC — fund campaigns with USDC from your wallet. Minimum campaign size $50.
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div onClick={logo.open}
              style={{ width: 64, height: 64, borderRadius: 14, cursor: logo.state === "uploading" ? "wait" : "pointer", overflow: "hidden", flexShrink: 0,
                border: `1px dashed ${logo.state === "error" ? "var(--down)" : "var(--line-1)"}`, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-2)" }}>
              {logo.preview
                ? <img src={logo.preview} alt="Logo" style={{ width: "100%", height: "100%", objectFit: "cover", opacity: logo.state === "uploading" ? 0.5 : 1 }} />
                : <span style={{ fontSize: 22, color: "var(--ink-3)" }}>+</span>}
            </div>
            <div style={{ fontSize: 12, color: "var(--ink-3)", lineHeight: 1.5 }}>
              Logo (optional) — JPG/PNG/WebP, max 10 MB.<br />
              {logo.state === "uploading" && <span style={{ color: "var(--info)" }}>Uploading…</span>}
              {logo.state === "done" && <span style={{ color: "var(--up)" }}>✓ Uploaded — click to change</span>}
              {logo.state === "error" && <span style={{ color: "var(--down)" }}>{logo.error || "Upload failed — try again"}</span>}
            </div>
            <input ref={logo.inputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={logo.onFileChange} style={{ display: "none" }} />
          </div>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Brand name"
            style={{ width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "10px 12px", color: "var(--ink-0)", fontSize: 13.5, outline: "none" }} />
          <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category (e.g. Sportswear, Web3, SaaS)"
            style={{ width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "10px 12px", color: "var(--ink-0)", fontSize: 13.5, outline: "none" }} />
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} placeholder="Short bio shown on your brand profile…"
            style={{ width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "10px 12px", color: "var(--ink-0)", fontSize: 13.5, outline: "none", resize: "vertical" }} />
          <input type="email" value={notificationEmail} onChange={(e) => setNotificationEmail(e.target.value)} placeholder="Notification email (deals, cooperation requests)"
            style={{ width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "10px 12px", color: "var(--ink-0)", fontSize: 13.5, outline: "none" }} />
          {/* submit locked while the logo upload is in flight — leaving mid-upload
              would lose the image (creator-onboarding avatar bug, §20.6) */}
          <button disabled={busy || !name.trim() || logo.state === "uploading"} className="btn btn-primary" style={{ justifyContent: "center" }}
            onClick={async () => {
              setBusy(true);
              try { await upsertMktBrand({ name: name.trim(), category: category.trim() || undefined, bio: bio.trim() || undefined, logoUrl: logo.logoUrl ?? undefined, notificationEmail: notificationEmail.trim() || undefined }); onCreated(); }
              catch (e: any) { setErr(e.message); } finally { setBusy(false); }
            }}>{busy ? "Creating…" : logo.state === "uploading" ? "Logo uploading…" : "Create brand profile"}</button>
          {err && <div style={{ fontSize: 11.5, color: "var(--down)", fontFamily: "var(--font-mono)" }}>{err}</div>}
        </div>
      </MPanel>
    </div>
  );
}

// Click-to-change brand logo in the dashboard header (covers brands created
// before the logo picker existed). Persists via the same upsert + reloads.
function DashboardLogo({ brand, onChanged }: { brand: NonNullable<MyBrand>; onChanged: () => void }) {
  const logo = useLogoUpload(async (url) => {
    try { await upsertMktBrand({ name: brand.name, logoUrl: url }); onChanged(); }
    catch { /* surfaced via state below on next try */ }
  });
  return (
    <div onClick={logo.open} title={logo.state === "uploading" ? "Uploading…" : "Change logo"}
      style={{ cursor: logo.state === "uploading" ? "wait" : "pointer", opacity: logo.state === "uploading" ? 0.5 : 1, lineHeight: 0 }}>
      {logo.preview
        ? <img src={logo.preview} alt={brand.name} style={{ width: 46, height: 46, borderRadius: 12, objectFit: "cover", border: "1px solid var(--line-1)" }} />
        : <BrandLogo brand={brand} size={46} />}
      <input ref={logo.inputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={logo.onFileChange} style={{ display: "none" }} />
    </div>
  );
}

function StudioDashboard({ brand, onCreate, onChanged }: { brand: NonNullable<MyBrand>; onCreate: () => void; onChanged: () => void }) {
  const all = brand.campaigns;
  const live = all.filter((c) => !["SETTLED", "REFUNDED", "DRAFT"].includes(c.status));
  const totalBudget = all.filter((c) => c.status !== "DRAFT").reduce((s, c) => s + Number(c.budgetUsdc), 0);

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <section style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1280, margin: "0 auto", padding: "32px 32px 22px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <DashboardLogo brand={brand} onChanged={onChanged} />
              <div>
                <h1 style={{ fontSize: 28, fontWeight: 500, letterSpacing: "-0.03em", margin: 0 }}>{brand.name} Studio</h1>
                <div style={{ fontSize: 12.5, color: "var(--ink-2)", fontFamily: "var(--font-mono)", marginTop: 5 }}>{brand.category ?? "Brand"} · campaigns fund into on-chain escrow</div>
              </div>
            </div>
            {/* Multi-Creator is now a step inside New Campaign (select >1 creator) — no separate page */}
            <button onClick={onCreate} className="btn btn-primary" style={{ padding: "10px 18px", fontSize: 14 }}><Icon.plus /> New Campaign</button>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, max-content)", marginTop: 22, background: "var(--bg-1)", border: "1px solid var(--line-1)", borderRadius: 8, width: "fit-content" }}>
            {[
              { k: "Committed", v: fmtUsdc(String(totalBudget)), c: "var(--up)" },
              { k: "Live Campaigns", v: live.length, c: "var(--ink-0)" },
              { k: "Total", v: all.length, c: "var(--ink-0)" },
            ].map((s, i) => (
              <div key={i} style={{ padding: "13px 22px", borderRight: i < 2 ? "1px solid var(--line-1)" : "none" }}>
                <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>{s.k}</div>
                <div className="mono tabular" style={{ fontSize: 20, fontWeight: 500, marginTop: 3, color: s.c }}>{s.v}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section style={{ maxWidth: 1280, margin: "24px auto 60px", padding: "0 32px", display: "flex", flexDirection: "column", gap: 20 }}>
        <MPanel title="Your Campaigns" right={<span style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>{all.length} total</span>}>
          {all.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>No campaigns yet — create your first one.</div>
          ) : (
            <div style={{ display: "grid", gap: 1, background: "var(--line-1)" }}>
              {all.map((c) => (
                <DashboardRow key={c.id} c={c} onChanged={onChanged} />
              ))}
            </div>
          )}
        </MPanel>
      </section>
    </div>
  );
}

function DashboardRow({ c, onChanged }: { c: MktCampaign; onChanged: () => void }) {
  const wallet = useWallet();
  const { connection } = useConnection();
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const isQuest = c.mode === "QUEST";

  const fund = async () => {
    setBusy(true); setErr("");
    try {
      const init = await fundInit(c.id);
      const sig = await signAndSendInstructions(wallet, connection, init.instructions);
      await new Promise((r) => setTimeout(r, 2500));
      await fundConfirm(c.id, sig);
      onChanged();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div style={{ background: "var(--bg-1)", padding: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
        <ModeBadge mode={c.mode} size="sm" />
        <Link href={`/marketplace/studio/${c.id}`} style={{ flex: 1, minWidth: 220, textDecoration: "none" }}>
          <div style={{ fontSize: 14, fontWeight: 500, color: "var(--ink-0)" }}>{c.title}</div>
          <div style={{ fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 3 }}>
            {isQuest ? `${c.winnerCount ?? 0} winners` : `${c.milestonesDef?.length ?? 0} milestones`}
            {c._counts?.applications != null ? ` · ${c._counts.applications} applicants` : ""}
          </div>
        </Link>
        <span className="mono tabular" style={{ fontSize: 15, fontWeight: 500 }}>{fmtUsdc(c.budgetUsdc)}</span>
        <MStatus status={c.status} size="sm" />
        {c.status === "DRAFT" && (
          <button disabled={busy || !wallet.connected} onClick={fund} className="btn btn-primary" style={{ padding: "8px 14px", fontSize: 12.5 }}>
            <Icon.wallet /> {busy ? "Signing & funding…" : `Fund ${fmtUsdc(String(Number(c.budgetUsdc) * (1 + c.feeBpsSnapshot / 10000)))} & launch`}
          </button>
        )}
      </div>
      {err && <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--down)", fontFamily: "var(--font-mono)" }}>{err}</div>}
    </div>
  );
}

// ═══ WIZARD ═══════════════════════════════════════════════════════════════════

const CATS = ["Tech", "Fitness", "Web3", "Gaming", "Lifestyle", "Film", "Education", "Beauty"];
const ELEMENT_LABEL: Record<string, string> = { hashtag: "Hashtag", cashtag: "Cashtag", mention: "Mention", link: "Link", media: "Media type" };
const ELEMENT_PH: Record<string, string> = { hashtag: "#Launch", cashtag: "$TICKER", mention: "@brand", link: "brand.com" };
const TASK_PARAM_PH: Record<string, string> = { FOLLOW: "@account", POST_HASHTAG: "#hashtag", POST_CASHTAG: "$cashtag", POST_MENTION: "@mention", POST_LINK: "brand.com", RETWEET: "post URL", QUOTE: "post URL", REPLY: "post URL", TELEGRAM_JOIN: "@group / invite link" };
// task types that need NO param field (just "do the action / post a video|image")
const NO_PARAM_TASKS = new Set(["POST_VIDEO", "POST_IMAGE"]);

// Robust http(s) URL check (CLICKS destinations) — real URL parse, not a loose regex.
function isHttpUrl(s: string): boolean {
  const t = (s || "").trim();
  if (!t || /\s/.test(t)) return false;
  try { const u = new URL(t); return (u.protocol === "http:" || u.protocol === "https:") && /\.[a-z]{2,}$/i.test(u.hostname); }
  catch { return false; }
}

function StudioWizard({ brand, onExit }: { brand: NonNullable<MyBrand>; onExit: () => void }) {
  const router = useRouter();
  const wallet = useWallet();
  const { connection } = useConnection();
  const [step, setStep] = React.useState(0);
  const [mode, setMode] = React.useState<"DEAL" | "QUEST">("DEAL");
  const [form, setForm] = React.useState({
    title: "", desc: "", cat: "Tech",
    platform: "X" as string,                 // DEAL = exactly one platform (P19)
    req: {} as RequiredElements,             // required content elements, each its own field (P1)
    minScore: "", minFollowers: "", endAt: "",
    // DEAL milestones: metric gate + threshold + amount (brand-escrow parity, P1)
    milestones: [{ metric: "POSTED" as string, threshold: "", amount: "", clickDestUrl: "", clickLocation: "" }],
    pool: "100", winnerCount: "10",
    tasks: [{ type: "POST_HASHTAG", platform: "X", param: "", minMetric: "", metricKey: "", clickDestUrl: "", clickLocation: "" }] as { type: string; platform: string; param: string; minMetric: string; metricKey: string; clickDestUrl: string; clickLocation: string }[],
    aiGuidelines: "",                        // optional non-binding vision hint (V2)
    invited: [] as string[], inviteMsg: "", openApply: true,
    // off-platform discovery picks (e.g. MrBeast) → outreach on fund, deal only on claim+accept
    discoveryInvited: [] as { platform: string; handle: string; displayName?: string }[],
  });
  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));
  const setReq = (k: keyof RequiredElements, v: string) => setForm((f) => ({ ...f, req: { ...f.req, [k]: v || undefined } }));
  const isQuest = mode === "QUEST";
  const steps = ["Type", "Brief", isQuest ? "Tasks & Pool" : "Milestones", "Creators", "Verification", "Fund & Launch"];

  // bundle = a DEAL with >1 invited creator → N 1:1 legs, one signature (P2)
  const isBundle = !isQuest && form.invited.length > 1;
  const perLeg = isQuest ? 0 : form.milestones.reduce((s, m) => s + Number(m.amount || 0), 0);
  const subtotal = isQuest ? Number(form.pool || 0) : perLeg * Math.max(1, isBundle ? form.invited.length : 1);
  const fee = subtotal * 0.05;
  const total = subtotal + fee;

  // ascending-threshold validation for metric milestones (brand-escrow rule)
  const msValid = isQuest || form.milestones.every((m, i) => {
    if (!(Number(m.amount) > 0)) return false;
    if (m.metric === "POSTED") return true;
    const t = Number(m.threshold);
    if (!(t > 0)) return false;
    // CLICKS additionally needs a valid destination URL + a placement location
    if (m.metric === "CLICKS") {
      if (!isHttpUrl(m.clickDestUrl)) return false;
      if (!m.clickLocation) return false;
    }
    // ascending only WITHIN the same metric — comparing LIKES vs VIEWS is meaningless (CodeRabbit)
    const prevSameMetric = form.milestones.slice(0, i).filter((x) => x.metric === m.metric).map((x) => Number(x.threshold));
    return prevSameMetric.every((p) => t > p);
  });

  const [state, setState] = React.useState<"idle" | "creating" | "signing" | "confirming" | "done" | "error">("idle");
  const [errMsg, setErrMsg] = React.useState("");
  const [campaignId, setCampaignId] = React.useState<string | null>(null);

  // Capability matrix — fetched from the backend (single source of truth, Option B).
  // The wizard body waits for it so the platform/metric/task dropdowns are never stale.
  const [caps, setCaps] = React.useState<MktCapabilities | null>(null);
  const [capsErr, setCapsErr] = React.useState(false);
  React.useEffect(() => { getMktCapabilities().then(setCaps).catch(() => setCapsErr(true)); }, []);

  // Quest LINK_CLICKS tasks need a valid dest URL + a supported placement + a positive
  // integer click goal — gate them frontend-side (mirrors msValid for deals) so the wizard
  // fails early instead of only at create-campaign after "Fund & launch" (CodeRabbit).
  const tasksValid = !isQuest || !caps || form.tasks.every((t) => {
    if (t.type !== "LINK_CLICKS") return true;
    const allowedLocs = caps.clickLocations[t.platform] ?? [];
    const goal = Number(t.minMetric);
    return isHttpUrl(t.clickDestUrl)
      && allowedLocs.some((o) => o.v === t.clickLocation)
      && Number.isSafeInteger(goal) && goal > 0;
  });

  const paramKeyFor = (type: string) =>
    type === "FOLLOW" ? "account" : type === "POST_HASHTAG" ? "hashtag" : type === "POST_CASHTAG" ? "cashtag"
    : type === "POST_MENTION" ? "mention" : type === "POST_LINK" ? "link" : ["RETWEET", "QUOTE", "REPLY"].includes(type) ? "post"
    : type === "TELEGRAM_JOIN" ? "account" : "keyword";

  // metric → label for the auto-generated milestone title (DealMilestone.title is required)
  const METRIC_TITLE: Record<string, string> = { POSTED: "Deliver the post", LIKES: "Likes", VIEWS: "Views", COMMENTS: "Comments", SHARES: "Shares", CLICKS: "Link clicks" };
  const milestonePayload = () =>
    form.milestones.filter((m) => Number(m.amount) > 0).map((m, i) => ({
      title: m.metric === "POSTED" ? `Milestone ${i + 1} — delivery` : `${METRIC_TITLE[m.metric]} ≥ ${Number(m.threshold).toLocaleString()}`,
      metric: m.metric,
      threshold: m.metric === "POSTED" ? undefined : String(Math.round(Number(m.threshold))),
      amountUsdc: toRawUsdc(m.amount),
      // CLICKS only: destination + placement location (backend mints the tracked link)
      ...(m.metric === "CLICKS" ? { clickDestUrl: (m.clickDestUrl || "").trim(), clickLocation: m.clickLocation } : {}),
    }));

  // Off-platform picks: outreach only (PendingInvite + resolve e-mail + Resend mail).
  // No money moves — the deal materialises only when they claim + accept. A bounced
  // e-mail must NEVER fail an already-funded campaign, so each call is isolated.
  const fireDiscoveryOutreach = async (tieCampaignId?: string) => {
    for (const d of form.discoveryInvited as { platform: string; handle: string }[]) {
      try {
        await inviteDiscoveryCreator(d.platform, d.handle, { message: form.inviteMsg || undefined, campaignId: tieCampaignId });
      } catch (e) {
        console.warn("[studio] discovery outreach failed for", d.platform, d.handle, e);
      }
    }
  };

  const launch = async () => {
    setErrMsg("");
    try {
      setState("creating");
      const reqElements = Object.fromEntries(Object.entries(form.req).filter(([, v]) => v)); // drop empties

      if (isBundle) {
        // DEAL bundle: N 1:1 legs (one per invited creator), same brief + milestones, ONE signature (P2)
        const legMs = milestonePayload();
        const { briefGroupId } = await createMktBundle({
          title: form.title, description: form.desc, category: form.cat,
          platforms: [form.platform], requiredElements: reqElements,
          endAt: form.endAt ? new Date(form.endAt).toISOString() : undefined,
          eligibilityMinScore: form.minScore ? Number(form.minScore) : undefined,
          eligibilityMinFollowers: form.minFollowers ? String(Number(form.minFollowers)) : undefined,
          inviteMsg: form.inviteMsg || undefined,
          legs: form.invited.map((h) => ({ handle: h, message: form.inviteMsg || undefined, milestones: legMs })),
        });
        setState("signing");
        const init = await bundleFundInit(briefGroupId);
        const sig = await signAndSendInstructions(wallet, connection, init.instructions);
        setState("confirming");
        await new Promise((r) => setTimeout(r, 2500));
        await bundleFundConfirm(briefGroupId, sig);
        // bundle = N distinct 1:1 legs; discovery picks have no leg yet → standing offer
        await fireDiscoveryOutreach();
        setCampaignId(null);
        setState("done");
        return;
      }

      const body: Record<string, unknown> = {
        mode, title: form.title, description: form.desc, category: form.cat,
        platforms: isQuest ? Array.from(new Set(form.tasks.map((t) => t.platform))) : [form.platform],
        requiredElements: isQuest ? undefined : reqElements,
        endAt: form.endAt ? new Date(form.endAt).toISOString() : undefined,
        eligibilityMinScore: form.minScore ? Number(form.minScore) : undefined,
        eligibilityMinFollowers: form.minFollowers ? String(Number(form.minFollowers)) : undefined,
        aiGuidelines: form.aiGuidelines || undefined, openApply: form.openApply,
        invites: form.invited.map((h) => ({ handle: h, message: form.inviteMsg || undefined })),
      };
      if (isQuest) {
        body.poolUsdc = toRawUsdc(form.pool);
        body.winnerCount = Number(form.winnerCount);
        body.questType = "FCFS";
        body.tasks = form.tasks.map((t) => {
          const params: Record<string, unknown> = {};
          if (t.type === "LINK_CLICKS") {
            params.clickDestUrl = (t.clickDestUrl || "").trim();
            params.clickLocation = t.clickLocation;
            params.minMetric = Number(t.minMetric);
          } else {
            if (!NO_PARAM_TASKS.has(t.type) && t.param) params[paramKeyFor(t.type)] = t.param;
            if (t.minMetric && t.metricKey) { params.minMetric = Number(t.minMetric); params.metricKey = t.metricKey; }
          }
          return { type: t.type, platform: t.platform, params };
        });
      } else {
        body.milestones = milestonePayload();
      }
      const { id } = await createMktCampaign(body);
      setCampaignId(id);

      setState("signing");
      const init = await fundInit(id);
      const sig = await signAndSendInstructions(wallet, connection, init.instructions);

      setState("confirming");
      await new Promise((r) => setTimeout(r, 2500));
      // echo the on-chain identity from fund-init so the backend persists it only after
      // verifying the tx landed (no DB index reserved on a cancelled signature)
      await fundConfirm(id, sig, { campaignPda: init.campaignPda, campaignIndex: init.campaignIndex, vaultAta: init.vaultAta });
      // single campaign → tie discovery invites to it so claim auto-creates the INVITED application
      await fireDiscoveryOutreach(id);
      setState("done");
    } catch (e: any) {
      setErrMsg(e.message); setState("error");
    }
  };

  const next = () => setStep((s) => Math.min(steps.length - 1, s + 1));
  const back = () => (step === 0 ? onExit() : setStep((s) => s - 1));
  const inp: React.CSSProperties = { width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "10px 12px", color: "var(--ink-0)", fontSize: 13.5, outline: "none" };

  if (!caps) {
    return (
      <div style={{ maxWidth: 1080, margin: "0 auto", padding: "60px 32px", textAlign: "center", color: capsErr ? "var(--down)" : "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 13 }}>
        {capsErr
          ? <>Couldn’t load campaign options. <a onClick={() => { setCapsErr(false); getMktCapabilities().then(setCaps).catch(() => setCapsErr(true)); }} style={{ color: "var(--lime)", cursor: "pointer" }}>Retry</a></>
          : "Loading campaign options…"}
      </div>
    );
  }

  return (
    <div style={{ background: "var(--bg-0)", minHeight: "100%" }}>
      <section style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1080, margin: "0 auto", padding: "20px 32px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: 11, color: "var(--lime)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.1em" }}>New Campaign</div>
            <div style={{ fontSize: 15, fontWeight: 500 }}>{brand.name} Studio</div>
          </div>
          <a onClick={onExit} style={{ cursor: "pointer", fontSize: 12.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>✕ Cancel</a>
        </div>
      </section>

      {/* stepper */}
      <section style={{ borderBottom: "1px solid var(--line-1)" }}>
        <div style={{ maxWidth: 1080, margin: "0 auto", padding: "14px 32px", display: "flex", alignItems: "center" }}>
          {steps.map((s, i) => (
            <React.Fragment key={s}>
              <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                <div style={{
                  width: 24, height: 24, borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                  background: i < step ? "var(--up-soft)" : i === step ? "var(--lime)" : "var(--bg-2)",
                  border: `1px solid ${i < step ? "var(--up)" : i === step ? "var(--lime)" : "var(--line-2)"}`,
                  color: i === step ? "#0a0c08" : i < step ? "var(--up)" : "var(--ink-3)",
                  fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 600,
                }}>{i < step ? <Icon.check /> : i + 1}</div>
                <span style={{ fontSize: 12.5, fontWeight: i === step ? 600 : 400, color: i === step ? "var(--ink-0)" : "var(--ink-3)", whiteSpace: "nowrap" }}>{s}</span>
              </div>
              {i < steps.length - 1 && <div style={{ flex: 1, height: 1, margin: "0 14px", background: i < step ? "var(--up)" : "var(--line-1)", opacity: 0.6 }} />}
            </React.Fragment>
          ))}
        </div>
      </section>

      <section style={{ maxWidth: 1080, margin: "28px auto 40px", padding: "0 32px", display: "grid", gridTemplateColumns: "1fr 320px", gap: 24, alignItems: "start" }}>
        <div className="panel" style={{ padding: 24 }}>
          {step === 0 && (
            <div>
              <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 22 }}>Choose a campaign type</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                {([
                  { v: "DEAL" as const, title: "Deal", tag: "1 brand → 1 creator", desc: "Hire a specific creator for a defined brief. Pay per milestone, released against verified deliverables.", accent: "#b79bf7" },
                  { v: "QUEST" as const, title: "Quest", tag: "1 brand → many creators", desc: "Fund a prize pool and let many creators complete social tasks. Winners split the pool via Merkle claims.", accent: "#3dd6ec" },
                ]).map((o) => {
                  const on = mode === o.v;
                  return (
                    <div key={o.v} onClick={() => setMode(o.v)} style={{ cursor: "pointer", padding: 18, borderRadius: 12, background: on ? `${o.accent}10` : "var(--bg-2)", border: `1.5px solid ${on ? o.accent : "var(--line-1)"}`, transition: "all .15s" }}>
                      <div style={{ fontSize: 18, fontWeight: 600 }}>{o.title}</div>
                      <div style={{ fontSize: 11, color: o.accent, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em", marginTop: 3 }}>{o.tag}</div>
                      <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 10, lineHeight: 1.5 }}>{o.desc}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {step === 1 && (
            <div style={{ display: "grid", gap: 18 }}>
              <div style={{ fontSize: 18, fontWeight: 500 }}>The brief</div>
              <input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Campaign title" style={inp} />
              <textarea value={form.desc} onChange={(e) => set("desc", e.target.value)} rows={4} placeholder="Describe the deliverable, tone, and any must-haves…" style={{ ...inp, resize: "vertical" }} />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <select value={form.cat} onChange={(e) => set("cat", e.target.value)} style={inp}>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
                <input type="date" value={form.endAt} onChange={(e) => set("endAt", e.target.value)} style={inp} />
              </div>
              {!isQuest && (
                <>
                  {/* DEAL = exactly ONE platform — verification reads only this one (P19) */}
                  <div>
                    <div style={{ fontSize: 12, color: "var(--ink-3)", marginBottom: 8, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Target platform</div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {caps.dealPlatforms.map((p) => {
                        const on = form.platform === p;
                        return <button key={p} onClick={() => setForm((f) => ({ ...f, platform: p, req: {} }))}
                          style={{ padding: "8px 14px", borderRadius: 6, border: `1px solid ${on ? "var(--lime)" : "var(--line-1)"}`, background: on ? "var(--lime-soft)" : "var(--bg-2)", color: on ? "var(--lime)" : "var(--ink-2)", fontSize: 12, fontWeight: 500, cursor: "pointer" }}>{p}</button>;
                      })}
                    </div>
                  </div>
                  {/* Required elements — each its OWN labelled field (brand-escrow parity, P1).
                      Only the fields the platform can verify are shown. */}
                  <div>
                    <div style={{ fontSize: 12, color: "var(--ink-3)", marginBottom: 8, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                      Required elements <span style={{ textTransform: "none", color: "var(--ink-4)" }}>— the creator's post must contain these (verified, not free text)</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                      {(caps.elementFields[form.platform] ?? []).map((k) => k === "media" ? (
                        <select key={k} value={form.req.media ?? ""} onChange={(e) => setReq("media", e.target.value)} style={inp}>
                          {(caps.mediaOptions[form.platform] ?? caps.mediaOptions.X).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                        </select>
                      ) : (
                        <div key={k} style={{ display: "flex", alignItems: "center", gap: 6, background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "0 10px" }}>
                          <span style={{ fontSize: 11, color: "var(--ink-4)", fontFamily: "var(--font-mono)", width: 58 }}>{ELEMENT_LABEL[k]}</span>
                          <input value={(form.req as any)[k] ?? ""} onChange={(e) => setReq(k, e.target.value)} placeholder={ELEMENT_PH[k]}
                            style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: "var(--ink-0)", fontSize: 13, padding: "10px 0", fontFamily: "var(--font-mono)" }} />
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <input value={form.minScore} onChange={(e) => set("minScore", e.target.value)} placeholder="Min Klout score (optional)" style={{ ...inp, fontFamily: "var(--font-mono)" }} />
                <input value={form.minFollowers} onChange={(e) => set("minFollowers", e.target.value)} placeholder="Min followers (optional)" style={{ ...inp, fontFamily: "var(--font-mono)" }} />
              </div>
            </div>
          )}

          {step === 2 && !isQuest && (
            <div>
              <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 4 }}>Milestones</div>
              <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginBottom: 18, lineHeight: 1.5 }}>
                Each tranche releases from escrow when its <strong>verifiable goal</strong> is met — delivery, or a metric threshold the platform API confirms. No free text.
              </div>
              <div style={{ display: "grid", gap: 10 }}>
                {form.milestones.map((m, i) => {
                  const opts = caps.metricOptions[form.platform] ?? caps.metricOptions.X;
                  const upd = (patch: any) => set("milestones", form.milestones.map((x, j) => j === i ? { ...x, ...patch } : x));
                  // IG: views only exist on video/Reel posts → picking VIEWS pins the brief's media to "video"
                  const viewsPinsVideo = (caps.viewsRequiresVideo ?? []).includes(form.platform);
                  // per-row validation (highlight the exact bad field, red — not one generic line)
                  const badAmount = !(Number(m.amount) > 0);
                  const prevSame = form.milestones.slice(0, i).filter((x) => x.metric === m.metric).map((x) => Number(x.threshold));
                  const badThreshold = m.metric !== "POSTED" && (!(Number(m.threshold) > 0) || prevSame.some((p) => Number(m.threshold) <= p));
                  const red = "1px solid var(--down)";
                  return (
                    <div key={i}>
                    <div style={{ display: "grid", gridTemplateColumns: "24px minmax(0,1fr) minmax(0,1fr) 130px 32px", gap: 8, alignItems: "center" }}>
                      <span className="mono" style={{ textAlign: "center", color: "var(--ink-2)", fontSize: 12 }}>{i + 1}</span>
                      <select value={m.metric} onChange={(e) => {
                        upd({ metric: e.target.value });
                        // pin required media to video when this platform's VIEWS only exist on videos
                        if (e.target.value === "VIEWS" && viewsPinsVideo && form.req.media !== "video") {
                          set("req", { ...form.req, media: "video" });
                        }
                      }} style={{ ...inp, minWidth: 0 }}>
                        {opts.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                      </select>
                      <input value={m.metric === "POSTED" ? "" : m.threshold} disabled={m.metric === "POSTED"}
                        onChange={(e) => upd({ threshold: e.target.value })} placeholder={m.metric === "POSTED" ? "—" : "threshold"}
                        style={{ ...inp, minWidth: 0, fontFamily: "var(--font-mono)", opacity: m.metric === "POSTED" ? 0.4 : 1, ...(badThreshold ? { border: red } : {}) }} />
                      <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 0, overflow: "hidden", background: "var(--bg-2)", border: badAmount ? red : "1px solid var(--line-1)", borderRadius: 6, padding: "0 10px" }}>
                        <span style={{ color: "var(--ink-4)", fontFamily: "var(--font-mono)", fontSize: 12, flexShrink: 0 }}>$</span>
                        <input value={m.amount} onChange={(e) => upd({ amount: e.target.value })} placeholder="USDC" inputMode="decimal"
                          style={{ flex: 1, minWidth: 0, width: "100%", background: "transparent", border: "none", outline: "none", color: "var(--ink-0)", fontFamily: "var(--font-mono)", fontSize: 13, textAlign: "right", padding: "10px 0" }} />
                      </div>
                      <button onClick={() => set("milestones", form.milestones.filter((_, j) => j !== i))} disabled={form.milestones.length <= 1}
                        style={{ width: 32, height: 32, borderRadius: 6, border: "1px solid var(--line-1)", background: "var(--bg-2)", color: "var(--ink-3)", cursor: "pointer", flexShrink: 0 }}>✕</button>
                    </div>
                    {(badAmount || badThreshold) && (
                      <div style={{ fontSize: 11, color: "var(--down)", fontFamily: "var(--font-mono)", marginTop: 4, paddingLeft: 32 }}>
                        {badAmount ? "Amount must be > 0." : `${m.metric} threshold must be higher than the previous ${m.metric} tier (the same metric ascends; different metrics are independent).`}
                      </div>
                    )}
                    {m.metric === "VIEWS" && viewsPinsVideo && (
                      <div style={{ fontSize: 11, color: "var(--info)", fontFamily: "var(--font-mono)", marginTop: 4, paddingLeft: 32 }}>
                        Views only exist on video/Reel posts here — the brief’s media type is set to “video”.
                      </div>
                    )}
                    {m.metric === "CLICKS" && (
                      <>
                        <div style={{ display: "grid", gridTemplateColumns: "24px minmax(0,1fr) 170px 32px", gap: 8, alignItems: "center", marginTop: 6 }}>
                          <span />
                          <input value={m.clickDestUrl} onChange={(e) => upd({ clickDestUrl: e.target.value })} placeholder="https://your-landing-page.com"
                            style={{ ...inp, minWidth: 0, ...(m.clickDestUrl && !isHttpUrl(m.clickDestUrl) ? { border: red } : {}) }} />
                          <select value={m.clickLocation} onChange={(e) => upd({ clickLocation: e.target.value })} style={{ ...inp, minWidth: 0 }}>
                            <option value="">Where? *</option>
                            {(caps.clickLocations[form.platform] ?? caps.clickLocations.X).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                          </select>
                          <span />
                        </div>
                        <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 4, paddingLeft: 32 }}>
                          We mint a tracked <span style={{ color: "var(--lime)" }}>klout.online/l/…</span> link the creator places; unique, bot-filtered clicks count toward the threshold.
                        </div>
                      </>
                    )}
                    </div>
                  );
                })}
              </div>
              {/* tranche distribution bar (brand-escrow pattern) */}
              <div style={{ marginTop: 16, padding: 14, background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: 12 }}>
                  <span style={{ color: "var(--ink-2)" }}>Tranche distribution{isBundle ? " (per creator)" : ""}</span>
                  <span className="mono tabular" style={{ color: "var(--lime)", fontWeight: 600 }}>${perLeg.toLocaleString()} / creator</span>
                </div>
                <div style={{ display: "flex", gap: 3, height: 30, borderRadius: 6, overflow: "hidden" }}>
                  {form.milestones.map((m, i) => {
                    const cols = ["#d2ff3a", "#3ddc97", "#6aa0ff", "#c084fc", "#fb923c"];
                    return <div key={i} style={{ flex: Number(m.amount) || 0.01, background: cols[i % cols.length], display: "grid", placeItems: "center", fontSize: 10, fontWeight: 700, color: "#07080a", fontFamily: "var(--font-mono)" }}>{m.metric === "POSTED" ? "post" : Number(m.threshold || 0).toLocaleString()}</div>;
                  })}
                </div>
              </div>
              <button onClick={() => set("milestones", [...form.milestones, { metric: "POSTED", threshold: "", amount: "", clickDestUrl: "", clickLocation: "" }])} className="btn btn-ghost" style={{ marginTop: 12, padding: "8px 14px", fontSize: 12.5 }} disabled={form.milestones.length >= 10}><Icon.plus /> Add milestone</button>
              <div style={{ marginTop: 8, fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Different metrics (e.g. 100 likes, then 5 comments) can be mixed freely — only the same metric has to ascend.</div>
            </div>
          )}

          {step === 2 && isQuest && (
            <div>
              <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 18 }}>Tasks & pool</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 18 }}>
                <input value={form.pool} onChange={(e) => set("pool", e.target.value)} placeholder="Prize pool (USDC)" style={{ ...inp, fontFamily: "var(--font-mono)" }} />
                <input value={form.winnerCount} onChange={(e) => set("winnerCount", e.target.value)} placeholder="Winners" style={{ ...inp, fontFamily: "var(--font-mono)" }} />
              </div>
              <div style={{ padding: "10px 14px", background: "var(--lime-soft)", border: "1px solid rgba(210,255,58,0.2)", borderRadius: 8, marginBottom: 18, display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span style={{ color: "var(--ink-1)" }}>Each winner receives</span>
                <span className="mono tabular" style={{ color: "var(--lime)", fontWeight: 600 }}>${(Number(form.pool || 0) / Math.max(1, Number(form.winnerCount || 1))).toFixed(2)} USDC</span>
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-3)", marginBottom: 8, fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Required tasks <span style={{ textTransform: "none", color: "var(--ink-4)" }}>— only what the platform can verify</span></div>
              <div style={{ display: "grid", gap: 10 }}>
                {form.tasks.map((t, i) => {
                  const typeOpts = caps.taskOptions[t.platform] ?? [];
                  const isClicks = t.type === "LINK_CLICKS";
                  const metricOpts = (caps.metricOptions[t.platform] ?? []).filter((o) => o.v !== "POSTED" && o.v !== "CLICKS");
                  const needsParam = !NO_PARAM_TASKS.has(t.type) && t.type !== "TELEGRAM_JOIN" && !isClicks;
                  const clickLocs = caps.clickLocations[t.platform] ?? caps.clickLocations.X;
                  const upd = (patch: any) => set("tasks", form.tasks.map((x, j) => j === i ? { ...x, ...patch } : x));
                  return (
                    <div key={i} style={{ display: "grid", gap: 6, padding: 10, background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <select value={t.platform} onChange={(e) => { const p = e.target.value; upd({ platform: p, type: (caps.taskOptions[p] ?? ["FOLLOW"])[0], param: "", minMetric: "", metricKey: "", clickDestUrl: "", clickLocation: "" }); }} style={{ ...inp, width: 116 }}>
                          {Object.keys(caps.taskOptions).filter((p) => (caps.taskOptions[p] ?? []).length > 0).map((p) => <option key={p}>{p}</option>)}
                        </select>
                        <select value={t.type} onChange={(e) => upd({ type: e.target.value, param: "" })} style={{ ...inp, flex: 1 }}>
                          {typeOpts.map((tt) => <option key={tt} value={tt}>{TASK_LABELS[tt] ?? tt}</option>)}
                        </select>
                        <button onClick={() => set("tasks", form.tasks.filter((_, j) => j !== i))} disabled={form.tasks.length <= 1}
                          style={{ width: 32, height: 32, borderRadius: 6, border: "1px solid var(--line-1)", background: "var(--bg-1)", color: "var(--ink-3)", cursor: "pointer", flexShrink: 0 }}>✕</button>
                      </div>
                      {needsParam && (
                        <input value={t.param} onChange={(e) => upd({ param: e.target.value })} placeholder={TASK_PARAM_PH[t.type] ?? "value"} style={{ ...inp, fontFamily: "var(--font-mono)" }} />
                      )}
                      {/* optional metric goal — only on platforms that expose a metric */}
                      {metricOpts.length > 0 && needsParam && (
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          <select value={t.metricKey} onChange={(e) => upd({ metricKey: e.target.value })} style={{ ...inp, width: 150 }}>
                            <option value="">No metric goal</option>
                            {metricOpts.map((o) => <option key={o.v} value={o.v}>min {o.label}</option>)}
                          </select>
                          {t.metricKey && <input value={t.minMetric} onChange={(e) => upd({ minMetric: e.target.value })} placeholder="threshold" style={{ ...inp, width: 130, fontFamily: "var(--font-mono)" }} />}
                        </div>
                      )}
                      {/* CLICKS task: destination URL + placement + click goal (we mint a per-creator tracked link) */}
                      {isClicks && (
                        <>
                          <input value={t.clickDestUrl} onChange={(e) => upd({ clickDestUrl: e.target.value })} placeholder="https://your-landing-page.com" style={{ ...inp, fontFamily: "var(--font-mono)" }} />
                          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                            <select value={t.clickLocation} onChange={(e) => upd({ clickLocation: e.target.value })} style={{ ...inp, width: 180 }}>
                              <option value="">Where? *</option>
                              {clickLocs.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                            </select>
                            <input value={t.minMetric} onChange={(e) => upd({ minMetric: e.target.value })} placeholder="clicks to win" style={{ ...inp, width: 130, fontFamily: "var(--font-mono)" }} />
                          </div>
                          <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>Each winner places their unique <span style={{ color: "var(--lime)" }}>klout.online/l/…</span> link; unique bot-filtered clicks count.</div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              <button onClick={() => set("tasks", [...form.tasks, { type: "POST_HASHTAG", platform: "X", param: "", minMetric: "", metricKey: "", clickDestUrl: "", clickLocation: "" }])} className="btn btn-ghost" style={{ marginTop: 12, padding: "8px 14px", fontSize: 12.5 }}><Icon.plus /> Add task</button>
            </div>
          )}

          {step === 3 && <StepCreators form={form} set={set} isQuest={isQuest} />}

          {step === 4 && (
            <div style={{ display: "grid", gap: 16 }}>
              <div style={{ fontSize: 18, fontWeight: 500 }}>Verification — deterministic, no AI decisions</div>
              <div style={{ display: "grid", gap: 9 }}>
                {[
                  "Post is fetched live from the platform API (must exist)",
                  "Required tags / mentions are found in the post content",
                  "Telegram joins are confirmed via the bot (getChatMember)",
                  "Metric thresholds are compared as plain numbers",
                ].map((t, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, color: "var(--ink-1)" }}>
                    <span style={{ width: 16, height: 16, borderRadius: 4, background: "var(--up-soft)", color: "var(--up)", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon.check /></span>
                    {t}
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-3)", lineHeight: 1.55, fontFamily: "var(--font-mono)" }}>
                Every check is a binary API fact — money only moves when all checks pass.
                Deal milestones additionally enter a challenge window where YOU can dispute before auto-release.
              </div>
            </div>
          )}

          {step === 5 && (
            <div>
              {state === "done" ? (
                <div style={{ textAlign: "center", padding: "20px 0" }}>
                  <div style={{ width: 64, height: 64, borderRadius: 999, margin: "0 auto", background: "var(--up-soft)", border: "1px solid var(--up)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--up)" }}><span style={{ transform: "scale(2)" }}><Icon.check /></span></div>
                  <div style={{ fontSize: 22, fontWeight: 600, marginTop: 18 }}>Campaign is live</div>
                  <div style={{ fontSize: 13.5, color: "var(--ink-2)", marginTop: 8, maxWidth: 380, margin: "8px auto 0", lineHeight: 1.5 }}>
                    ${total.toLocaleString()} USDC locked in escrow. {(form.invited.length + form.discoveryInvited.length) > 0
                      ? `${form.invited.length + form.discoveryInvited.length} invite(s) sent${form.discoveryInvited.length > 0 ? ` (${form.discoveryInvited.length} via e-mail to off-platform creators)` : ""}.`
                      : "Creators can now apply."}
                  </div>
                  <div style={{ marginTop: 22 }}>
                    <button onClick={() => router.push(campaignId ? `/marketplace/campaigns/${campaignId}` : "/marketplace")} className="btn btn-primary" style={{ padding: "10px 20px" }}>View in Marketplace</button>
                  </div>
                </div>
              ) : (
                <div>
                  <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 18 }}>Fund & launch</div>
                  <div style={{ display: "grid", gap: 1, background: "var(--line-1)", border: "1px solid var(--line-1)", borderRadius: 10, overflow: "hidden", marginBottom: 18 }}>
                    {[
                      { k: isQuest ? "Prize pool" : "Deal budget", v: `$${subtotal.toLocaleString()}` },
                      { k: "Platform fee (5%, on-top)", v: `+ $${fee.toLocaleString()}` },
                    ].map((r, i) => (
                      <div key={i} style={{ background: "var(--bg-1)", padding: "13px 16px", display: "flex", justifyContent: "space-between", fontSize: 13.5 }}>
                        <span style={{ color: "var(--ink-2)" }}>{r.k}</span><span className="mono tabular">{r.v}</span>
                      </div>
                    ))}
                    <div style={{ background: "var(--bg-2)", padding: "15px 16px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ fontSize: 14, fontWeight: 600 }}>Total to fund</span>
                      <span className="mono tabular" style={{ fontSize: 22, fontWeight: 600, color: "var(--lime)" }}>${total.toLocaleString()} <span style={{ fontSize: 12, color: "var(--ink-2)" }}>USDC</span></span>
                    </div>
                  </div>
                  <button onClick={launch} disabled={state !== "idle" && state !== "error" || !wallet.connected || subtotal < 50 || !msValid || !tasksValid || (isBundle && form.invited.length < 2)} className="btn btn-primary" style={{ width: "100%", justifyContent: "center", padding: 13, fontSize: 14.5 }}>
                    {state === "creating" ? "Creating campaign…" : state === "signing" ? "Sign in your wallet…" : state === "confirming" ? "Confirming on-chain…" : <><Icon.wallet /> Fund ${total.toLocaleString()} & launch campaign</>}
                  </button>
                  {!wallet.connected && <div style={{ marginTop: 10, fontSize: 11.5, color: "var(--warn)", fontFamily: "var(--font-mono)", textAlign: "center" }}>Connect your wallet to fund.</div>}
                  {subtotal < 50 && <div style={{ marginTop: 10, fontSize: 11.5, color: "var(--warn)", fontFamily: "var(--font-mono)", textAlign: "center" }}>Minimum campaign size is $50 USDC.</div>}
                  {state === "error" && <div style={{ marginTop: 10, fontSize: 11.5, color: "var(--down)", fontFamily: "var(--font-mono)" }}>{errMsg}</div>}
                  <div style={{ fontSize: 11, color: "var(--ink-3)", textAlign: "center", marginTop: 12, fontFamily: "var(--font-mono)" }}>Solana Devnet · USDC · funds release only on verified deliverables</div>
                </div>
              )}
            </div>
          )}

          {/* Back is available on EVERY step (incl. Fund & Launch); Continue only before the last */}
          {state !== "done" && (
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 28, paddingTop: 20, borderTop: "1px solid var(--line-1)" }}>
              <button onClick={back} disabled={state !== "idle" && state !== "error"} className="btn btn-ghost" style={{ padding: "9px 16px" }}>{step === 0 ? "Cancel" : "← Back"}</button>
              {step < 5 && <button onClick={next} disabled={step === 2 && (isQuest ? !tasksValid : !msValid)} className="btn btn-primary" style={{ padding: "9px 18px", opacity: step === 2 && (isQuest ? !tasksValid : !msValid) ? 0.4 : 1 }}>Continue →</button>}
            </div>
          )}
        </div>

        {/* summary sidebar */}
        <div className="panel" style={{ padding: 18, position: "sticky", top: 70 }}>
          <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>Campaign Summary</div>
          <ModeBadge mode={mode} size="sm" />
          <div style={{ fontSize: 15, fontWeight: 500, color: form.title ? "var(--ink-0)" : "var(--ink-4)", lineHeight: 1.3, marginTop: 12 }}>{form.title || "Untitled campaign"}</div>
          {(form.invited.length + form.discoveryInvited.length) > 0 && (
            <div style={{ fontSize: 11, color: "var(--info)", fontFamily: "var(--font-mono)", marginTop: 10 }}>
              {form.invited.length + form.discoveryInvited.length} creator{(form.invited.length + form.discoveryInvited.length) > 1 ? "s" : ""} will be invited on launch
              {form.discoveryInvited.length > 0 ? ` · ${form.discoveryInvited.length} off-platform (e-mail)` : ""}
            </div>
          )}
          <div style={{ display: "grid", gap: 8, marginTop: 16, padding: 13, background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}><span style={{ color: "var(--ink-2)" }}>{isQuest ? "Prize pool" : "Milestone total"}</span><span className="mono tabular">${subtotal.toLocaleString()}</span></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}><span style={{ color: "var(--ink-2)" }}>Platform fee (5%)</span><span className="mono tabular" style={{ color: "var(--ink-2)" }}>+${fee.toLocaleString()}</span></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, paddingTop: 8, borderTop: "1px solid var(--line-1)", fontWeight: 600 }}><span>You fund</span><span className="mono tabular" style={{ color: "var(--lime)" }}>${total.toLocaleString()}</span></div>
          </div>
          <div style={{ fontSize: 11, color: "var(--ink-3)", marginTop: 12, lineHeight: 1.5, fontFamily: "var(--font-mono)" }}>Funds lock in an on-chain escrow vault. Released only against verified deliverables.</div>
        </div>
      </section>
    </div>
  );
}

// Step 3 — invite creators from the platform roster (search + personal message)
type DiscoverRow = Awaited<ReturnType<typeof getMktDiscoverCreators>>[number];

function StepCreators({ form, set, isQuest }: { form: any; set: (k: string, v: unknown) => void; isQuest: boolean }) {
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const [roster, setRoster] = React.useState<MktHireCreator[]>([]);
  const [discover, setDiscover] = React.useState<DiscoverRow[]>([]);
  React.useEffect(() => {
    const t = setTimeout(() => getMktHireCreators({ q: q || undefined }).then(setRoster).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  // off-platform pool: fetched once, filtered client-side (no q param on that endpoint)
  React.useEffect(() => { getMktDiscoverCreators().then(setDiscover).catch(() => {}); }, []);

  const discInvited: { platform: string; handle: string; displayName?: string }[] = form.discoveryInvited;
  const isDiscPicked = (d: { platform: string; handle: string }) =>
    discInvited.some((x) => x.platform === d.platform && x.handle === d.handle);

  const matches = roster.filter((x) => !form.invited.includes(x.handle));
  // discovery matches only when the user is actually searching (avoid dumping the whole pool)
  const ql = q.trim().toLowerCase();
  const discMatches = ql.length < 2 ? [] : discover.filter((d) => {
    if (isDiscPicked(d)) return false;
    const hay = `${d.handle} ${d.displayName ?? ""} ${d.category ?? ""}`.toLowerCase();
    return hay.includes(ql);
  }).slice(0, 12);

  const inp: React.CSSProperties = { width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "10px 12px", color: "var(--ink-0)", fontSize: 13.5, outline: "none" };
  const hasInvites = form.invited.length > 0 || discInvited.length > 0;

  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 6 }}>Invite creators</div>
      <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.5, marginBottom: 18 }}>
        {isQuest ? "Optional — quests are open to everyone who qualifies, but you can personally invite creators. They get notified the moment the quest goes live."
          : "Optional — invite creators on Klout, or reach out to creators who aren’t here yet (we e-mail them an offer to claim their profile)."}
      </div>

      <div style={{ position: "relative" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--bg-2)", border: `1px solid ${open ? "var(--lime)" : "var(--line-1)"}`, borderRadius: 8, padding: "10px 13px" }}>
          <Icon.search />
          <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
            placeholder="Search creators — name, handle, category (on & off Klout)…"
            style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: "var(--ink-0)", fontSize: 13.5 }} />
          <span style={{ fontSize: 10.5, color: "var(--ink-4)", fontFamily: "var(--font-mono)" }}>{roster.length} on platform</span>
        </div>
        {open && (
          <>
            <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 50 }} />
            <div className="panel" style={{ position: "absolute", left: 0, right: 0, top: "calc(100% + 6px)", zIndex: 60, maxHeight: 300, overflowY: "auto", boxShadow: "0 18px 50px rgba(0,0,0,0.55)" }}>
              {matches.length === 0 && discMatches.length === 0 && (
                <div style={{ padding: "18px 16px", fontSize: 12.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textAlign: "center" }}>
                  {ql.length < 2 ? "Type to search creators…" : `No creators match “${q}”`}
                </div>
              )}
              {matches.slice(0, 12).map((cr) => (
                <a key={`on-${cr.handle}`} onClick={() => { set("invited", [...form.invited, cr.handle]); setQ(""); setOpen(false); }}
                  style={{ display: "flex", alignItems: "center", gap: 11, padding: "10px 14px", cursor: "pointer", borderBottom: "1px solid var(--line-1)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}>
                  <div className="avatar" style={{ width: 30, height: 30, fontSize: 13 }}>
                    {cr.avatarUrl ? <img src={cr.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : cr.displayName[0]}
                  </div>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{cr.displayName}</span>
                      <span className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>${cr.handle}</span>
                    </span>
                    <span style={{ display: "block", fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 2 }}>{cr.category ?? ""} · {cr.dealsCompleted} deals</span>
                  </span>
                  <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", padding: "2px 7px", borderRadius: 3, background: cr.score >= 700 ? "var(--up-soft)" : "var(--bg-2)", color: cr.score >= 700 ? "var(--up)" : "var(--ink-2)", border: "1px solid var(--line-2)" }}>score {cr.score}</span>
                  <span style={{ color: "var(--lime)", fontSize: 14, fontWeight: 600 }}>+</span>
                </a>
              ))}
              {discMatches.length > 0 && (
                <div style={{ padding: "7px 14px 5px", fontSize: 9.5, letterSpacing: 0.6, textTransform: "uppercase", color: "var(--ink-4)", fontFamily: "var(--font-mono)", background: "var(--bg-2)", borderBottom: "1px solid var(--line-1)" }}>
                  Not on Klout yet — we’ll e-mail an offer
                </div>
              )}
              {discMatches.map((d) => (
                <a key={`off-${d.platform}-${d.handle}`}
                  onClick={() => { set("discoveryInvited", [...discInvited, { platform: d.platform, handle: d.handle, displayName: d.displayName ?? undefined }]); setQ(""); setOpen(false); }}
                  style={{ display: "flex", alignItems: "center", gap: 11, padding: "10px 14px", cursor: "pointer", borderBottom: "1px solid var(--line-1)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-2)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}>
                  <div className="avatar" style={{ width: 30, height: 30, fontSize: 13 }}>
                    {d.avatarUrl ? <img src={d.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : (d.displayName ?? d.handle)[0]}
                  </div>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <span style={{ fontSize: 13, fontWeight: 600 }}>{d.displayName ?? d.handle}</span>
                      <span className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>@{d.handle}</span>
                    </span>
                    <span style={{ display: "block", fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)", marginTop: 2 }}>{d.platform}{d.category ? ` · ${d.category}` : ""}{d.followers ? ` · ${d.followers} followers` : ""}</span>
                  </span>
                  {d.score != null && <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", padding: "2px 7px", borderRadius: 3, background: "var(--bg-2)", color: "var(--ink-2)", border: "1px solid var(--line-2)" }}>score {d.score}</span>}
                  <span style={{ fontSize: 10, fontFamily: "var(--font-mono)", padding: "2px 7px", borderRadius: 3, background: "var(--bg-2)", color: "var(--info)", border: "1px solid var(--line-2)" }}>invite</span>
                </a>
              ))}
            </div>
          </>
        )}
      </div>

      {hasInvites ? (
        <div style={{ display: "grid", gap: 8, marginTop: 16 }}>
          {form.invited.map((h: string) => (
            <div key={h} style={{ display: "flex", alignItems: "center", gap: 11, padding: "10px 13px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>${h}</span>
              <span style={{ flex: 1, fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>on Klout · notified on launch</span>
              <button onClick={() => set("invited", form.invited.filter((x: string) => x !== h))}
                style={{ width: 28, height: 28, borderRadius: 6, border: "1px solid var(--line-1)", background: "var(--bg-1)", color: "var(--ink-3)", cursor: "pointer" }}>✕</button>
            </div>
          ))}
          {discInvited.map((d) => (
            <div key={`${d.platform}-${d.handle}`} style={{ display: "flex", alignItems: "center", gap: 11, padding: "10px 13px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>{d.displayName ?? `@${d.handle}`}</span>
              <span style={{ fontSize: 9.5, fontFamily: "var(--font-mono)", padding: "1px 6px", borderRadius: 3, background: "var(--bg-1)", color: "var(--info)", border: "1px solid var(--line-2)" }}>{d.platform} · off-platform</span>
              <span style={{ flex: 1, fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>we’ll e-mail an offer to claim · deal on accept</span>
              <button onClick={() => set("discoveryInvited", discInvited.filter((x) => !(x.platform === d.platform && x.handle === d.handle)))}
                style={{ width: 28, height: 28, borderRadius: 6, border: "1px solid var(--line-1)", background: "var(--bg-1)", color: "var(--ink-3)", cursor: "pointer" }}>✕</button>
            </div>
          ))}
          <textarea value={form.inviteMsg} onChange={(e) => set("inviteMsg", e.target.value)} rows={3} placeholder={'Personal message — e.g. "We loved your last film…" (optional, shown in every invite)'}
            style={{ ...inp, resize: "vertical", marginTop: 8 }} />
        </div>
      ) : (
        <div style={{ marginTop: 16, padding: "16px 18px", border: "1px dashed var(--line-2)", borderRadius: 8, fontSize: 12.5, color: "var(--ink-3)", textAlign: "center", fontFamily: "var(--font-mono)" }}>
          No invites yet — {isQuest ? "the quest will simply be open to all who qualify." : "the deal will rely on open applications."}
        </div>
      )}

      {!isQuest && (
        <label style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 18, padding: "12px 14px", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 8, cursor: "pointer", fontSize: 12.5, color: "var(--ink-1)" }}>
          <input type="checkbox" checked={form.openApply} onChange={(e) => set("openApply", e.target.checked)} style={{ accentColor: "#d2ff3a" }} />
          Also list publicly — any eligible creator can apply alongside your invites
        </label>
      )}
    </div>
  );
}
