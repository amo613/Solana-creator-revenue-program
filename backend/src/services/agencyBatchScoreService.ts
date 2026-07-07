// agencyBatchScoreService — batch profile lookups for the agency bulk-roster
// (AGENCY.md §5.5.4 / §F1.3). ONE Apify run per platform with an ARRAY input (cap 50),
// poll the run status instead of waitForFinish (50 profiles take >60s), read the dataset,
// map each item back to its requested handle. Partial failures are COLLECTED, never fatal:
// a bad handle must not stop the other 49.
//
// Media protection is set EXPLICITLY per actor in the batch input (NOT assumed inherited):
//   TikTok → shouldDownload{Videos,Covers,Subtitles,SlideshowImages,Avatars}: false
//   Instagram → resultsType "details" + resultsLimit (the IG actor has no shouldDownload* flags)
// Avatars are NOT mirrored to R2 here (cost): batch discovery rows keep the raw/null URL;
// a creator's own profile still re-hosts via the single-fetch path.

import axios from "axios";
import logger from "../config/logger";
import prisma from "../config/database";
import { apifyAuthHeaders } from "../config/apify";
import type { MarketPlatform } from "@prisma/client";

const BATCH_CAP = 50;

export interface BatchProfile {
  handle: string;          // mapped back to the REQUESTED handle (lowercased)
  displayName: string | null;
  avatarUrl: string | null;
  followers: number;
  verified: boolean;
  bio: string | null;
}

export interface BatchResult {
  found: Map<string, BatchProfile>; // key = normalized requested handle
  missing: string[];                // requested handles with no dataset item
}

const norm = (h: string) => (h || "").trim().replace(/^@/, "").replace(/\/.*/, "").toLowerCase();

/** Poll an Apify run to terminal state, then return its dataset items (best-effort, [] on failure). */
async function runAndReadDataset(runUrl: string, body: unknown, token: string): Promise<any[]> {
  const runRes = await axios.post(runUrl, body, { timeout: 70_000, headers: apifyAuthHeaders(token) });
  const runId: string | undefined = runRes.data?.data?.id;
  let datasetId: string | undefined = runRes.data?.data?.defaultDatasetId;
  if (!runId) return [];

  // Poll run status (no waitForFinish — large batches exceed the 60s cap).
  const deadline = 180; // seconds
  let waited = 0;
  let status = runRes.data?.data?.status as string | undefined;
  while (waited < deadline && status && !["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT", "TIMED_OUT"].includes(status)) {
    await new Promise((r) => setTimeout(r, 5000));
    waited += 5;
    try {
      const st = await axios.get(`https://api.apify.com/v2/actor-runs/${runId}`, { timeout: 20_000, headers: apifyAuthHeaders(token) });
      status = st.data?.data?.status;
      datasetId = st.data?.data?.defaultDatasetId ?? datasetId;
    } catch {
      /* transient — keep polling */
    }
  }
  if (!datasetId) return [];
  try {
    const itemsRes = await axios.get(
      `https://api.apify.com/v2/datasets/${datasetId}/items?limit=${BATCH_CAP * 4}`,
      { timeout: 30_000, headers: apifyAuthHeaders(token) }
    );
    return Array.isArray(itemsRes.data) ? itemsRes.data : [];
  } catch {
    return [];
  }
}

/** IG batch — one run, `directUrls: [...]`, resultsType "details". Maps by `username`. */
export async function fetchInstagramProfilesBatch(rawHandles: string[]): Promise<BatchResult> {
  const handles = Array.from(new Set(rawHandles.map(norm).filter(Boolean))).slice(0, BATCH_CAP);
  const found = new Map<string, BatchProfile>();
  const token = process.env.APIFY_API_TOKEN;
  if (!token || handles.length === 0) return { found, missing: handles };

  try {
    const items = await runAndReadDataset(
      `https://api.apify.com/v2/acts/apify~instagram-scraper/runs`,
      {
        directUrls: handles.map((h) => `https://www.instagram.com/${h}/`),
        resultsType: "details",
        resultsLimit: 1, // per profile — details only, NO media downloads
        addParentData: false,
      },
      token
    );
    for (const p of items) {
      if (!p?.username) continue;
      const key = norm(p.username);
      found.set(key, {
        handle: key,
        displayName: p.fullName || p.username || null,
        avatarUrl: p.profilePicUrlHD || p.profilePicUrl || null,
        followers: typeof p.followersCount === "number" ? p.followersCount : 0,
        verified: !!p.verified,
        bio: p.biography || null,
      });
    }
  } catch (err: any) {
    logger.warn({ err: err?.message }, "[AgencyBatch/IG] batch run failed");
  }
  const missing = handles.filter((h) => !found.has(h));
  return { found, missing };
}

