import Sidebar from "@/components/Sidebar";
import TopNav from "@/components/TopNav";
import BottomNav from "@/components/BottomNav";
import dynamic from "next/dynamic";

const ActivityTicker = dynamic(() => import("@/components/ActivityTicker"), { ssr: false });

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="h-screen w-screen overflow-hidden">
      <div className="flex h-full w-full pt-[38px]">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0 h-full">
          <TopNav />
          <main className="flex-1 overflow-x-hidden overflow-y-auto w-full relative scroll-smooth bg-bg-obsidian pb-16 md:pb-0">
            {children}
          </main>
        </div>
      </div>
      <ActivityTicker />
      <BottomNav />
    </div>
  );
}
