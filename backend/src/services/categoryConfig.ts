// ─────────────────────────────────────────────────────────────────────────────
// Creator categories for the Klout Score.
//
// Two knobs per category, because creator income comes from two distinct sources:
//   - revenueMultiplier      → scales the view/sponsorship-based estimate
//                              (captures CPM/RPM + affiliate/brand-deal density)
//   - fanbaseUsdPerFollower  → additive baseline per follower, for income that
//                              scales with the FANBASE not views (royalties, LIVE
//                              gifts, exchange/affiliate contracts, communities)
//
// Numbers are calibrated estimates (grounded in niche RPM + creator-earnings data),
// intentionally tunable. Streaming/royalty/affiliate/Patreon income is MODELLED
// here, not fetched (no Spotify/Twitch/Patreon API) — a later real upgrade.
// ─────────────────────────────────────────────────────────────────────────────

export type CreatorCategory =
  | "finance_crypto"
  | "business_marketing"
  | "tech_reviews"
  | "education"
  | "beauty_fashion"
  | "health_fitness"
  | "news_infotainment"
  | "gaming"
  | "music"
  | "sports"
  | "food"
  | "lifestyle"
  | "art_creative"
  | "entertainment"
  | "film_animation"
  | "other";

export interface CategoryConfig {
  key: CreatorCategory;
  label: string;
  color: string;
  revenueMultiplier: number;
  fanbaseUsdPerFollower: number;
}

export const CATEGORIES: Record<CreatorCategory, CategoryConfig> = {
  finance_crypto:     { key: "finance_crypto",     label: "Finance & Crypto",       color: "#3ddc97", revenueMultiplier: 3.0,  fanbaseUsdPerFollower: 0.030 },
  business_marketing: { key: "business_marketing", label: "Business & Marketing",   color: "#3ddc97", revenueMultiplier: 2.2,  fanbaseUsdPerFollower: 0.025 },
  tech_reviews:       { key: "tech_reviews",       label: "Tech & Reviews",         color: "#58a6ff", revenueMultiplier: 1.8,  fanbaseUsdPerFollower: 0.010 },
  education:          { key: "education",          label: "Education & How-To",     color: "#58a6ff", revenueMultiplier: 1.7,  fanbaseUsdPerFollower: 0.020 },
  beauty_fashion:     { key: "beauty_fashion",     label: "Beauty & Fashion",       color: "#bd34fe", revenueMultiplier: 1.6,  fanbaseUsdPerFollower: 0.015 },
  health_fitness:     { key: "health_fitness",     label: "Health & Fitness",       color: "#3ddc97", revenueMultiplier: 1.4,  fanbaseUsdPerFollower: 0.015 },
  news_infotainment:  { key: "news_infotainment",  label: "News & Infotainment",    color: "#ff9f1c", revenueMultiplier: 1.2,  fanbaseUsdPerFollower: 0.005 },
  gaming:             { key: "gaming",             label: "Gaming",                 color: "#8b5cf6", revenueMultiplier: 1.2,  fanbaseUsdPerFollower: 0.020 },
  music:              { key: "music",              label: "Music & Audio",          color: "#ff4d7d", revenueMultiplier: 1.1,  fanbaseUsdPerFollower: 0.040 },
  sports:             { key: "sports",             label: "Sports",                 color: "#58a6ff", revenueMultiplier: 1.1,  fanbaseUsdPerFollower: 0.005 },
  food:               { key: "food",               label: "Food & Cooking",         color: "#ff9f1c", revenueMultiplier: 1.0,  fanbaseUsdPerFollower: 0.005 },
  lifestyle:          { key: "lifestyle",          label: "Lifestyle & Vlogs",      color: "#d2ff3a", revenueMultiplier: 1.0,  fanbaseUsdPerFollower: 0.008 },
  art_creative:       { key: "art_creative",       label: "Art & Creative",         color: "#bd34fe", revenueMultiplier: 0.95, fanbaseUsdPerFollower: 0.008 },
  entertainment:      { key: "entertainment",      label: "Entertainment & Comedy", color: "#d2ff3a", revenueMultiplier: 0.9,  fanbaseUsdPerFollower: 0.006 },
  film_animation:     { key: "film_animation",     label: "Film & Animation",       color: "#8b5cf6", revenueMultiplier: 0.9,  fanbaseUsdPerFollower: 0.005 },
  other:              { key: "other",              label: "Other",                  color: "#6b7585", revenueMultiplier: 1.0,  fanbaseUsdPerFollower: 0.000 },
};

export const CATEGORY_KEYS = Object.keys(CATEGORIES) as CreatorCategory[];

export function getCategory(key: string | undefined | null): CategoryConfig {
  if (key && key in CATEGORIES) return CATEGORIES[key as CreatorCategory];
  return CATEGORIES.other;
}

/** Cheap deterministic fallback when the LLM is unavailable or unparseable. */
export function keywordClassify(text: string): CreatorCategory {
  const t = (text || "").toLowerCase();
  const has = (...kw: string[]) => kw.some((k) => t.includes(k));

  if (has("crypto", "bitcoin", "ethereum", "solana", "trading", "invest", "stock", "forex", "defi", "nft", "web3", "altcoin", "finance")) return "finance_crypto";
  if (has("marketing", "entrepreneur", "business", "startup", "ecommerce", "dropship", "saas", "agency")) return "business_marketing";
  if (has("tech", "gadget", "review", "unboxing", "smartphone", "laptop", "coding", "software", "programming")) return "tech_reviews";
  if (has("learn", "tutorial", "education", "explain", "science", "history", "study", "course", "how to", "how-to")) return "education";
  if (has("makeup", "beauty", "skincare", "fashion", "outfit", "grwm", "cosmetic", "style")) return "beauty_fashion";
  if (has("fitness", "workout", "gym", "health", "nutrition", "diet", "wellness", "bodybuilding")) return "health_fitness";
  if (has("news", "politics", "breaking", "geopolitic")) return "news_infotainment";
  if (has("gaming", "gamer", "gameplay", "minecraft", "fortnite", "valorant", "twitch", "fps", "speedrun")) return "gaming";
  if (has("music", "artist", "song", "rapper", "singer", "producer", "beat", "album", "spotify", "dj ")) return "music";
  if (has("sport", "football", "soccer", "nba", "nfl", "basketball", "athlete")) return "sports";
  if (has("food", "cooking", "recipe", "chef", "baking", "kitchen", "foodie")) return "food";
  if (has("vlog", "lifestyle", "daily life", "travel", "family")) return "lifestyle";
  if (has("art", "draw", "paint", "design", "illustration", "craft", "sketch")) return "art_creative";
  if (has("comedy", "funny", "prank", "skit", "meme", "challenge", "humor")) return "entertainment";
  if (has("film", "movie", "animation", "cinematic", "short film", "vfx")) return "film_animation";
  return "other";
}
