import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
  SystemProgram,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountInstruction,
  createSyncNativeInstruction,
  NATIVE_MINT,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import type { WalletContextState } from "@solana/wallet-adapter-react";
import { TOKEN_2022_PROGRAM_ID } from "./constants";
import { confirmTransaction } from "./confirmTx";

// Raydium CPMM devnet (same as backend/tests)
const RAYDIUM_CPMM_PROGRAM_ID = new PublicKey(
  "CPMDWBwJDtYax9qW7AyRuVC19Cc4L4Vcy4n2BHAbHkCW"
);
const RAYDIUM_AMM_CONFIG = new PublicKey(
  "9zSzfkYy6awexsHvmggeH36pfVUdDGyCcwmjT3AQPBj6"
);

const WSOL_MINT = NATIVE_MINT;
const DEFAULT_SLIPPAGE_BPS_BUY = 100;
const DEFAULT_SLIPPAGE_BPS_SELL = 500;
const POOL_FEE_BPS = 25;
const CREATOR_TOKEN_DECIMALS = 6;

function deriveRaydiumPdas(
  ammConfig: PublicKey,
  token0Mint: PublicKey,
  token1Mint: PublicKey
) {
  const [authority] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault_and_lp_mint_auth_seed")],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [poolState] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("pool"),
      ammConfig.toBuffer(),
      token0Mint.toBuffer(),
      token1Mint.toBuffer(),
    ],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [token0Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_vault"), poolState.toBuffer(), token0Mint.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [token1Vault] = PublicKey.findProgramAddressSync(
    [Buffer.from("pool_vault"), poolState.toBuffer(), token1Mint.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  const [observationState] = PublicKey.findProgramAddressSync(
    [Buffer.from("observation"), poolState.toBuffer()],
    RAYDIUM_CPMM_PROGRAM_ID
  );
  return { authority, poolState, token0Vault, token1Vault, observationState };
}

// Swap base in: discriminator + u64 amountIn + u64 amounOutMin (Raydium CPMM)
const SWAP_BASE_IN_DISCRIMINATOR = Buffer.from([
  143, 190, 90, 218, 196, 30, 51, 222,
]);

function encodeU64LE(n: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(n);
  return buf;
}

function makeSwapCpmmBaseInInstruction(
  payer: PublicKey,
  authority: PublicKey,
  configId: PublicKey,
  poolId: PublicKey,
  userInputAccount: PublicKey,
  userOutputAccount: PublicKey,
  inputVault: PublicKey,
  outputVault: PublicKey,
  inputTokenProgram: PublicKey,
  outputTokenProgram: PublicKey,
  inputMint: PublicKey,
  outputMint: PublicKey,
  observationId: PublicKey,
  amountIn: bigint,
  amountOutMin: bigint
): TransactionInstruction {
  const data = Buffer.concat([
    SWAP_BASE_IN_DISCRIMINATOR,
    encodeU64LE(amountIn),
    encodeU64LE(amountOutMin),
  ]);
  return new TransactionInstruction({
    keys: [
      { pubkey: payer, isSigner: true, isWritable: false },
      { pubkey: authority, isSigner: false, isWritable: false },
      { pubkey: configId, isSigner: false, isWritable: false },
      { pubkey: poolId, isSigner: false, isWritable: true },
      { pubkey: userInputAccount, isSigner: false, isWritable: true },
      { pubkey: userOutputAccount, isSigner: false, isWritable: true },
      { pubkey: inputVault, isSigner: false, isWritable: true },
      { pubkey: outputVault, isSigner: false, isWritable: true },
      { pubkey: inputTokenProgram, isSigner: false, isWritable: false },
      { pubkey: outputTokenProgram, isSigner: false, isWritable: false },
      { pubkey: inputMint, isSigner: false, isWritable: false },
      { pubkey: outputMint, isSigner: false, isWritable: false },
      { pubkey: observationId, isSigner: false, isWritable: true },
    ],
    programId: RAYDIUM_CPMM_PROGRAM_ID,
    data,
  });
}

async function getVaultBalances(
  connection: Connection,
  vault0: PublicKey,
  vault1: PublicKey
): Promise<[bigint, bigint]> {
  const [acc0, acc1] = await Promise.all([
    connection.getTokenAccountBalance(vault0).catch(() => ({ value: { amount: "0" } })),
    connection.getTokenAccountBalance(vault1).catch(() => ({ value: { amount: "0" } })),
  ]);
  return [
    BigInt(acc0.value?.amount ?? "0"),
    BigInt(acc1.value?.amount ?? "0"),
  ];
}

/**
 * Compute minimum output for constant product swap: out = (in * outReserve) / (inReserve + in), with fee.
 */
function computeAmountOutMin(
  amountIn: bigint,
  inReserve: bigint,
  outReserve: bigint,
  slippageBps: number
): bigint {
  const zero = BigInt(0);
  const tenThousand = BigInt(10000);
  if (inReserve === zero) return zero;
  const feeMultiplier = 10000 - POOL_FEE_BPS; // 0.25% fee
  const amountInAfterFee = (amountIn * BigInt(feeMultiplier)) / tenThousand;
  const amountOut = (amountInAfterFee * outReserve) / (inReserve + amountInAfterFee);
  const slippageMultiplier = 10000 - slippageBps;
  return (amountOut * BigInt(slippageMultiplier)) / tenThousand;
}

/**
 * Buy creator tokens with SOL via Raydium CPMM (works on devnet).
 * solAmount: SOL to spend (e.g. 0.1).
 * raydiumPoolId: pool state PDA from creator.raydiumPoolId.
 */
/**
 * @param slippageBps — slippage in basis points. Pass null for "max" (no protection).
 */
export async function sendRaydiumBuyTx(
  connection: Connection,
  wallet: WalletContextState,
  creatorMint: string,
  raydiumPoolId: string,
  solAmount: number,
  slippageBps: number | null = DEFAULT_SLIPPAGE_BPS_BUY
): Promise<string> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected or cannot send");
  }
  const lamports = BigInt(Math.floor(solAmount * 1e9));
  if (lamports <= BigInt(0)) throw new Error("Amount must be greater than zero");

  const creatorMintPk = new PublicKey(creatorMint);
  const poolIdPk = new PublicKey(raydiumPoolId);
  const payer = wallet.publicKey;

  const creatorIsToken0 =
    creatorMintPk.toBuffer().compare(WSOL_MINT.toBuffer()) < 0;
  const token0Mint = creatorIsToken0 ? creatorMintPk : WSOL_MINT;
  const token1Mint = creatorIsToken0 ? WSOL_MINT : creatorMintPk;
  const pdas = deriveRaydiumPdas(RAYDIUM_AMM_CONFIG, token0Mint, token1Mint);

  if (!pdas.poolState.equals(poolIdPk)) {
    throw new Error("Pool ID does not match derived pool for this mint");
  }

  const userWsolAta = getAssociatedTokenAddressSync(
    WSOL_MINT,
    payer,
    false,
    TOKEN_PROGRAM_ID
  );
  const userCreatorAta = getAssociatedTokenAddressSync(
    creatorMintPk,
    payer,
    true,
    TOKEN_2022_PROGRAM_ID
  );

  const [reserve0, reserve1] = await getVaultBalances(
    connection,
    pdas.token0Vault,
    pdas.token1Vault
  );
  const inReserve = creatorIsToken0 ? reserve1 : reserve0;
  const outReserve = creatorIsToken0 ? reserve0 : reserve1;
  const effectiveBuySlippage = slippageBps === null ? 10000 : slippageBps;
  const amountOutMin = computeAmountOutMin(
    lamports,
    inReserve,
    outReserve,
    effectiveBuySlippage
  );

  const swapIx = makeSwapCpmmBaseInInstruction(
    payer,
    pdas.authority,
    RAYDIUM_AMM_CONFIG,
    poolIdPk,
    userWsolAta,
    userCreatorAta,
    creatorIsToken0 ? pdas.token1Vault : pdas.token0Vault,
    creatorIsToken0 ? pdas.token0Vault : pdas.token1Vault,
    TOKEN_PROGRAM_ID,
    TOKEN_2022_PROGRAM_ID,
    WSOL_MINT,
    creatorMintPk,
    pdas.observationState,
    lamports,
    amountOutMin
  );

  const tx = new Transaction();

  const [wsolAccount, creatorAccount] = await Promise.all([
    connection.getAccountInfo(userWsolAta),
    connection.getAccountInfo(userCreatorAta),
  ]);
  if (!wsolAccount) {
    tx.add(
      createAssociatedTokenAccountInstruction(
        payer,
        userWsolAta,
        payer,
        WSOL_MINT
      )
    );
  }
  tx.add(
    SystemProgram.transfer({
      fromPubkey: payer,
      toPubkey: userWsolAta,
      lamports: Number(lamports),
    })
  );
  tx.add(createSyncNativeInstruction(userWsolAta));
  if (!creatorAccount) {
    tx.add(
      createAssociatedTokenAccountInstruction(
        payer,
        userCreatorAta,
        payer,
        creatorMintPk,
        TOKEN_2022_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID
      )
    );
  }
  tx.add(swapIx);

  const sig = await wallet.sendTransaction!(tx, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}

