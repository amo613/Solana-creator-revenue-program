use anchor_lang::prelude::*;

// Raydium CPMM migration — internal module, called by end_presale
//
// This will be implemented based on the m8s-lab/pump-fun-smart-contract reference.
// The migrate() instruction in m8s creates a Raydium CPMM pool via CPI.
//
// Key steps:
// 1. Create Raydium CPMM pool via CPI to Raydium program
// 2. Seed pool with remaining tokens from pool_vault + SOL liquidity
// 3. Store raydium_pool_id in PoolState
// 4. Revoke mint authority via CPI to token-factory
//
// Raydium Program IDs (from m8s reference):
// Devnet CPMM: CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C
// Mainnet CPMM: CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C
//
// NOTE: This is NOT a standalone instruction — it's called internally from end_presale
