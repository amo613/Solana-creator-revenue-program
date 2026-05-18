import type { Metadata } from "next";
import OnePagerClient from "./OnePagerClient";

export const metadata: Metadata = {
  title: "Klout — One-Pager",
  description:
    "Klout is the stock market for creators. Tokenized revenue participation rights, quarterly USDC distributions, on-chain on Solana.",
};

export default function Page() {
  return <OnePagerClient />;
}
