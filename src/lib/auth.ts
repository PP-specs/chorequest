import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cookies } from "next/headers";
import type { Role } from "@/db/types";

export const SESSION_COOKIE_NAME = "chorequest_session";
export const HOUSEHOLD_COOKIE_NAME = "chorequest_household";
export const PRIMARY_PROFILE_COOKIE_NAME = "chorequest_primary";

export interface SessionPayload {
  householdId: number;
  profileId: number;
  role: Role;
  exp: number;
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export function hashPin(pin: string): string {
  if (!isValidPin(pin)) {
    throw new Error("PIN must be exactly 4 digits");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(pin, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string): boolean {
  if (!isValidPin(pin) || !storedHash.includes(":")) return false;
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(pin, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

let cachedSecret: string | null = null;

function getSessionSecret(): string {
  const envSecret =
    process.env.CHOREQUEST_SESSION_SECRET || process.env.AUTH_SECRET;
  if (envSecret) {
    return envSecret;
  }
  if (cachedSecret) return cachedSecret;

  // On serverless platforms with read-only filesystems, derive a deterministic secret from the DB credentials
  if (process.env.TURSO_AUTH_TOKEN || process.env.VERCEL === "1") {
    const seed = `${process.env.TURSO_DATABASE_URL || ""}|${process.env.TURSO_AUTH_TOKEN || ""}|${process.env.VERCEL_PROJECT_ID || "chorequest"}`;
    cachedSecret = crypto.createHash("sha256").update(seed).digest("hex");
    return cachedSecret;
  }

  const secretPath = path.join(process.cwd(), "data", ".session-secret");
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, "utf8").trim();
      if (existing.length >= 32) {
        cachedSecret = existing;
        return cachedSecret;
      }
    }
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    cachedSecret = generated;
    return cachedSecret;
  } catch {
    cachedSecret = "chorequest-ephemeral-dev-secret-change-in-prod";
    return cachedSecret;
  }
}

export function signSessionToken(
  payload: Omit<SessionPayload, "exp">,
  ttlSeconds = 60 * 60 * 24 * 7
): string {
  const full: SessionPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as SessionPayload;
    if (
      typeof parsed.householdId !== "number" ||
      typeof parsed.profileId !== "number" ||
      (parsed.role !== "PARENT" && parsed.role !== "KID") ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionPayload | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

function signSignedJsonToken(purpose: string, data: object): string {
  const encoded = Buffer.from(JSON.stringify(data), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${purpose}:${encoded}`)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySignedJsonToken<T>(
  purpose: string,
  token: string | undefined
): T | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${purpose}:${encoded}`)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function signHouseholdToken(householdId: number): string {
  return signSignedJsonToken("hh", { householdId });
}

export function verifyHouseholdToken(token: string | undefined): number | null {
  const parsed = verifySignedJsonToken<{ householdId?: number }>("hh", token);
  return parsed && typeof parsed.householdId === "number"
    ? parsed.householdId
    : null;
}

export function signPrimaryProfileToken(
  householdId: number,
  profileId: number
): string {
  return signSignedJsonToken("primary", { householdId, profileId });
}

export function verifyPrimaryProfileToken(
  token: string | undefined
): { householdId: number; profileId: number } | null {
  const parsed = verifySignedJsonToken<{
    householdId?: number;
    profileId?: number;
  }>("primary", token);
  if (
    !parsed ||
    typeof parsed.householdId !== "number" ||
    typeof parsed.profileId !== "number"
  ) {
    return null;
  }
  return { householdId: parsed.householdId, profileId: parsed.profileId };
}

export async function getBoundHouseholdId(): Promise<number | null> {
  const store = await cookies();
  const hhToken = store.get(HOUSEHOLD_COOKIE_NAME)?.value;
  const fromHh = verifyHouseholdToken(hhToken);
  if (fromHh !== null) return fromHh;

  const sessToken = store.get(SESSION_COOKIE_NAME)?.value;
  const sess = verifySessionToken(sessToken);
  return sess ? sess.householdId : null;
}

export async function getPrimaryDeviceProfileId(
  householdId: number
): Promise<number | null> {
  const store = await cookies();
  const token = store.get(PRIMARY_PROFILE_COOKIE_NAME)?.value;
  const parsed = verifyPrimaryProfileToken(token);
  if (!parsed || parsed.householdId !== householdId) return null;
  return parsed.profileId;
}
