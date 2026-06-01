import axios from "axios";
import logger from "../config/logger";
import type { ScoreResult } from "./scoreService";
import { CATEGORY_KEYS, keywordClassify, type CreatorCategory } from "./categoryConfig";

// ─────────────────────────────────────────────────────────────────────────────
// AI verdict for the Klout Score, via OpenRouter. Produces a short, punchy
// "analyst take" that is rendered next to the score. Entirely optional: if the
// API key is missing or the call fails, we return null and the UI renders the
// score without a verdict.
// ─────────────────────────────────────────────────────────────────────────────

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "google/gemini-3.1-flash-lite";

export interface KloutVerdict {
  headline: string; // one punchy sentence
  strength: string; // the standout pillar, one line
  levelUp: string; // what would raise the score, one line
}

export interface VerdictContext {
  displayName: string;
  handle: string;
  platform: string;
  subscribers: number;
  score: ScoreResult;
}

function fallbackVerdict(ctx: VerdictContext): KloutVerdict {
  const top = [...ctx.score.pillars].sort((a, b) => b.value - a.value)[0];
  const weak = [...ctx.score.pillars].sort((a, b) => a.value - b.value)[0];
  return {
    headline: `${ctx.displayName} scores ${ctx.score.total} — ${ctx.score.tier.name} tier.`,
    strength: `${top.label} is the standout (${top.value}/100).`,
    levelUp: `Lift ${weak.label} (${weak.value}/100) to climb tiers.`,
  };
}

function extractJson(text: string): any | null {
  if (!text) return null;
  // Strip markdown code fences, then try the whole string, then the outermost {...}.
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const candidates = [cleaned];
  const first = cleaned.indexOf("{");
  const last = cleaned.lastIndexOf("}");
  if (first >= 0 && last > first) candidates.push(cleaned.slice(first, last + 1));
  for (const c of candidates) {
    try {
      return JSON.parse(c);
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

export async function generateKloutVerdict(
  ctx: VerdictContext
): Promise<KloutVerdict> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return fallbackVerdict(ctx);

  const model = process.env.OPENROUTER_MODEL || DEFAULT_MODEL;

  const pillarLines = ctx.score.pillars
    .map((p) => `${p.label}: ${p.value}/100`)
    .join(", ");

  const system =
    "You are a sharp creator-economy analyst for Klout, a platform where creators are scored 0-1000. " +
    "Given a creator's Klout Score and pillar breakdown, write a confident, specific, non-generic take. " +
    "No hype words, no emojis. Respond ONLY with minified JSON: " +
    '{"headline": string, "strength": string, "levelUp": string}. ' +
    "headline: one punchy sentence (max ~14 words). " +
    "strength: one line naming their best pillar and why it matters. " +
    "levelUp: one line on the single highest-leverage thing to raise their score.";

  const user =
    `Creator: ${ctx.displayName} (@${ctx.handle}) on ${ctx.platform}.\n` +
    `Followers: ${ctx.subscribers}.\n` +
    `Klout Score: ${ctx.score.total}/1000 (${ctx.score.tier.name} tier).\n` +
    `Pillars: ${pillarLines}.`;

  try {
    const res = await axios.post(
      OPENROUTER_URL,
      {
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: 600,
        temperature: 0.7,
        response_format: { type: "json_object" },
        // Gemini 3.x "flash" is a reasoning model: with thinking on it burns the whole
        // token budget on a preamble and hits finish_reason "length" before emitting
        // the JSON. Disable reasoning so the budget goes to the actual answer.
        reasoning: { enabled: false },
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "X-Title": "Klout Score",
        },
        timeout: 12_000,
      }
    );

    // OpenRouter can return 200 with an error body, and content can be a string
    // or an array of parts (some Gemini responses) — normalize all of it.
    const choice = res.data?.choices?.[0];
    const rawContent = choice?.message?.content;
    const content: string = Array.isArray(rawContent)
      ? rawContent.map((p: any) => (typeof p === "string" ? p : p?.text ?? "")).join("")
      : typeof rawContent === "string"
        ? rawContent
        : "";

    const parsed = extractJson(content);
    if (
      parsed &&
      typeof parsed.headline === "string" &&
      typeof parsed.strength === "string" &&
      typeof parsed.levelUp === "string"
    ) {
      return {
        headline: parsed.headline.trim(),
        strength: parsed.strength.trim(),
        levelUp: parsed.levelUp.trim(),
      };
    }

    // Still couldn't parse — log the real evidence so the cause is unambiguous.
    logger.warn(
      {
        handle: ctx.handle,
        model,
        finishReason: choice?.finish_reason,
        apiError: res.data?.error ?? null,
        contentType: Array.isArray(rawContent) ? "array" : typeof rawContent,
        rawPreview: content.slice(0, 400),
      },
      "[Klout Verdict] Unparseable model output, using fallback"
    );
    return fallbackVerdict(ctx);
  } catch (err: any) {
    logger.warn({ handle: ctx.handle, err: err?.message }, "[Klout Verdict] OpenRouter call failed, using fallback");
    return fallbackVerdict(ctx);
  }
}

// ── Category classification ──────────────────────────────────────────────────

export interface ClassifyContext {
  displayName: string;
  handle: string;
  platform: string;
  bio?: string;
  recentTitles?: string[];
}

/**
 * Classify a creator into one fixed category via the LLM, with a deterministic
 * keyword fallback. Fast (tiny output, reasoning disabled). Cached upstream with
 * the score, so the LLM is hit at most once per handle per cache window.
 */
export async function classifyCreatorCategory(ctx: ClassifyContext): Promise<CreatorCategory> {
  const heuristic = keywordClassify(
    [ctx.displayName, ctx.bio ?? "", ...(ctx.recentTitles ?? [])].join(" \n ")
  );

  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return heuristic;

  const model = process.env.OPENROUTER_MODEL || DEFAULT_MODEL;
  const system =
    "You classify a content creator into exactly ONE category. " +
    `Respond with ONLY the category key, nothing else. Valid keys: ${CATEGORY_KEYS.join(", ")}.`;
  const user =
    `Name: ${ctx.displayName}\n` +
    `Handle: @${ctx.handle}\n` +
    `Platform: ${ctx.platform}\n` +
    `Bio: ${ctx.bio || "(none)"}\n` +
    `Recent titles: ${(ctx.recentTitles ?? []).slice(0, 10).join(" | ") || "(none)"}`;

  try {
    const res = await axios.post(
      OPENROUTER_URL,
      {
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: 200,
        temperature: 0,
        reasoning: { enabled: false },
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "X-Title": "Klout Category",
        },
        timeout: 12_000,
      }
    );

    const choice = res.data?.choices?.[0];
    const rawContent = choice?.message?.content;
    const content: string = (
      Array.isArray(rawContent)
        ? rawContent.map((p: any) => (typeof p === "string" ? p : p?.text ?? "")).join("")
        : typeof rawContent === "string"
          ? rawContent
          : ""
    )
      .toLowerCase()
      .trim();

    const exact = CATEGORY_KEYS.find((k) => content === k);
    if (exact) return exact;
    const contained = CATEGORY_KEYS.find((k) => content.includes(k));
    if (contained) return contained;

    logger.warn(
      { handle: ctx.handle, finishReason: choice?.finish_reason, rawPreview: content.slice(0, 120) },
      "[Klout Category] Unparseable category, using keyword heuristic"
    );
    return heuristic;
  } catch (err: any) {
    logger.warn({ handle: ctx.handle, err: err?.message }, "[Klout Category] classify failed, using keyword heuristic");
    return heuristic;
  }
}
