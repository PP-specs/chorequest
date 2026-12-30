import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { DbExecutor } from "@/db";
import type { Household, Profile, Role } from "@/db/types";
import { EconomyError, getHouseholdById, getProfiles } from "@/lib/economy";
import { verifyPin } from "@/lib/auth";

export const APP_TOKEN_PREFIX = "cq_app_";
export const MAX_APP_DATA_BYTES = 512 * 1024; // 512 KB per profile/key to protect Turso & Vercel bandwidth

const APP_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const DATA_KEY_RE = /^[a-z0-9][a-z0-9_.:-]{0,63}$/i;

export interface ExternalHousehold {
  id: number;
  name: string;
  icon: string;
  family_code: string;
  timezone: string;
}

export interface ExternalProfile {
  id: number;
  name: string;
  role: Role;
  avatar_emoji: string;
  color_theme: string;
  particle_theme: string | null;
}

export interface ExternalFamilyPayload {
  version: string;
  household: ExternalHousehold;
  profiles: ExternalProfile[];
}

export interface ConnectedAppTokenRow {
  id: number;
  household_id: number;
  app_id: string;
  label: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export function normalizeAppId(raw: unknown): string {
  const cleaned = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!APP_ID_RE.test(cleaned)) {
    throw new EconomyError(
      "Invalid appId (use 2-32 lowercase letters, digits, '-' or '_')",
      400
    );
  }
  return cleaned;
}

export function normalizeDataKey(raw: unknown): string {
  const cleaned = String(raw ?? "state").trim() || "state";
  if (!DATA_KEY_RE.test(cleaned)) {
    throw new EconomyError(
      "Invalid key (use letters, digits, '_', '-', '.', ':')",
      400
    );
  }
  return cleaned;
}

export function hashAppToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function toExternalFamilyPayload(
  household: Household,
  profiles: Profile[]
): ExternalFamilyPayload {
  const safeHousehold: ExternalHousehold = {
    id: household.id,
    name: household.name,
    icon: household.icon || "🏆",
    family_code: household.family_code,
    timezone: household.timezone || "Asia/Kolkata",
  };
  const safeProfiles: ExternalProfile[] = profiles.map((p) => ({
    id: p.id,
    name: p.name,
    role: p.role,
    avatar_emoji: p.avatar_emoji,
    color_theme: p.color_theme || "indigo",
    particle_theme: p.particle_theme ?? null,
  }));
  const stampRaw = [
    "ext1",
    safeHousehold.id,
    safeHousehold.name,
    safeHousehold.icon,
    safeHousehold.family_code,
    safeHousehold.timezone,
    ...safeProfiles.map(
      (p) =>
        `${p.id}:${p.name}:${p.role}:${p.avatar_emoji}:${p.color_theme}:${p.particle_theme ?? ""}`
    ),
  ].join("|");
  const version = crypto
    .createHash("sha1")
    .update(stampRaw)
    .digest("base64url")
    .slice(0, 16);

  return {
    version,
    household: safeHousehold,
    profiles: safeProfiles,
  };
}

/**
 * Checks optional server-to-server app key allowlist (`FAMILY_HUB_APP_KEYS`).
 * Format: comma-separated `appId:secret` or bare secrets.
 * If unset, token-based access works cleanly out of the box for Find & future web apps.
 */
export function assertOptionalAppKey(req: Request, appId?: string): void {
  const rawEnv = process.env.FAMILY_HUB_APP_KEYS?.trim();
  if (!rawEnv) return;

  const provided = req.headers.get("x-family-app-key")?.trim() || "";
  if (!provided) {
    throw new EconomyError("Missing X-Family-App-Key header", 401);
  }

  const entries = rawEnv
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const ok = entries.some((entry) => {
    const colonIdx = entry.indexOf(":");
    if (colonIdx > 0) {
      const entryApp = entry.slice(0, colonIdx).trim().toLowerCase();
      const entrySecret = entry.slice(colonIdx + 1).trim();
      if (appId && entryApp !== appId && entryApp !== "*") return false;
      return safeEqual(provided, entrySecret);
    }
    return safeEqual(provided, entry);
  });

  if (!ok) {
    throw new EconomyError("Invalid X-Family-App-Key", 403);
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Builds CORS headers for `/api/ext/v1/*`.
 * Since external APIs rely strictly on explicit `Authorization: Bearer` tokens
 * (never ambient cookies), `Access-Control-Allow-Credentials` is never enabled.
 */
export function buildExtCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const allowedEnv = process.env.FAMILY_HUB_ALLOWED_ORIGINS?.trim();
  let allowOrigin = "*";

  if (allowedEnv && origin) {
    const allowedList = allowedEnv
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean);
    const cleanOrigin = origin.replace(/\/+$/, "");
    const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanOrigin);
    if (
      allowedList.includes("*") ||
      allowedList.includes(cleanOrigin) ||
      isLocalhost
    ) {
      allowOrigin = cleanOrigin;
    } else {
      allowOrigin = allowedList[0] || "";
    }
  } else if (origin) {
    allowOrigin = origin;
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin || "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Family-App-Key",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

export function extJson(
  req: Request,
  body: unknown,
  status = 200
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: buildExtCorsHeaders(req),
  });
}

