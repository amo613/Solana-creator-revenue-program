import { MerkleTree } from "merkletreejs";
import { keccak256 } from "js-sha3";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

export interface HolderAllocation {
  wallet: PublicKey;
  amount: BN;
}

function createLeaf(wallet: PublicKey, amount: BN): Buffer {
  const walletBuffer = wallet.toBuffer();
  const amountBuffer = Buffer.alloc(8);
  amountBuffer.writeBigUInt64LE(BigInt(amount.toString()));
  const combined = Buffer.concat([walletBuffer, amountBuffer]);
  return Buffer.from(keccak256(combined), "hex");
}

export function buildMerkleTree(allocations: HolderAllocation[]): {
  tree: MerkleTree;
  root: Buffer;
  proofs: Map<string, Buffer[]>;
} {
  const leaves = allocations.map((a) => createLeaf(a.wallet, a.amount));
  const tree = new MerkleTree(leaves, keccak256, { sortPairs: true });
  const root = tree.getRoot();

  const proofs = new Map<string, Buffer[]>();
  allocations.forEach((alloc, i) => {
    const proof = tree.getProof(leaves[i]).map((p) => p.data);
    proofs.set(alloc.wallet.toString(), proof);
  });

  return { tree, root, proofs };
}

export function calculateAllocations(
  snapshots: { wallet: PublicKey; balance: BN }[],
  totalPayoutUsdc: BN,
  excludeWallets: Set<string>
): HolderAllocation[] {
  const eligible = snapshots.filter(
    (s) => !excludeWallets.has(s.wallet.toString())
  );
  const totalShares = eligible.reduce(
    (sum, s) => sum.add(s.balance),
    new BN(0)
  );

  return eligible.map((s) => ({
    wallet: s.wallet,
    amount: totalPayoutUsdc.mul(s.balance).div(totalShares),
  }));
}
