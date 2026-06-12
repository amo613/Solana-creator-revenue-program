"use client";

// Invite modal (§5.1/§10): brand picks one of their FUNDED deal campaigns +
// an optional personal message → Application.initiatedBy=BRAND; the creator
// gets email/TG/in-app and accepts/declines in My Deals.

import React from "react";
import { useRouter } from "next/navigation";
import { getMktMyBrand, inviteCreator, fmtUsdc, MktCampaign } from "@/lib/marketplace";
import { Icon } from "@/components/marketplace/ui";

export function InviteModal({ creator, onClose }: {
  creator: { handle: string; displayName: string; avatarUrl?: string | null; hireRateUsdc?: string | null };
  onClose: () => void;
}) {
  const router = useRouter();
  const [campaigns, setCampaigns] = React.useState<MktCampaign[] | null>(null);
  const [campId, setCampId] = React.useState<string>("");
  const [msg, setMsg] = React.useState("");
  const [state, setState] = React.useState<"idle" | "busy" | "sent" | "error">("idle");
  const [errMsg, setErrMsg] = React.useState("");

  React.useEffect(() => {
    getMktMyBrand()
      .then((b) => {
        const open = b.campaigns.filter((c) => c.mode === "DEAL" && c.status === "FUNDED");
        setCampaigns(open);
        if (open[0]) setCampId(open[0].id);
      })
      .catch(() => setCampaigns([]));
  }, []);

  const send = async () => {
    if (!campId) return;
    setState("busy");
    try {
      await inviteCreator(campId, { handle: creator.handle, message: msg.trim() || undefined });
      setState("sent");
    } catch (e: any) { setErrMsg(e.message); setState("error"); }
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(5,6,8,0.7)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div onClick={(e) => e.stopPropagation()} className="panel" style={{ width: "min(460px, 100%)", padding: 22 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
            <div className="avatar" style={{ width: 36, height: 36, fontSize: 15 }}>
              {creator.avatarUrl ? <img src={creator.avatarUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : creator.displayName[0]}
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, letterSpacing: "-0.01em" }}>Invite {creator.displayName}</div>
              {creator.hireRateUsdc && <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)" }}>suggested rate {fmtUsdc(creator.hireRateUsdc)}</div>}
            </div>
          </div>
          <a onClick={onClose} style={{ cursor: "pointer", color: "var(--ink-3)", fontSize: 14, fontFamily: "var(--font-mono)" }}>✕</a>
        </div>

        {state === "sent" ? (
          <div style={{ textAlign: "center", padding: "12px 0 4px" }}>
            <div style={{ width: 54, height: 54, borderRadius: 999, margin: "0 auto", background: "var(--up-soft)", border: "1px solid var(--up)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--up)" }}><span style={{ transform: "scale(1.7)" }}><Icon.check /></span></div>
            <div style={{ fontSize: 16, fontWeight: 600, marginTop: 14 }}>Invitation sent</div>
            <div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 6, lineHeight: 1.55, maxWidth: 340, margin: "6px auto 0" }}>
              {creator.displayName} was notified — with links to the campaign and your brand profile — and can accept or decline in My Deals.
            </div>
            <button onClick={onClose} className="btn btn-primary" style={{ width: "100%", justifyContent: "center", marginTop: 18 }}>Done</button>
          </div>
        ) : campaigns === null ? (
          <div style={{ padding: 18, textAlign: "center", color: "var(--ink-3)", fontFamily: "var(--font-mono)", fontSize: 12.5 }}>loading…</div>
        ) : campaigns.length === 0 ? (
          <div style={{ display: "grid", gap: 12 }}>
            <div style={{ fontSize: 13, color: "var(--ink-2)", lineHeight: 1.55 }}>
              You need a <strong>funded</strong> Deal campaign to invite creators. Create and fund one in the Studio first.
            </div>
            <button onClick={() => { onClose(); router.push("/marketplace/studio"); }} className="btn btn-primary" style={{ width: "100%", justifyContent: "center" }}>
              <Icon.plus /> Open Studio
            </button>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            <div>
              <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>Campaign</div>
              <select value={campId} onChange={(e) => setCampId(e.target.value)}
                style={{ width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "10px 12px", color: "var(--ink-0)", fontSize: 13, outline: "none" }}>
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.title} ({fmtUsdc(c.budgetUsdc)})</option>)}
              </select>
            </div>
            <div>
              <div style={{ fontSize: 10, color: "var(--ink-3)", fontFamily: "var(--font-mono)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>Personal message <span style={{ color: "var(--ink-4)" }}>· optional, shown in the invite</span></div>
              <textarea value={msg} onChange={(e) => setMsg(e.target.value)} rows={3} placeholder={'Ask for cooperation — e.g. "We loved your last film…"'}
                style={{ width: "100%", background: "var(--bg-2)", border: "1px solid var(--line-1)", borderRadius: 6, padding: "9px 11px", color: "var(--ink-0)", fontSize: 13, outline: "none", resize: "vertical" }} />
            </div>
            <div style={{ fontSize: 11, color: "var(--ink-3)", fontFamily: "var(--font-mono)", lineHeight: 1.5 }}>
              The creator gets an email / in-app notification and accepts or declines in My Deals — acceptance opens the escrow deal.
            </div>
            <button disabled={state === "busy" || !campId} onClick={send} className="btn btn-primary" style={{ width: "100%", justifyContent: "center", padding: 11 }}>
              <Icon.handshake /> {state === "busy" ? "Sending…" : "Send invitation"}
            </button>
            {state === "error" && <div style={{ fontSize: 11.5, color: "var(--down)", fontFamily: "var(--font-mono)" }}>{errMsg}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
