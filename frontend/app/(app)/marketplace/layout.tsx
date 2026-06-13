import "./marketplace.css";

export const metadata = { title: "Marketplace — Klout" };

// No sub-nav here: the global TopNav swaps to marketplace links on /marketplace
// (P17), so the marketplace has a single header — no stacked navs, no live ticker.
export default function MarketplaceLayout({ children }: { children: React.ReactNode }) {
  return <div className="mkt">{children}</div>;
}