/**
 * Sell creator tokens for SOL via Raydium CPMM (works on devnet).
 * sharesAmount: number of shares (human form, e.g. 1000).
 */
/**
 * @param slippageBps — slippage in basis points. Pass null for "max" (no protection).
 */
export async function sendRaydiumSellTx(
  connection: Connection,
  wallet: WalletContextState,
  creatorMint: string,
  raydiumPoolId: string,
  sharesAmount: number,
  slippageBps: number | null = DEFAULT_SLIPPAGE_BPS_SELL
): Promise<string> {
  if (!wallet.publicKey || !wallet.sendTransaction) {
    throw new Error("Wallet not connected or cannot send");
  }
  const amountIn = BigInt(
    Math.floor(sharesAmount * 10 ** CREATOR_TOKEN_DECIMALS)
  );
  if (amountIn <= BigInt(0)) throw new Error("Amount must be greater than zero");

  const creatorMintPk = new PublicKey(creatorMint);
  const poolIdPk = new PublicKey(raydiumPoolId);
  const payer = wallet.publicKey;

  const creatorIsToken0 =
    creatorMintPk.toBuffer().compare(WSOL_MINT.toBuffer()) < 0;
  const token0Mint = creatorIsToken0 ? creatorMintPk : WSOL_MINT;
  const token1Mint = creatorIsToken0 ? WSOL_MINT : creatorMintPk;
  const pdas = deriveRaydiumPdas(RAYDIUM_AMM_CONFIG, token0Mint, token1Mint);

  if (!pdas.poolState.equals(poolIdPk)) {
    throw new Error("Pool ID does not match derived pool for this mint");
  }

  const userCreatorAta = getAssociatedTokenAddressSync(
    creatorMintPk,
    payer,
    true,
    TOKEN_2022_PROGRAM_ID
  );
  const userWsolAta = getAssociatedTokenAddressSync(
    WSOL_MINT,
    payer,
    false,
    TOKEN_PROGRAM_ID
  );

  const userBalance = await connection.getTokenAccountBalance(userCreatorAta).catch(() => null);
  const balanceRaw = userBalance?.value?.amount
    ? BigInt(userBalance.value.amount)
    : BigInt(0);
  if (balanceRaw < amountIn) {
    const haveShares = userBalance?.value?.uiAmountString ?? "0";
    const requestedShares = (Number(amountIn) / 10 ** CREATOR_TOKEN_DECIMALS).toFixed(2);
    throw new Error(
      `Insufficient balance. You have ${haveShares} shares; requested ${requestedShares} shares.`
    );
  }

  const [reserve0, reserve1] = await getVaultBalances(
    connection,
    pdas.token0Vault,
    pdas.token1Vault
  );
  const inReserve = creatorIsToken0 ? reserve0 : reserve1;
  const outReserve = creatorIsToken0 ? reserve1 : reserve0;
  const effectiveSellSlippage = slippageBps === null ? 10000 : slippageBps;
  const amountOutMin = computeAmountOutMin(
    amountIn,
    inReserve,
    outReserve,
    effectiveSellSlippage
  );

  const swapIx = makeSwapCpmmBaseInInstruction(
    payer,
    pdas.authority,
    RAYDIUM_AMM_CONFIG,
    poolIdPk,
    userCreatorAta,
    userWsolAta,
    creatorIsToken0 ? pdas.token0Vault : pdas.token1Vault,
    creatorIsToken0 ? pdas.token1Vault : pdas.token0Vault,
    TOKEN_2022_PROGRAM_ID,
    TOKEN_PROGRAM_ID,
    creatorMintPk,
    WSOL_MINT,
    pdas.observationState,
    amountIn,
    amountOutMin
  );

  const tx = new Transaction();
  const wsolAccount = await connection.getAccountInfo(userWsolAta);
  if (!wsolAccount) {
    tx.add(
      createAssociatedTokenAccountInstruction(
        payer,
        userWsolAta,
        payer,
        WSOL_MINT
      )
    );
  }
  tx.add(swapIx);

  const sig = await wallet.sendTransaction!(tx, connection, {
    skipPreflight: false,
    preflightCommitment: "confirmed",
    maxRetries: 3,
  });
  await confirmTransaction(connection, sig);
  return sig;
}
