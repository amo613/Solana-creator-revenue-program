// telegramService — bot plumbing for the marketplace TELEGRAM_JOIN checker
// (user directive 2026-06-11: build it, deterministic, no admin involvement).
//
// Flow: creator opens t.me/<bot>?start=<linkToken> → Telegram calls our webhook
// → we map their Telegram user id to their wallet (NotificationContact.
// telegramChatId — column existed since the notifications plan). Verification
// then asks getChatMember(@group, userId): member/admin/creator = joined.
// The brand's only setup: make the group public (@username) or add the bot.

import axios from "axios";
import crypto from "crypto";
import prisma from "../config/database";
import logger from "../config/logger";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const API = `https://api.telegram.org/bot${BOT_TOKEN}`;
const BACKEND_PUBLIC_URL = (process.env.BACKEND_PUBLIC_URL || "").replace(/\/$/, "");

// webhook auth secret derived from the bot token — no extra env var
export function telegramWebhookSecret(): string {
  return crypto.createHash("sha256").update(`tg-webhook:${BOT_TOKEN}`).digest("hex").slice(0, 48);
}

let cachedBotUsername: string | null = null;
export async function getBotUsername(): Promise<string | null> {
  if (!BOT_TOKEN) return null;
  if (cachedBotUsername) return cachedBotUsername;
  try {
    const res = await axios.get(`${API}/getMe`, { timeout: 10_000 });
    cachedBotUsername = res.data?.result?.username ?? null;
    return cachedBotUsername;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "[Telegram] getMe failed");
    return null;
  }
}

/** Register the bot webhook on boot (idempotent; skipped on localhost). */
export async function ensureTelegramWebhook(): Promise<{ ok: boolean; error?: string }> {
  if (!BOT_TOKEN) return { ok: false, error: "TELEGRAM_BOT_TOKEN not set" };
  if (!BACKEND_PUBLIC_URL || BACKEND_PUBLIC_URL.includes("localhost")) {
    return { ok: false, error: "Skipped (no public BACKEND_PUBLIC_URL)" };
  }
  try {
    const res = await axios.post(`${API}/setWebhook`, {
      url: `${BACKEND_PUBLIC_URL}/api/webhooks/telegram`,
      secret_token: telegramWebhookSecret(),
      allowed_updates: ["message"],
    }, { timeout: 10_000 });
    return res.data?.ok ? { ok: true } : { ok: false, error: JSON.stringify(res.data) };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Deep link the creator opens once to bind their Telegram account. */
export async function getTelegramLinkForWallet(wallet: string): Promise<{ link: string | null; linked: boolean }> {
  const contact = await prisma.notificationContact.upsert({
    where: { walletAddress: wallet },
    create: { walletAddress: wallet, telegramLinkToken: crypto.randomBytes(16).toString("hex") },
    update: {},
  });
  let token = contact.telegramLinkToken;
  if (!token) {
    token = crypto.randomBytes(16).toString("hex");
    await prisma.notificationContact.update({ where: { walletAddress: wallet }, data: { telegramLinkToken: token } });
  }
  const username = await getBotUsername();
  return {
    link: username ? `https://t.me/${username}?start=${token}` : null,
    linked: !!contact.telegramChatId,
  };
}

/** Handle a Telegram webhook update: /start <linkToken> binds the account. */
export async function handleTelegramUpdate(update: any): Promise<void> {
  const msg = update?.message;
  const text: string = msg?.text ?? "";
  const fromId = msg?.from?.id;
  const chatId = msg?.chat?.id;
  if (!fromId || !text.startsWith("/start")) return;

  const token = text.split(/\s+/)[1]?.trim();
  if (!token) {
    await sendTelegramMessage(chatId, "Hi! Open the connect link from your Klout profile to link your account.");
    return;
  }
  const contact = await prisma.notificationContact.findFirst({ where: { telegramLinkToken: token } });
  if (!contact) {
    await sendTelegramMessage(chatId, "This link is invalid or expired — get a fresh one in Klout (My Deals).");
    return;
  }
  await prisma.notificationContact.update({
    where: { walletAddress: contact.walletAddress },
    data: { telegramChatId: String(fromId) },
  });
  await sendTelegramMessage(chatId, "✅ Connected! Telegram quests can now be verified automatically.");
  logger.info(`[Telegram] linked tg:${fromId} → ${contact.walletAddress.slice(0, 8)}…`);
}

// Returns true on a confirmed send, false otherwise — so notify() can roll back its
// dedup log and retry. Existing fire-and-forget callers (marketplace) simply ignore it.
export async function sendTelegramMessage(chatId: number | string, text: string): Promise<boolean> {
  if (!BOT_TOKEN || !chatId) return false;
  try {
    await axios.post(`${API}/sendMessage`, { chat_id: chatId, text }, { timeout: 10_000 });
    return true;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, "[Telegram] sendMessage failed");
    return false;
  }
}

/**
 * Deterministic TELEGRAM_JOIN check: is the creator's bound Telegram user a
 * member of the group? groupRef = "@groupusername" (public group/channel) or a
 * raw chat id. The bot must be in the group to query membership.
 */
export async function checkTelegramJoin(groupRef: string, telegramUserId: string): Promise<{ joined: boolean; detail: string }> {
  if (!BOT_TOKEN) return { joined: false, detail: "bot not configured" };
  const chat_id = groupRef.startsWith("@") || /^-?\d+$/.test(groupRef) ? groupRef : `@${groupRef}`;
  try {
    const res = await axios.get(`${API}/getChatMember`, {
      params: { chat_id, user_id: telegramUserId },
      timeout: 10_000,
    });
    const status = res.data?.result?.status ?? "unknown";
    return { joined: ["member", "administrator", "creator"].includes(status), detail: status };
  } catch (err: any) {
    const desc = err?.response?.data?.description ?? err.message;
    // "user not found" / "PARTICIPANT_ID_INVALID" = definitively not a member
    if (/not found|PARTICIPANT/i.test(String(desc))) return { joined: false, detail: "not a member" };
    logger.warn({ desc, chat_id }, "[Telegram] getChatMember failed");
    return { joined: false, detail: `check failed: ${desc}` };
  }
}