export function extError(req: Request, err: unknown): NextResponse {
  if (err instanceof EconomyError) {
    return extJson(req, { error: err.message }, err.status);
  }
  console.error("Family Hub API error:", err);
  return extJson(req, { error: "Internal server error" }, 500);
}

export function extOptions(req: Request): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: buildExtCorsHeaders(req),
  });
}

export async function issueAppToken(
  db: DbExecutor,
  householdId: number,
  appId: string,
  label = ""
): Promise<{ token: string; tokenId: number }> {
  const cleanLabel = String(label || "").trim().slice(0, 80);
  const rawToken = `${APP_TOKEN_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
  const tokenHash = hashAppToken(rawToken);
  const nowSql = new Date().toISOString().slice(0, 19).replace("T", " ");

  const res = await db.run(
    `INSERT INTO connected_app_tokens (household_id, app_id, token_hash, label, last_used_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    householdId,
    appId,
    tokenHash,
    cleanLabel,
    nowSql,
    nowSql
  );

  return { token: rawToken, tokenId: Number(res.lastInsertRowid) };
}

export interface VerifiedAppContext {
  tokenId: number;
  appId: string;
  household: Household;
}

export async function verifyAppToken(
  db: DbExecutor,
  req: Request
): Promise<VerifiedAppContext> {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) {
    throw new EconomyError("Missing Authorization: Bearer token", 401);
  }
  const rawToken = auth.slice(7).trim();
  if (!rawToken.startsWith(APP_TOKEN_PREFIX) || rawToken.length < 24) {
    throw new EconomyError("Invalid family app token", 401);
  }

  const tokenHash = hashAppToken(rawToken);
  const row = await db.get<ConnectedAppTokenRow>(
    `SELECT id, household_id, app_id, label, last_used_at, revoked_at, created_at
     FROM connected_app_tokens
     WHERE token_hash = ?`,
    tokenHash
  );
  if (!row || row.revoked_at) {
    throw new EconomyError("Family app token is invalid or revoked", 401);
  }

  assertOptionalAppKey(req, row.app_id);

  const household = await getHouseholdById(db, row.household_id);
  if (!household) {
    throw new EconomyError("Household no longer exists", 404);
  }

  // Opportunistically update last_used_at at most once per 15 minutes to keep DB writes low
  const lastMs = row.last_used_at
    ? new Date(row.last_used_at.replace(" ", "T") + "Z").getTime()
    : 0;
  if (Date.now() - lastMs > 15 * 60_000) {
    const nowSql = new Date().toISOString().slice(0, 19).replace("T", " ");
    await db.run(
      "UPDATE connected_app_tokens SET last_used_at = ? WHERE id = ?",
      nowSql,
      row.id
    );
  }

  return { tokenId: row.id, appId: row.app_id, household };
}

export async function revokeAppToken(
  db: DbExecutor,
  tokenId: number,
  householdId?: number
): Promise<boolean> {
  const nowSql = new Date().toISOString().slice(0, 19).replace("T", " ");
  const res =
    householdId !== undefined
      ? await db.run(
          "UPDATE connected_app_tokens SET revoked_at = ? WHERE id = ? AND household_id = ? AND revoked_at IS NULL",
          nowSql,
          tokenId,
          householdId
        )
      : await db.run(
          "UPDATE connected_app_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL",
          nowSql,
          tokenId
        );
  return res.rowsAffected > 0;
}

export async function listActiveAppTokens(
  db: DbExecutor,
  householdId: number
): Promise<ConnectedAppTokenRow[]> {
  return db.all<ConnectedAppTokenRow>(
    `SELECT id, household_id, app_id, label, last_used_at, revoked_at, created_at
     FROM connected_app_tokens
     WHERE household_id = ? AND revoked_at IS NULL
     ORDER BY COALESCE(last_used_at, created_at) DESC, id DESC`,
    householdId
  );
}

// Lightweight per-instance PIN attempt limiter (5 failures per 60s window)
const pinAttempts = new Map<string, { count: number; resetAt: number }>();

export function verifyExternalPinWithRateLimit(
  household: Household,
  profile: Profile | null,
  pin: string,
  rateKey: string
): { ok: true; role: Role } {
  const now = Date.now();
  const bucket = pinAttempts.get(rateKey);
  if (bucket && now < bucket.resetAt && bucket.count >= 5) {
    throw new EconomyError(
      "Too many incorrect PIN attempts. Please wait a minute and try again.",
      429
    );
  }

  const hashToCheck =
    profile?.pin_hash || household.parent_pin_hash;
  if (!verifyPin(pin, hashToCheck)) {
    const next =
      bucket && now < bucket.resetAt
        ? { count: bucket.count + 1, resetAt: bucket.resetAt }
        : { count: 1, resetAt: now + 60_000 };
    pinAttempts.set(rateKey, next);
    throw new EconomyError("Incorrect PIN", 401);
  }

  pinAttempts.delete(rateKey);
  return { ok: true, role: profile?.role ?? "PARENT" };
}

export function resetPinRateLimitForTests(): void {
  pinAttempts.clear();
}

export async function getExternalFamilyBundle(
  db: DbExecutor,
  household: Household
): Promise<ExternalFamilyPayload> {
  const profiles = await getProfiles(db, household.id);
  return toExternalFamilyPayload(household, profiles);
}
