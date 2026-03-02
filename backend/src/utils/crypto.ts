import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function getEncryptionKey(): Buffer {
  const key = process.env.TOKEN_ENCRYPTION_KEY;
  if (!key) {
    throw new Error("TOKEN_ENCRYPTION_KEY not set — required for encrypting OAuth tokens");
  }
  const buf = Buffer.from(key, "hex");
  if (buf.length !== 32) {
    throw new Error("TOKEN_ENCRYPTION_KEY must be 64 hex characters (32 bytes)");
  }
  return buf;
}

export function encrypt(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

export function decrypt(ciphertext: string): string {
  const key = getEncryptionKey();
  const buf = Buffer.from(ciphertext, "base64");
  const iv = buf.subarray(0, IV_LENGTH);
  const tag = buf.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const encrypted = buf.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(tag);
  return decipher.update(encrypted) + decipher.final("utf8");
}

/**
 * Decrypt safely — returns null if decryption fails (e.g. unencrypted legacy value).
 * This allows gradual migration of plaintext tokens to encrypted ones.
 */
export function decryptSafe(ciphertext: string | null | undefined): string | null {
  if (!ciphertext) return null;
  if (!process.env.TOKEN_ENCRYPTION_KEY) return ciphertext;
  try {
    return decrypt(ciphertext);
  } catch {
    return ciphertext;
  }
}

/**
 * Encrypt safely — returns plaintext if TOKEN_ENCRYPTION_KEY is not configured.
 */
export function encryptSafe(plaintext: string | null | undefined): string | null {
  if (!plaintext) return null;
  if (!process.env.TOKEN_ENCRYPTION_KEY) return plaintext;
  return encrypt(plaintext);
}
