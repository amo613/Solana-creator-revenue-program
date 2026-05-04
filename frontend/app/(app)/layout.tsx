import TopNav from "@/components/TopNav";
import BottomNav from "@/components/BottomNav";
import dynamic from "next/dynamic";

const ActivityTicker = dynamic(() => import("@/components/ActivityTicker"), { ssr: false });

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#07080a]">
      {/* Fixed TopNav (h-14 = 56px) */}
      <TopNav />

      {/* Fixed ActivityTicker sits at top-14 via CSS (top: 3.5rem) */}
      <ActivityTicker />

      {/* Content: offset by TopNav (56px) + ActivityTicker (38px) = 94px */}
      <main className="pt-[94px] min-h-screen overflow-x-hidden pb-16 md:pb-0">
        {children}
      </main>

      {/* Mobile bottom nav */}
      <BottomNav />
    </div>
  );
}
