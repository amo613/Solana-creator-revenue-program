// instagramApiService — public Instagram profile + recent-post metrics via the
// Apify `apify/instagram-scraper` actor (handle-based, no OAuth). Mirrors the TikTok
// path: ONE run with resultsType "details" returns the profile object *and* its
// `latestPosts[]`, so we get followers + verified + bio + engagement in a single call.
//
// COST: metadata only — NEVER download media/transcripts (the IG scraper has no
// transcripts; we just keep resultsLimit small). See onboarding-solution.md §4.

import axios from "axios";
import logger from "../config/logger";
import { mirrorImageToR2 } from "../config/r2";
import { apifyAuthHeaders } from "../config/apify";

export interface InstagramPublicProfile {
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  followers: number;
  posts: number;
  verified: boolean;
  bio: string | undefined;
  isPrivate: boolean;
  avgViews: number;     // reels/videos only (image posts have no view count)
  avgLikes: number;
  avgComments: number;
  engagementRate: number;
  videosPerMonth: number;
  recentTitles: string[];
  recentViewsByRecency: number[]; // newest → oldest (0 for image posts)
}

/** Accepts @handle, instagram.com/<handle>, or a full URL. */
export async function fetchInstagramPublicProfile(rawHandle: string): Promise<InstagramPublicProfile | null> {
  const apifyToken = process.env.APIFY_API_TOKEN;
  if (!apifyToken) return null;

  const handle = rawHandle.trim()
    .replace(/^@/, "")
    .replace(/.*instagram\.com\//, "")
    .replace(/\/.*/, "")
    .trim();
  if (!handle) return null;

  try {
    // resultsType "details" → the profile object incl. latestPosts[]. No media downloads.
    const runRes = await axios.post(
      `https://api.apify.com/v2/acts/apify~instagram-scraper/runs?waitForFinish=60`,
      {
        directUrls: [`https://www.instagram.com/${handle}/`],
        resultsType: "details",
        resultsLimit: 1,
        addParentData: false,
      },
      { timeout: 70_000, headers: apifyAuthHeaders(apifyToken) }
    );

    const datasetId = runRes.data?.data?.defaultDatasetId;
    if (!datasetId) return null;

    const itemsRes = await axios.get(
      `https://api.apify.com/v2/datasets/${datasetId}/items?limit=1`,
      { headers: apifyAuthHeaders(apifyToken) }
    );
    const items: any[] = itemsRes.data ?? [];
    const p = items[0];
    if (!p || !p.username) return null;

    const followers: number = p.followersCount ?? 0;
    const posts: any[] = Array.isArray(p.latestPosts) ? p.latestPosts : [];

    // newest → oldest by timestamp, for the recency-based Potential signal
    const sorted = [...posts]
      .filter((x) => typeof x?.timestamp === "string")
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

    let totalLikes = 0, totalComments = 0, totalReach = 0;
    const timestamps: number[] = [];
    const recentTitles: string[] = [];
    const recentViewsByRecency: number[] = [];

    for (const post of (sorted.length ? sorted : posts)) {
      totalLikes += post.likesCount ?? 0;
      totalComments += post.commentsCount ?? 0;
      // Reach proxy per post: reel views when present, else likes. Every post has
      // likes, so the momentum/potential signals never collapse to 0 on image-heavy
      // profiles (the bug where only all-reel accounts scored momentum/potential).
      const reach = (typeof post.videoViewCount === "number" && post.videoViewCount > 0)
        ? post.videoViewCount
        : (typeof post.videoPlayCount === "number" && post.videoPlayCount > 0)
          ? post.videoPlayCount
          : (post.likesCount ?? 0);
      recentViewsByRecency.push(reach);
      totalReach += reach;
      const t = post.timestamp ? Date.parse(post.timestamp) : NaN;
      if (!isNaN(t)) timestamps.push(Math.floor(t / 1000));
      if (typeof post.caption === "string" && post.caption.length > 0) recentTitles.push(post.caption.slice(0, 120));
    }

    const n = posts.length || 1;
    const avgLikes = Math.round(totalLikes / n);
    const avgComments = Math.round(totalComments / n);
    const avgViews = Math.round(totalReach / n); // reach proxy (reel views ∪ likes)

    // Instagram standard = FOLLOWER-based engagement (likes+comments)/followers.
    // NOT impression-based (likes/views), which produced absurd 30–60% for reels.
    let engagementRate = followers > 0 ? (avgLikes + avgComments) / followers : 0;
    if (engagementRate === 0 && followers > 0) {
      engagementRate = followers > 10_000_000 ? 0.01 : followers > 1_000_000 ? 0.02 : 0.04;
    }

    // Posting frequency from timestamps (fallback 12/month).
    let videosPerMonth = 12;
    if (timestamps.length >= 3) {
      timestamps.sort((a, b) => a - b);
      const spanDays = (timestamps[timestamps.length - 1] - timestamps[0]) / 86_400;
      if (spanDays > 0) videosPerMonth = Math.round(Math.max(1, Math.min((timestamps.length / spanDays) * 30, 90)));
    }

    // IG CDN avatar URLs are signed/short-lived/hotlink-protected → re-host on R2.
    const origAvatar = p.profilePicUrlHD || p.profilePicUrl || null;
    const avatarUrl = origAvatar ? ((await mirrorImageToR2(origAvatar, `ig-${p.username}`)) ?? origAvatar) : null;

    return {
      handle: p.username,
      displayName: p.fullName || p.username,
      avatarUrl,
      followers,
      posts: p.postsCount ?? 0,
      verified: !!p.verified,
      bio: p.biography || undefined,
      isPrivate: !!p.private,
      avgViews,
      avgLikes,
      avgComments,
      engagementRate,
      videosPerMonth,
      recentTitles: recentTitles.slice(0, 12),
      recentViewsByRecency,
    };
  } catch (err: any) {
    logger.error({ err: err?.message }, "[Instagram/Apify] lookup failed");
    return null;
  }
}
