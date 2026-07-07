// emailFinder/platforms.ts — per-platform PUBLIC profile fetch (bio + links +
// any dedicated public business e-mail). Reuses the platform access the
// verification engine already uses (YouTube Data API / twitterapi.io / Apify).
import axios from "axios";
import { apifyAuthHeaders } from "../../config/apify";

export type ProfileData = {
  platform: string;
  handle: string;
  displayName: string | null;
  bio: string;
  links: string[];          // external URLs in the profile (linktree, website…)
  directEmail: string | null; // dedicated public business e-mail field, if any
  raw?: unknown;            // kept for the test so we can see the truth
};

const clean = (h: string) => h.trim().replace(/^@/, "");

// ── YouTube: channels?part=snippet,brandingSettings → description + links ──────
export async function youtubeProfile(handle: string): Promise<ProfileData | null> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return null;
  const h = clean(handle);
  const base = "https://www.googleapis.com/youtube/v3/channels";
  const params: Record<string, string> = { part: "snippet,brandingSettings", key };
  if (/^UC[\w-]{22}$/.test(h)) params.id = h;
  else params.forHandle = "@" + h;
  let res = await axios.get(base, { params, timeout: 12_000 }).catch(() => null);
  let item = res?.data?.items?.[0];
  if (!item) {
    // fallback: resolve via search
    const s = await axios.get("https://www.googleapis.com/youtube/v3/search", {
      params: { part: "snippet", q: h, type: "channel", maxResults: 1, key }, timeout: 12_000,
    }).catch(() => null);
    const cid = s?.data?.items?.[0]?.id?.channelId;
    if (cid) {
      res = await axios.get(base, { params: { part: "snippet,brandingSettings", id: cid, key }, timeout: 12_000 }).catch(() => null);
      item = res?.data?.items?.[0];
    }
  }
  if (!item) return null;
  const desc = item.snippet?.description ?? "";
  return {
    platform: "YOUTUBE", handle: h,
    displayName: item.snippet?.title ?? null,
    bio: desc,
    links: [], // YouTube Data API does not expose the channel "links" section publicly
    directEmail: null,
    raw: { description: desc },
  };
}

// ── X: twitterapi.io user info → description (bio) + url ───────────────────────
export async function xProfile(handle: string): Promise<ProfileData | null> {
  const key = process.env.TWITTER_API_IO_KEY;
  if (!key) return null;
  const h = clean(handle);
  const res: any = await axios.get("https://api.twitterapi.io/twitter/user/info", {
    params: { userName: h },
    headers: { "X-API-Key": key },
    timeout: 12_000,
  }).catch((e) => ({ data: null, __err: e?.response?.status }));
  const u = res?.data?.data ?? res?.data;
  if (!u || !(u.userName || u.username || u.screen_name)) {
    return { platform: "X", handle: h, displayName: null, bio: "", links: [], directEmail: null, raw: res?.data ?? res };
  }
  const bio = u.description ?? u.bio ?? "";
  const links: string[] = [];
  if (u.url) links.push(u.url);
  if (u.profile_url) links.push(u.profile_url);
  // twitterapi.io sometimes nests entity urls
  const ents = u.entities?.url?.urls ?? u.entities?.description?.urls ?? [];
  for (const e of ents) if (e?.expanded_url) links.push(e.expanded_url);
  return {
    platform: "X", handle: h,
    displayName: u.name ?? u.displayName ?? null,
    bio, links: [...new Set(links)], directEmail: null, raw: u,
  };
}

// ── Apify generic run-sync helper ─────────────────────────────────────────────
async function apifyRun(actor: string, input: unknown): Promise<any[] | null> {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) return null;
  const res = await axios.post(
    `https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?timeout=120`,
    input,
    { timeout: 150_000, validateStatus: (s) => s < 500, headers: apifyAuthHeaders(token) }
  ).catch(() => null);
  return Array.isArray(res?.data) ? res!.data : null;
}

// ── TikTok: clockworks tiktok-scraper in PROFILE mode → bio + bioLink ──────────
export async function tiktokProfile(handle: string): Promise<ProfileData | null> {
  const h = clean(handle);
  const items = await apifyRun("clockworks~tiktok-scraper", {
    profiles: [h], resultsPerPage: 1, shouldDownloadVideos: false, shouldDownloadCovers: false,
    profileScrapeSections: ["videos"], profileSorting: "latest",
  });
  const it = items?.find((x) => x?.authorMeta) ?? items?.[0];
  const a = it?.authorMeta ?? it;
  if (!a) return { platform: "TIKTOK", handle: h, displayName: null, bio: "", links: [], directEmail: null, raw: items };
  const bio = a.signature ?? a.bio ?? "";
  const links: string[] = [];
  // bioLink is sometimes a string ("kybba.world/tour"), sometimes {link}
  if (typeof a.bioLink === "string") links.push(a.bioLink);
  else if (typeof a.bioLink?.link === "string") links.push(a.bioLink.link);
  if (typeof a.bioLinkUrl === "string") links.push(a.bioLinkUrl);
  return {
    platform: "TIKTOK", handle: h,
    displayName: a.nickName ?? a.nickname ?? null,
    bio, links, directEmail: a.email ?? null, raw: a,
  };
}

// ── Instagram: apify/instagram-profile-scraper → biography + externalUrls +
//    public_email/business_email when the account is a business/creator ─────────
export async function instagramProfile(handle: string): Promise<ProfileData | null> {
  const h = clean(handle);
  const items = await apifyRun("apify~instagram-profile-scraper", { usernames: [h] });
  const p = items?.[0];
  if (!p) return { platform: "INSTAGRAM", handle: h, displayName: null, bio: "", links: [], directEmail: null, raw: items };
  const bio = p.biography ?? "";
  const links: string[] = [];
  if (p.externalUrl) links.push(p.externalUrl);
  for (const e of p.externalUrls ?? []) if (e?.url) links.push(e.url);
  // the public business contact e-mail (the "Email" button) — field name varies by actor build
  const directEmail = p.public_email ?? p.publicEmail ?? p.business_email ?? p.businessEmail ?? p.email ?? null;
  return {
    platform: "INSTAGRAM", handle: h,
    displayName: p.fullName ?? p.full_name ?? null,
    bio, links: [...new Set(links)], directEmail,
    raw: { biography: bio, externalUrls: p.externalUrls, public_email: p.public_email, business_email: p.business_email, businessEmail: p.businessEmail },
  };
}

export async function fetchProfile(platform: string, handle: string): Promise<ProfileData | null> {
  switch (platform.toUpperCase()) {
    case "YOUTUBE": return youtubeProfile(handle);
    case "X": case "TWITTER": return xProfile(handle);
    case "TIKTOK": return tiktokProfile(handle);
    case "INSTAGRAM": case "IG": return instagramProfile(handle);
    default: return null;
  }
}
