import "./marketplace.css";
import { MarketNav } from "@/components/marketplace/ui";

export const metadata = { title: "Marketplace — Klout" };

export default function MarketplaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mkt">
      <MarketNav />
      {children}
    </div>
  );
}
