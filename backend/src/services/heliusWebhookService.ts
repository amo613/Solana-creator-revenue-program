/**
 * Helius Webhook Service — programmatic create/update of webhooks.
 * One webhook monitors: 3 program IDs + all creator token mints (for presale + Raydium trades).
 * No dashboard setup required; all via Helius API.
 */

import prisma from "../config/database";

const HELIUS_API_BASE = "https://api.helius.xyz";
const HELIUS_API_KEY = process.env.HELIUS_API_KEY;

function getWebhookBaseUrl(): string {
  const u =
    process.env.WEBHOOK_BASE_URL ||
    process.env.RAILWAY_STATIC_URL ||
    process.env.VERCEL_URL;
  if (u) {
    const base = u.replace(/\/$/, "");
    return base.startsWith("http") ? base : `https://${base}`;
  }
  const port = process.env.PORT || "3001";
  return `http://localhost:${port}`;
}
const WEBHOOK_BASE_URL = getWebhookBaseUrl();

export const WEBHOOK_PATH = "/api/webhooks/helius";
export const LP_WEBHOOK_PATH = "/api/webhooks/helius-lp";
export const ESCROW_WEBHOOK_PATH = "/api/webhooks/helius-escrow";

export type WebhookType = "enhanced" | "raw" | "enhancedDevnet" | "rawDevnet";

interface HeliusWebhook {
  webhookID: string;
  webhookURL: string;
  accountAddresses: string[];
  webhookType?: WebhookType;
  transactionTypes?: string[];
  authHeader?: string;
}

function getApiUrl(path: string): string {
  if (!HELIUS_API_KEY) throw new Error("HELIUS_API_KEY is not set");
  const sep = path.includes("?") ? "&" : "?";
  return `${HELIUS_API_BASE}${path}${sep}api-key=${HELIUS_API_KEY}`;
}

