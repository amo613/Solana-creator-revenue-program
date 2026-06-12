// visionService — V2 (user directive 2026-06-11): a NON-BINDING AI opinion on
// whether the brand's wished content appears in the post's image/video frame.
//
// ⛔ HARD RULE: this NEVER decides money/status. It is shown to the brand as
// context only (during the D1 challenge window). The verdict's `pass` and the
// release are 100% deterministic (directive 1). Vision = "just an opinion".
//
// Guardrail: the model is forced to a strict {match:boolean} JSON, then WE map it
// to one of exactly TWO fixed strings — never free text:
//   match  → "Inhalt passt."
//   else   → "Inhalt might not be what you wanted."   (emphasis on MIGHT)
//
// Honest scope: image_url vision analyses a STILL frame (post image, or a video's
// thumbnail/cover). It cannot watch the full video or hear audio — transcripts are
// deliberately not tracked. So for videos it judges the visible frame only.
import axios from "axios";
import logger from "../config/logger";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const MODEL = process.env.OPENROUTER_VISION_MODEL || process.env.OPENROUTER_MODEL || "google/gemini-3.1-flash-lite";

export const VISION_OK = "Inhalt passt.";
export const VISION_MAYBE = "Inhalt might not be what you wanted.";

export type VisionOpinion = {
  checked: boolean;       // false = no opinion could be formed (no image / no want / error)
  match: boolean | null;  // the model's non-binding judgement
  opinion: string | null; // one of the two fixed strings, or null when !checked
  scope: "image" | "video-frame" | null;
};

const NONE: VisionOpinion = { checked: false, match: null, opinion: null, scope: null };

/**
 * Form a non-binding opinion: does `want` appear in the still at `imageUrl`?
 * Returns one of two FIXED strings. Any failure → checked:false (no opinion shown).
 */
export async function getVisionOpinion(opts: {
  imageUrl: string | null | undefined;
  want: string | null | undefined;
  isVideoFrame?: boolean;
}): Promise<VisionOpinion> {
  const key = process.env.OPENROUTER_API_KEY;
  const want = (opts.want ?? "").trim();
  if (!key || !opts.imageUrl || !want) return NONE;
  try {
    const res = await axios.post(
      OPENROUTER_URL,
      {
        model: MODEL,
        messages: [
          {
            role: "system",
            content:
              "You judge whether a described element appears in an image. This is a non-binding hint, not a decision. " +
              'Reply with STRICT JSON only: {"match": true} or {"match": false}. No other text.',
          },
          {
            role: "user",
            content: [
              { type: "text", text: `Does this image visibly contain: "${want}"? Answer {"match":true|false} only.` },
              { type: "image_url", image_url: { url: opts.imageUrl } },
            ],
          },
        ],
        max_tokens: 20,
        temperature: 0,
      },
      { headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, timeout: 20_000 }
    );
    const raw = String(res.data?.choices?.[0]?.message?.content ?? "");
    const m = raw.match(/\{[^}]*"match"\s*:\s*(true|false)[^}]*\}/i);
    if (!m) return NONE;
    const match = m[1].toLowerCase() === "true";
    return {
      checked: true,
      match,
      opinion: match ? VISION_OK : VISION_MAYBE,
      scope: opts.isVideoFrame ? "video-frame" : "image",
    };
  } catch (err) {
    logger.warn({ err }, "[Vision] opinion failed — no opinion shown");
    return NONE;
  }
}
