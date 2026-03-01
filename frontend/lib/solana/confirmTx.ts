import { Connection } from "@solana/web3.js";

export async function confirmTransaction(
  connection: Connection,
  signature: string,
  timeoutMs = 60_000
): Promise<void> {
  const start = Date.now();
  const { blockhash, lastValidBlockHeight } =
    await connection.getLatestBlockhash("confirmed");

  const result = await connection.confirmTransaction(
    { signature, blockhash, lastValidBlockHeight },
    "confirmed"
  );

  if (result.value.err) {
    throw new Error(
      `Transaction failed on-chain: ${JSON.stringify(result.value.err)}`
    );
  }
}