async function heliusFetch<T>(
  path: string,
  options?: { method?: string; body?: Record<string, unknown> }
): Promise<T> {
  const url = getApiUrl(path);
  const { body, method = "GET", ...rest } = options || {};
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
    },
    ...(body != null && { body: JSON.stringify(body) }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Helius API ${res.status}: ${text}`);
  }
  if (res.status === 204 || res.headers.get("content-length") === "0")
    return undefined as T;
  return res.json() as Promise<T>;
}

/** GET all webhooks for the API key */
export async function getAllWebhooks(): Promise<HeliusWebhook[]> {
  return heliusFetch<HeliusWebhook[]>("/v0/webhooks", { method: "GET" });
}

/** GET one webhook by ID */
export async function getWebhook(webhookID: string): Promise<HeliusWebhook> {
  return heliusFetch<HeliusWebhook>(`/v0/webhooks/${webhookID}`, {
    method: "GET",
  });
}

const WEBHOOK_BODY_DEFAULTS = {
  transactionTypes: ["ANY"] as string[],
  txnStatus: "success",
};

/** POST create webhook */
export async function createWebhook(body: {
  webhookURL: string;
  accountAddresses: string[];
  webhookType: WebhookType;
  transactionTypes?: string[];
  txnStatus?: string;
}): Promise<HeliusWebhook> {
  return heliusFetch<HeliusWebhook>("/v0/webhooks", {
    method: "POST",
    body: { ...WEBHOOK_BODY_DEFAULTS, ...body },
  });
}

/** PUT update webhook */
export async function updateWebhook(
  webhookID: string,
  body: {
    webhookURL: string;
    accountAddresses: string[];
    webhookType: WebhookType;
    transactionTypes?: string[];
    txnStatus?: string;
  }
): Promise<HeliusWebhook> {
  return heliusFetch<HeliusWebhook>(`/v0/webhooks/${webhookID}`, {
    method: "PUT",
    body: { ...WEBHOOK_BODY_DEFAULTS, ...body },
  });
}

/** DELETE webhook */
export async function deleteWebhook(webhookID: string): Promise<void> {
  await heliusFetch(`/v0/webhooks/${webhookID}`, { method: "DELETE" });
}

function getWebhookType(): WebhookType {
  const rpc = process.env.SOLANA_RPC_URL || "";
  return rpc.includes("devnet") ? "enhancedDevnet" : "enhanced";
}

/** Build list of account addresses: 3 program IDs + all creator token mints from DB */
export async function getAccountAddresses(): Promise<string[]> {
  const programIds = [
    process.env.CREATOR_MARKET_PROGRAM_ID,
    process.env.TOKEN_FACTORY_PROGRAM_ID,
    process.env.DIVIDEND_DISTRIBUTOR_PROGRAM_ID,
  ].filter(Boolean) as string[];

  const creators = await prisma.creator.findMany({
    where: { tokenMint: { not: null } },
    select: { tokenMint: true },
  });
  const mints = creators
    .map((c) => c.tokenMint)
    .filter((m): m is string => m != null && m.length > 0);

  const set = new Set<string>([...programIds, ...mints]);
  return Array.from(set);
}

/** Ensure our webhook exists: create if missing, or update if addresses changed. Call at startup. */
export async function ensureWebhook(): Promise<{
  ok: boolean;
  webhookID?: string;
  created?: boolean;
  updated?: boolean;
  error?: string;
}> {
  if (!HELIUS_API_KEY) {
    return { ok: false, error: "HELIUS_API_KEY not set" };
  }

  const webhookURL = `${WEBHOOK_BASE_URL}${WEBHOOK_PATH}`;
  if (WEBHOOK_BASE_URL.includes("localhost")) {
    return {
      ok: true,
      error: "Skipped (localhost); set WEBHOOK_BASE_URL or deploy for real webhook",
    };
  }

  const webhookType = getWebhookType();
  const accountAddresses = await getAccountAddresses();

  try {
    const list = await getAllWebhooks();
    const existing = list.find((w) => w.webhookURL === webhookURL);

    if (existing) {
      const currentAddrs = new Set(existing.accountAddresses || []);
      const desiredSet = new Set(accountAddresses);
      const same =
        currentAddrs.size === desiredSet.size &&
        accountAddresses.every((a) => currentAddrs.has(a));
      if (same) {
        return { ok: true, webhookID: existing.webhookID, created: false, updated: false };
      }
      await updateWebhook(existing.webhookID, {
        webhookURL,
        accountAddresses,
        webhookType,
        ...WEBHOOK_BODY_DEFAULTS,
      });
      return { ok: true, webhookID: existing.webhookID, created: false, updated: true };
    }

    const created = await createWebhook({
      webhookURL,
      accountAddresses,
      webhookType,
      ...WEBHOOK_BODY_DEFAULTS,
    });
    return {
      ok: true,
      webhookID: created.webhookID,
      created: true,
      updated: false,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

/** Collect all LP NFT mints currently tracked in DB */
async function getLpNftMints(): Promise<string[]> {
  const positions = await prisma.liquidityPosition.findMany({
    select: { nftMint: true },
  });
  return positions.map((p) => p.nftMint).filter(Boolean);
}

/** Ensure LP-specific webhook exists (separate from the main program webhook). Call at startup. */
export async function ensureLpWebhook(): Promise<{
  ok: boolean;
  webhookID?: string;
  created?: boolean;
  updated?: boolean;
  error?: string;
}> {
  if (!HELIUS_API_KEY) {
    return { ok: false, error: "HELIUS_API_KEY not set" };
  }

  const webhookURL = `${WEBHOOK_BASE_URL}${LP_WEBHOOK_PATH}`;
  if (WEBHOOK_BASE_URL.includes("localhost")) {
    return {
      ok: true,
      error: "Skipped (localhost); set WEBHOOK_BASE_URL for real LP NFT webhook",
    };
  }

  try {
    const webhookType = getWebhookType();
    const accountAddresses = await getLpNftMints();

    const list = await getAllWebhooks();
    const existing = list.find((w) => w.webhookURL === webhookURL);

    if (existing) {
      // Always force-update so the address list is always in sync with the DB
      await updateWebhook(existing.webhookID, {
        webhookURL,
        accountAddresses,
        webhookType,
        ...WEBHOOK_BODY_DEFAULTS,
      });
      return { ok: true, webhookID: existing.webhookID, created: false, updated: true };
    }

    const created = await createWebhook({
      webhookURL,
      accountAddresses,
      webhookType,
      ...WEBHOOK_BODY_DEFAULTS,
    });
    return { ok: true, webhookID: created.webhookID, created: true, updated: false };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

/**
 * Ensure the SEPARATE brand-escrow webhook exists (third webhook — deliberately
 * NOT merged into the token or LP-NFT webhooks). Watches exactly one address:
 * the brand-escrow program, so every campaign/deal/quest tx lands on
 * ESCROW_WEBHOOK_PATH and gets indexed into EscrowEvent rows.
 */
export async function ensureEscrowWebhook(): Promise<{
  ok: boolean;
  webhookID?: string;
  created?: boolean;
  updated?: boolean;
  error?: string;
}> {
  if (!HELIUS_API_KEY) {
    return { ok: false, error: "HELIUS_API_KEY not set" };
  }
  const programId = process.env.BRAND_ESCROW_PROGRAM_ID;
  if (!programId) {
    return { ok: false, error: "BRAND_ESCROW_PROGRAM_ID not set" };
  }

  const webhookURL = `${WEBHOOK_BASE_URL}${ESCROW_WEBHOOK_PATH}`;
  if (WEBHOOK_BASE_URL.includes("localhost")) {
    return {
      ok: true,
      error: "Skipped (localhost); set WEBHOOK_BASE_URL for real escrow webhook",
    };
  }

  try {
    const webhookType = getWebhookType();
    const accountAddresses = [programId];

    const list = await getAllWebhooks();
    const existing = list.find((w) => w.webhookURL === webhookURL);

    if (existing) {
      await updateWebhook(existing.webhookID, {
        webhookURL,
        accountAddresses,
        webhookType,
        ...WEBHOOK_BODY_DEFAULTS,
      });
      return { ok: true, webhookID: existing.webhookID, created: false, updated: true };
    }

    const created = await createWebhook({
      webhookURL,
      accountAddresses,
      webhookType,
      ...WEBHOOK_BODY_DEFAULTS,
    });
    return { ok: true, webhookID: created.webhookID, created: true, updated: false };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

/** Add a single LP NFT mint to the LP webhook. Call after a new LP position is created. */
export async function addLpNftToWebhook(nftMint: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (!HELIUS_API_KEY) {
    return { ok: false, error: "HELIUS_API_KEY not set" };
  }

  const webhookURL = `${WEBHOOK_BASE_URL}${LP_WEBHOOK_PATH}`;

  try {
    const list = await getAllWebhooks();
    const existing = list.find((w) => w.webhookURL === webhookURL);
    if (!existing) {
      return { ok: false, error: "No LP webhook found; run ensureLpWebhook first" };
    }

    const current = (existing.accountAddresses || []) as string[];
    if (current.includes(nftMint)) {
      return { ok: true };
    }

    const accountAddresses = [...current, nftMint];
    await updateWebhook(existing.webhookID, {
      webhookURL,
      accountAddresses,
      webhookType: getWebhookType(),
      ...WEBHOOK_BODY_DEFAULTS,
    });
    return { ok: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

/** Add a new creator mint to the existing webhook. Call after creating a token. */
export async function addMintToWebhook(mint: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (!HELIUS_API_KEY) {
    return { ok: false, error: "HELIUS_API_KEY not set" };
  }

  const webhookURL = `${WEBHOOK_BASE_URL}${WEBHOOK_PATH}`;

  try {
    const list = await getAllWebhooks();
    const existing = list.find((w) => w.webhookURL === webhookURL);
    if (!existing) {
      return { ok: false, error: "No existing webhook found; run ensureWebhook first" };
    }

    const current = (existing.accountAddresses || []) as string[];
    if (current.includes(mint)) {
      return { ok: true };
    }

    const accountAddresses = [...current, mint];
    await updateWebhook(existing.webhookID, {
      webhookURL,
      accountAddresses,
      webhookType: getWebhookType(),
      ...WEBHOOK_BODY_DEFAULTS,
    });
    return { ok: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}
