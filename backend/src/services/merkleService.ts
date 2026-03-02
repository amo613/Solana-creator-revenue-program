import { MerkleTree } from "merkletreejs";
import { keccak256 } from "js-sha3";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

export interface HolderAllocation {
  wallet: PublicKey;
  amount: BN; // USDC in atomic units (6 decimals: 1 USDC = 1_000_000)
}

export interface MerkleTreeResult {
  tree: MerkleTree;
  root: Buffer;
  proofs: Map<string, Buffer[]>;
  allocations: HolderAllocation[];
}

/**
 * Leaf encoding MUST match on-chain create_leaf() exactly.
 * On-chain: keccak256(wallet_bytes_32 ++ amount_bytes_8_le)
 */
function createLeaf(wallet: PublicKey, amount: BN): Buffer {
  const walletBuffer = wallet.toBuffer(); // 32 bytes
  const amountBuffer = Buffer.alloc(8);
  amountBuffer.writeBigUInt64LE(BigInt(amount.toString()));
  const combined = Buffer.concat([walletBuffer, amountBuffer]);
  return Buffer.from(keccak256(combined), "hex");
}

export function buildMerkleTree(
  allocations: HolderAllocation[]
): MerkleTreeResult {
  if (allocations.length === 0) {
    throw new Error("No allocations to build Merkle tree from");
  }

  const leaves = allocations.map((a) => createLeaf(a.wallet, a.amount));
  const hashFn = (data: Buffer): Buffer => Buffer.from(keccak256(data), "hex");
  const tree = new MerkleTree(leaves, hashFn, { sortPairs: true });
  const root = tree.getRoot();

  const proofs = new Map<string, Buffer[]>();
  allocations.forEach((alloc, i) => {
    const proof = tree.getProof(leaves[i]).map((p) => p.data);
    proofs.set(alloc.wallet.toBase58(), proof);
  });

  return { tree, root, proofs, allocations };
}

export function calculateAllocations(
  snapshots: { wallet: PublicKey; balance: BN }[],
  totalPayoutUsdc: BN,
  excludeWallets: Set<string> = new Set()
): HolderAllocation[] {
  const eligible = snapshots.filter(
    (s) => !excludeWallets.has(s.wallet.toBase58())
  );

  const totalShares = eligible.reduce(
    (sum, s) => sum.add(s.balance),
    new BN(0)
  );

  if (totalShares.isZero()) {
    return [];
  }

  return eligible.map((s) => ({
    wallet: s.wallet,
    amount: totalPayoutUsdc.mul(s.balance).div(totalShares),
  }));
}

export function getProofForWallet(
  tree: MerkleTree,
  wallet: PublicKey,
  amount: BN
): Buffer[] {
  const leaf = createLeaf(wallet, amount);
  return tree.getProof(leaf).map((p) => p.data);
}

export { createLeaf };
