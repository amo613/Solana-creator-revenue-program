import type { Metadata } from "next";
import "./globals.css";
import { WalletProviderWrapper } from "./providers";
import Navbar from "@/components/Navbar";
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
      <body className="antialiased">
        <WalletProviderWrapper>
          <Navbar />
          <ActivityTicker />
          <main className="min-h-[calc(100vh-4rem)]">{children}</main>
          <footer className="border-t border-white/10 py-8 text-center text-white/40 text-sm">
            Creator Economy &copy; {new Date().getFullYear()} &mdash; Powered by
            Solana
          </footer>
        </WalletProviderWrapper>
      </body>
    </html>
  );
}
