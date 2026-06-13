"use client";

// Pathname-aware app chrome (P17). The marketplace is its OWN world: the global
// TopNav swaps to marketplace links there (see TopNav), and the live ActivityTicker
// is hidden — so the marketplace gets a single clean header, the exchange keeps its
// ticker. Content top-padding adjusts to whether the ticker is shown.
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import TopNav from "@/components/TopNav";
import BottomNav from "@/components/BottomNav";

const ActivityTicker = dynamic(() => import("@/components/ActivityTicker"), { ssr: false });

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const inMarketplace = pathname?.startsWith("/marketplace") ?? false;

  return (
    <div className="min-h-screen bg-[#07080a]">
      <TopNav />
      {!inMarketplace && <ActivityTicker />}
      {/* exchange: TopNav (56px) + ticker (38px) = 94px · marketplace: TopNav only (56px) */}
      <main className={`${inMarketplace ? "pt-14" : "pt-[94px]"} min-h-screen overflow-x-hidden pb-16 md:pb-0`}>
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
