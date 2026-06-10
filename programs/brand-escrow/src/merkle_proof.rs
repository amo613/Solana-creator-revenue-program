/// Verifies a Merkle proof with sorted-pair hashing.
/// Identical to dividend-distributor's port of OpenZeppelin MerkleProof.sol
/// (via saber-hq) — so the off-chain `merkleService` (merkletreejs with
/// { sortPairs: true } + keccak256) is reused 1:1 for quest payouts (L8).
pub fn verify(proof: Vec<[u8; 32]>, root: [u8; 32], leaf: [u8; 32]) -> bool {
    let mut computed_hash = leaf;
    for proof_element in proof.into_iter() {
        if computed_hash <= proof_element {
            computed_hash =
                anchor_lang::solana_program::keccak::hashv(&[&computed_hash, &proof_element]).0;
        } else {
            computed_hash =
                anchor_lang::solana_program::keccak::hashv(&[&proof_element, &computed_hash]).0;
        }
    }
    computed_hash == root
}
