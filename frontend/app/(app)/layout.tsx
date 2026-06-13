import AppShell from "@/components/AppShell";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  // chrome (TopNav / ActivityTicker / BottomNav) is pathname-aware — see AppShell (P17)
  return <AppShell>{children}</AppShell>;
}
