import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { expect } from "chai";
// import { DividendDistributor } from "../target/types/dividend_distributor";

describe("dividend-distributor", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  // const program = anchor.workspace.DividendDistributor as Program<DividendDistributor>;

  describe("New Distributor", () => {
    it("creates distributor with correct merkle root and params", async () => {
      // TODO: Build test merkle tree, create distributor, verify state
    });

    it("one distributor per creator per quarter", async () => {
      // TODO: Same seeds should fail on second init
    });
  });

  describe("Fund Distributor", () => {
    it("creator can fund with USDC", async () => {
      // TODO: Fund distributor, verify is_funded + claim window timestamps
    });

    it("rejects non-creator funding", async () => {
      // TODO: Random wallet should fail with Unauthorized
    });

    it("rejects double funding", async () => {
      // TODO: Already funded should fail with AlreadyFunded
    });
  });

  describe("Claim", () => {
    it("valid proof claim succeeds", async () => {
      // TODO: Build tree, get proof, claim, verify USDC transferred
    });

    it("invalid proof is rejected", async () => {
      // TODO: Tampered proof should fail with InvalidProof
    });

    it("double claim is rejected", async () => {
      // TODO: ClaimStatus PDA already exists, should fail
    });

    it("claim before funding is rejected", async () => {
      // TODO: Unfunded distributor should fail with DistributorNotFunded
    });

    it("claim after expiry is rejected", async () => {
      // TODO: Past claim_end should fail with ClaimExpired
    });

    it("leaf encoding matches on-chain and off-chain", async () => {
      // CRITICAL: keccak256(wallet ++ amount) must be identical
      // TODO: Compare TS createLeaf() output with on-chain hash
    });
  });

  describe("Reclaim Expired", () => {
    it("creator can reclaim after 90 days", async () => {
      // TODO: Advance clock past claim_end, reclaim, verify USDC returned
    });

    it("rejects reclaim before expiry", async () => {
      // TODO: Before claim_end should fail with ClaimWindowNotExpired
    });

    it("closes distributor account after reclaim", async () => {
      // TODO: Account should be closed, rent returned
    });
  });
});
