import type { Metadata } from "next";
import "./globals.css";
import { WalletProviderWrapper } from "./providers";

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
        <link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&display=swap" rel="stylesheet" />
      </head>
      <body className="antialiased min-h-screen w-full bg-bg-obsidian text-text-primary">
        <WalletProviderWrapper>
          {children}
        </WalletProviderWrapper>
      </body>
    </html>
  );
}
