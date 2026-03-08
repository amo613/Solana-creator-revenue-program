import type { Metadata } from "next";
import "./globals.css";
import { WalletProviderWrapper } from "./providers";
import Sidebar from "@/components/Sidebar";
import TopNav from "@/components/TopNav";
import dynamic from "next/dynamic";

const ActivityTicker = dynamic(() => import("@/components/ActivityTicker"), { ssr: false });

export const metadata: Metadata = {
  title: "Creator Economy — Invest in Creators",
  description:
    "Buy shares of your favorite content creators. Trade, earn dividends, and participate in creator IPOs on Solana.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap" rel="stylesheet" />
      </head>
      <body className="antialiased h-screen w-screen overflow-hidden bg-bg-obsidian text-text-primary">
        <WalletProviderWrapper>
          <div className="flex h-full w-full pt-[38px]">
            <Sidebar />
            <div className="flex-1 flex flex-col min-w-0 h-full">
              <TopNav />
              <main className="flex-1 overflow-x-hidden overflow-y-auto w-full relative scroll-smooth bg-bg-obsidian">
                {children}
              </main>
            </div>
          </div>
          {/* Fixed bottom activity ticker — always visible */}
          <ActivityTicker />
        </WalletProviderWrapper>
      </body>
    </html>
  );
}
