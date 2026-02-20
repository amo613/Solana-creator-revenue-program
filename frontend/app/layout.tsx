import type { Metadata } from "next";
import "./globals.css";
import { WalletProviderWrapper } from "./providers";

export const metadata: Metadata = {
  title: "Creator Economy — Invest in Creators",
  description: "Buy shares of your favorite content creators. Trade, earn dividends, and participate in creator IPOs on Solana.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <WalletProviderWrapper>{children}</WalletProviderWrapper>
      </body>
    </html>
  );
}
