"use client";

const STATUS_MAP: Record<string, { label: string; className: string }> = {
  DRAFT: { label: "Draft", className: "badge-yellow" },
  PENDING_VERIFICATION: { label: "Pending Review", className: "badge-yellow" },
  REVENUE_VERIFIED: { label: "Revenue Verified", className: "badge-blue" },
  VERIFIED_READY_FOR_IPO: { label: "Ready for IPO", className: "badge-blue" },
  IPO_ACTIVE: { label: "IPO Live", className: "badge-green" },
  LISTED: { label: "Trading", className: "badge-purple" },
  IPO_FAILED: { label: "IPO Failed", className: "badge-red" },
  SUSPENDED: { label: "Suspended", className: "badge-red" },
  PENDING: { label: "Pending", className: "badge-yellow" },
  SNAPSHOT_DONE: { label: "Snapshot", className: "badge-blue" },
  VERIFIED: { label: "Verified", className: "badge-blue" },
  FUNDED: { label: "Claimable", className: "badge-green" },
  CLAIM_EXPIRED: { label: "Expired", className: "badge-red" },
  DEFAULTED: { label: "Paid in SOL", className: "badge-yellow" },
};

export default function StatusBadge({ status }: { status: string }) {
  const config = STATUS_MAP[status] || {
    label: status,
    className: "badge bg-white/10 text-white/60",
  };
  return <span className={config.className}>{config.label}</span>;
}
