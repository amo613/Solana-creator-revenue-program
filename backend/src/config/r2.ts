import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createHash } from "crypto";
import axios from "axios";

const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID || "";
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID || "";
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY || "";
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || "creator-economy-uploads";

const r2Client = new S3Client({
  region: "auto",
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
  },
});

export async function uploadToR2(
  key: string,
  body: Buffer,
  contentType: string
): Promise<string> {
  await r2Client.send(
    new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
      Body: body,
      ContentType: contentType,
    })
  );

  const publicUrl = process.env.R2_PUBLIC_URL;
  if (publicUrl) {
    return `${publicUrl}/${key}`;
  }

  return `https://${R2_BUCKET_NAME}.${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${key}`;
}

/**
 * Download a remote image and re-host it on R2, returning the permanent public URL.
 * Used for scraped social avatars (Instagram/TikTok CDN URLs are signed, short-lived
 * and hotlink-protected — they break in the browser). Returns null on any failure so
 * the caller can fall back to the original URL.
 */
export async function mirrorImageToR2(url: string, keyHint: string): Promise<string | null> {
  if (!url || !R2_ACCESS_KEY_ID) return null;
  try {
    const res = await axios.get<ArrayBuffer>(url, {
      responseType: "arraybuffer",
      timeout: 15_000,
      maxContentLength: 8 * 1024 * 1024,
    });
    const ct = String(res.headers["content-type"] || "image/jpeg");
    if (!ct.startsWith("image/")) return null;
    const ext = ct.includes("png") ? "png" : ct.includes("webp") ? "webp" : "jpg";
    // Deterministic per-handle key (keyHint = e.g. "ig-<handle>") → a re-scrape OVERWRITES
    // the same object instead of piling up one file per lookup, so storage stays bounded to
    // the number of unique handles. (Add an R2 lifecycle rule on the "mirrored/" prefix for
    // full cleanup of handles that never list.)
    const lowered = keyHint.toLowerCase();
    let safe = lowered.replace(/[^a-z0-9_.-]/g, "").slice(0, 60);
    // Guard against object-key collisions: whenever sanitization CHANGED the raw hint (stripped
    // chars / truncated) OR left too little, two distinct handles could map to the same key.
    // Append a stable hash of the RAW hint so each distinct creator gets a distinct object.
    const lossless = safe === lowered;
    if (!lossless || safe.replace(/[-_.]/g, "").length < 3) {
      safe = `${safe || "img"}-${createHash("sha1").update(keyHint).digest("hex").slice(0, 12)}`;
    }
    return await uploadToR2(`mirrored/${safe}.${ext}`, Buffer.from(res.data), ct);
  } catch {
    return null;
  }
}

export async function getPresignedDownloadUrl(
  key: string,
  expiresInSeconds = 3600
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
  });
  return getSignedUrl(r2Client, command, { expiresIn: expiresInSeconds });
}

const ALLOWED_UPLOAD_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const MAX_UPLOAD_SIZE = 10 * 1024 * 1024; // 10 MB

export async function getPresignedUploadUrl(
  key: string,
  contentType: string,
  expiresInSeconds = 600
): Promise<string> {
  if (!ALLOWED_UPLOAD_TYPES.has(contentType)) {
    throw new Error(`Content type "${contentType}" not allowed. Allowed: ${[...ALLOWED_UPLOAD_TYPES].join(", ")}`);
  }
  const command = new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    ContentType: contentType,
  });
  return getSignedUrl(r2Client, command, { expiresIn: expiresInSeconds });
}

export async function deleteFromR2(key: string): Promise<void> {
  await r2Client.send(
    new DeleteObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: key,
    })
  );
}

export { r2Client, R2_BUCKET_NAME };