/** TikTok batch — one run, `profiles: [...]`, all shouldDownload* false. Maps by `authorMeta.name`. */
export async function fetchTikTokProfilesBatch(rawHandles: string[]): Promise<BatchResult> {
  const handles = Array.from(new Set(rawHandles.map(norm).filter(Boolean))).slice(0, BATCH_CAP);
  const found = new Map<string, BatchProfile>();
  const token = process.env.APIFY_API_TOKEN;
  if (!token || handles.length === 0) return { found, missing: handles };

  try {
    const items = await runAndReadDataset(
      `https://api.apify.com/v2/acts/clockworks~tiktok-scraper/runs`,
      {
        profiles: handles.map((h) => `https://www.tiktok.com/@${h}`),
        resultsType: "posts",
        maxPostsPerProfile: 1,
        shouldDownloadVideos: false,
        shouldDownloadCovers: false,
        shouldDownloadSubtitles: false,
        shouldDownloadSlideshowImages: false,
        shouldDownloadAvatars: false,
      },
      token
    );
    for (const post of items) {
      const m = post?.authorMeta;
      if (!m?.name) continue;
      const key = norm(m.name);
      if (found.has(key)) continue;
      found.set(key, {
        handle: key,
        displayName: m.nickName || m.name || null,
        avatarUrl: m.avatar || null,
        followers: typeof m.fans === "number" ? m.fans : 0,
        verified: typeof m.verified === "boolean" ? m.verified : false,
        bio: m.signature || null,
      });
    }
  } catch (err: any) {
    logger.warn({ err: err?.message }, "[AgencyBatch/TikTok] batch run failed");
  }
  const missing = handles.filter((h) => !found.has(h));
  return { found, missing };
}

/**
 * Background enrichment for bulk-added discovery rows. Best-effort, NEVER throws —
 * the bulk route upserts the rows synchronously (so they exist) and fires this to
 * fill in followers/displayName/avatar. Only IG + TikTok are Apify-batchable here;
 * X/YouTube discovery enrichment stays on the existing single-fetch/score path.
 */
export async function scoreDiscoveryRowsInBackground(
  rows: { platform: MarketPlatform; handle: string }[]
): Promise<void> {
  try {
    const ig = rows.filter((r) => r.platform === "INSTAGRAM").map((r) => r.handle);
    const tt = rows.filter((r) => r.platform === "TIKTOK").map((r) => r.handle);
    const results: { platform: MarketPlatform; res: BatchResult }[] = [];
    if (ig.length) results.push({ platform: "INSTAGRAM", res: await fetchInstagramProfilesBatch(ig) });
    if (tt.length) results.push({ platform: "TIKTOK", res: await fetchTikTokProfilesBatch(tt) });

    for (const { platform, res } of results) {
      for (const [handle, prof] of res.found) {
        await prisma.discoveryCreator.update({
          where: { platform_handle: { platform, handle } },
          data: {
            ...(prof.displayName ? { displayName: prof.displayName } : {}),
            ...(prof.avatarUrl ? { avatarUrl: prof.avatarUrl } : {}),
            followers: BigInt(Math.round(prof.followers || 0)),
          },
        }).catch(() => null); // row may not exist yet / race — best-effort
      }
    }
  } catch (err: any) {
    logger.warn({ err: err?.message }, "[AgencyBatch] background scoring failed");
  }
}
