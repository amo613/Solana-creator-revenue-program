// Apify API auth — ONE place for it. The token travels in the Authorization header,
// NEVER in the URL query: query strings leak into request logs/traces (Apify-side and
// any intermediary), headers don't. Apify supports both; the header is the safe form.
// These are pure server→server axios calls — no browser, no cookies, no CORS/CSRF
// interaction with our own middleware (which only inspects INCOMING requests).
export function apifyAuthHeaders(token?: string): { Authorization: string } {
  return { Authorization: `Bearer ${token ?? process.env.APIFY_API_TOKEN ?? ""}` };
}
