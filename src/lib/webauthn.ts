import crypto from "node:crypto";
import type { DbExecutor } from "@/db";
import type { PasskeyCredentialSummary, Profile } from "@/db/types";
import { EconomyError } from "@/lib/economy";

export interface WebAuthnRpConfig {
  rpID: string;
  rpName: string;
  origin: string;
}

export interface PasskeyRegistrationPayload {
  id: string;
  rawId?: string;
  publicKey?: string;
  publicKeyAlgorithm?: number;
  transports?: string[];
  deviceLabel?: string;
  response: {
    clientDataJSON: string;
    authenticatorData?: string;
    attestationObject?: string;
  };
}

export interface PasskeyAuthPayload {
  id: string;
  rawId?: string;
  response: {
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
  };
}

interface StoredPasskeyRow {
  id: string;
  household_id: number;
  profile_id: number;
  public_key: string;
  counter: number;
  transports_json: string;
  device_label: string;
  created_at: string;
  last_used_at: string | null;
}

const P256_SPKI_PREFIX = Buffer.from(
  "3059301306072a8648ce3d020106082a8648ce3d03010703420004",
  "hex"
);

/**
 * Resolves WebAuthn RP ID & Origin from incoming HTTP request headers,
 * supporting both production HTTPS (Vercel) and local development.
 */
export function resolveWebAuthnRp(req: Request): WebAuthnRpConfig {
  const reqUrl = new URL(req.url);
  const rawHost =
    req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    req.headers.get("host")?.trim() ||
    reqUrl.host;
  const hostNoPort = rawHost.split(":")[0].toLowerCase();
  const originHeader = req.headers.get("origin")?.trim();

  let origin: string;
  if (originHeader) {
    try {
      const parsedOrigin = new URL(originHeader);
      origin = parsedOrigin.origin;
    } catch {
      origin = reqUrl.origin;
    }
  } else {
    const proto =
      req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      (hostNoPort === "localhost" || hostNoPort === "127.0.0.1"
        ? "http"
        : "https");
    origin = `${proto}://${rawHost}`;
  }

  const originHost = new URL(origin).hostname.toLowerCase();
  const rpID = originHost || hostNoPort || "localhost";
  return {
    rpID,
    rpName: "ChoreQuest",
    origin,
  };
}

/**
 * Minimal CBOR reader supporting map, byte-string, and integer values needed to extract
 * `authData` + ES256 `(x, y)` coordinates if `response.getPublicKey()` is absent.
 */
function readCbor(buf: Buffer, offset = 0): { value: unknown; nextOffset: number } {
  if (offset >= buf.length) {
    throw new EconomyError("Malformed WebAuthn CBOR payload", 400);
  }
  const initial = buf[offset];
  const major = initial >> 5;
  const addl = initial & 0x1f;
  let cursor = offset + 1;

  const readUint = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) {
      const v = buf.readUInt8(cursor);
      cursor += 1;
      return v;
    }
    if (info === 25) {
      const v = buf.readUInt16BE(cursor);
      cursor += 2;
      return v;
    }
    if (info === 26) {
      const v = buf.readUInt32BE(cursor);
      cursor += 4;
      return v;
    }
    throw new EconomyError("Unsupported CBOR integer width", 400);
  };

  if (major === 0) {
    return { value: readUint(addl), nextOffset: cursor };
  }
  if (major === 1) {
    return { value: -1 - readUint(addl), nextOffset: cursor };
  }
  if (major === 2) {
    const len = readUint(addl);
    const slice = buf.subarray(cursor, cursor + len);
    return { value: slice, nextOffset: cursor + len };
  }
  if (major === 3) {
    const len = readUint(addl);
    const str = buf.subarray(cursor, cursor + len).toString("utf8");
    return { value: str, nextOffset: cursor + len };
  }
  if (major === 4) {
    const len = readUint(addl);
    const arr: unknown[] = [];
    for (let i = 0; i < len; i++) {
      const item = readCbor(buf, cursor);
      arr.push(item.value);
      cursor = item.nextOffset;
    }
    return { value: arr, nextOffset: cursor };
  }
  if (major === 5) {
    const len = readUint(addl);
    const map = new Map<string | number, unknown>();
    for (let i = 0; i < len; i++) {
      const k = readCbor(buf, cursor);
      const v = readCbor(buf, k.nextOffset);
      map.set(k.value as string | number, v.value);
      cursor = v.nextOffset;
    }
    return { value: map, nextOffset: cursor };
  }
  if (major === 6) {
    readUint(addl);
    return readCbor(buf, cursor);
  }
  if (major === 7) {
    if (addl === 20) return { value: false, nextOffset: cursor };
    if (addl === 21) return { value: true, nextOffset: cursor };
    if (addl === 22) return { value: null, nextOffset: cursor };
  }
  throw new EconomyError("Unsupported CBOR token in passkey data", 400);
}

function extractSpkiFromAttestationAuthData(authData: Buffer): string {
  if (authData.length < 55) {
    throw new EconomyError("Authenticator data missing credential details", 400);
  }
  const flags = authData[32];
  if ((flags & 0x40) === 0) {
    throw new EconomyError("Attested credential flag not present", 400);
  }
  const credIdLen = authData.readUInt16BE(53);
  const coseOffset = 55 + credIdLen;
  if (authData.length <= coseOffset) {
    throw new EconomyError("Missing COSE public key in authenticator data", 400);
  }
  const { value } = readCbor(authData, coseOffset);
  if (!(value instanceof Map)) {
    throw new EconomyError("Invalid COSE key structure", 400);
  }
  const kty = value.get(1);
  const alg = value.get(3);
  const crv = value.get(-1);
  const x = value.get(-2);
  const y = value.get(-3);
  if (
    kty !== 2 ||
    alg !== -7 ||
    crv !== 1 ||
    !Buffer.isBuffer(x) ||
    !Buffer.isBuffer(y) ||
    x.length !== 32 ||
    y.length !== 32
  ) {
    throw new EconomyError("Unsupported passkey algorithm (requires ES256 or SPKI)", 400);
  }
  const spki = Buffer.concat([P256_SPKI_PREFIX, x, y]);
  return spki.toString("base64url");
}

function parseClientData(
  clientDataBase64Url: string,
  expectedType: "webauthn.create" | "webauthn.get",
  expectedOrigin: string
): { challenge: string; clientDataBuf: Buffer } {
  const clientDataBuf = Buffer.from(clientDataBase64Url, "base64url");
  let parsed: { type?: string; challenge?: string; origin?: string };
  try {
    parsed = JSON.parse(clientDataBuf.toString("utf8")) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };
  } catch {
    throw new EconomyError("Malformed WebAuthn clientDataJSON", 400);
  }
  if (parsed.type !== expectedType) {
    throw new EconomyError("Unexpected WebAuthn ceremony type", 400);
  }
  if (!parsed.challenge || typeof parsed.challenge !== "string") {
    throw new EconomyError("Missing WebAuthn challenge", 400);
  }
  if (parsed.origin !== expectedOrigin) {
    throw new EconomyError("Origin mismatch during passkey check", 401);
  }
  return { challenge: parsed.challenge, clientDataBuf };
}

function verifyAuthDataHeader(
  authData: Buffer,
  expectedRpId: string,
  requireUserVerification = false
): { flags: number; counter: number } {
  if (authData.length < 37) {
    throw new EconomyError("Invalid authenticator data length", 400);
  }
  const expectedRpHash = crypto.createHash("sha256").update(expectedRpId).digest();
  const rpHash = authData.subarray(0, 32);
  if (!crypto.timingSafeEqual(rpHash, expectedRpHash)) {
    throw new EconomyError("RP ID mismatch on passkey response", 401);
  }
  const flags = authData[32];
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  if (!userPresent) {
    throw new EconomyError("User presence check failed", 401);
  }
  if (requireUserVerification && !userVerified) {
    throw new EconomyError("Face ID / biometric verification required", 401);
  }
  const counter = authData.readUInt32BE(33);
  return { flags, counter };
}

async function consumeChallenge(
  db: DbExecutor,
  householdId: number,
  profileId: number,
  kind: "REGISTER" | "AUTH",
  challenge: string
): Promise<void> {
  await db.run(
    "DELETE FROM webauthn_challenges WHERE expires_at < datetime('now')"
  );
  const res = await db.run(
    `DELETE FROM webauthn_challenges
     WHERE challenge = ? AND household_id = ? AND profile_id = ? AND kind = ?
       AND expires_at >= datetime('now')`,
    challenge,
    householdId,
    profileId,
    kind
  );
  if (res.rowsAffected !== 1) {
    throw new EconomyError(
      "Passkey verification expired or already used. Please try again.",
      401
    );
  }
}

export async function getPasskeysForProfile(
  db: DbExecutor,
  householdId: number,
  profileId: number
): Promise<PasskeyCredentialSummary[]> {
  return db.all<PasskeyCredentialSummary>(
    `SELECT id, profile_id, device_label, created_at, last_used_at
     FROM passkey_credentials
     WHERE household_id = ? AND profile_id = ?
     ORDER BY created_at DESC`,
    householdId,
    profileId
  );
}

export async function getProfileIdsWithPasskeys(
  db: DbExecutor,
  householdId: number
): Promise<Set<number>> {
  const rows = await db.all<{ profile_id: number }>(
    "SELECT DISTINCT profile_id FROM passkey_credentials WHERE household_id = ?",
    householdId
  );
  return new Set(rows.map((r) => r.profile_id));
}

export async function removePasskeyCredential(
  db: DbExecutor,
  householdId: number,
  profileId: number,
  credentialId: string
): Promise<void> {
  const res = await db.run(
    "DELETE FROM passkey_credentials WHERE id = ? AND household_id = ? AND profile_id = ?",
    credentialId,
    householdId,
    profileId
  );
  if (res.rowsAffected === 0) {
    throw new EconomyError("Passkey not found", 404);
  }
}

export type BiometricRegistrationMode = "face" | "touch";

export async function createRegistrationOptions(
  db: DbExecutor,
  householdId: number,
  profile: Profile,
  rp: WebAuthnRpConfig,
  mode: BiometricRegistrationMode = "face"
) {
  await db.run(
    "DELETE FROM webauthn_challenges WHERE expires_at < datetime('now')"
  );
  const challenge = crypto.randomBytes(32).toString("base64url");
  await db.run(
    `INSERT INTO webauthn_challenges (challenge, household_id, profile_id, kind, expires_at)
     VALUES (?, ?, ?, 'REGISTER', datetime('now', '+5 minutes'))`,
    challenge,
    householdId,
    profile.id
  );

  const existing = await getPasskeysForProfile(db, householdId, profile.id);
  const userId = Buffer.from(`cq-${householdId}-${profile.id}`, "utf8").toString(
    "base64url"
  );

  return {
    challenge,
    rp: { name: rp.rpName, id: rp.rpID },
    user: {
      id: userId,
      name: `${profile.name.toLowerCase().replace(/\s+/g, "-")}-${profile.id}`,
      displayName: `${profile.avatar_emoji} ${profile.name}`,
    },
    pubKeyCredParams: [
      { type: "public-key" as const, alg: -7 },
      { type: "public-key" as const, alg: -257 },
    ],
    timeout: 60000,
    attestation: "none" as const,
    authenticatorSelection:
      mode === "touch"
        ? {
            residentKey: "preferred" as const,
            userVerification: "preferred" as const,
          }
        : {
            authenticatorAttachment: "platform" as const,
            residentKey: "preferred" as const,
            userVerification: "preferred" as const,
          },
    excludeCredentials: existing.map((c) => ({
      id: c.id,
      type: "public-key" as const,
    })),
  };
}

export async function verifyRegistrationAndSave(
  db: DbExecutor,
  householdId: number,
  profile: Profile,
  payload: PasskeyRegistrationPayload,
  rp: WebAuthnRpConfig
): Promise<PasskeyCredentialSummary> {
  if (!payload?.id || !payload?.response?.clientDataJSON) {
    throw new EconomyError("Incomplete passkey registration payload", 400);
  }

  const { challenge } = parseClientData(
    payload.response.clientDataJSON,
    "webauthn.create",
    rp.origin
  );
  await consumeChallenge(db, householdId, profile.id, "REGISTER", challenge);

  let authDataBuf: Buffer | null = payload.response.authenticatorData
    ? Buffer.from(payload.response.authenticatorData, "base64url")
    : null;

  if (!authDataBuf && payload.response.attestationObject) {
    const attObj = readCbor(
      Buffer.from(payload.response.attestationObject, "base64url")
    ).value;
    if (attObj instanceof Map) {
      const rawAuthData = attObj.get("authData");
      if (Buffer.isBuffer(rawAuthData)) {
        authDataBuf = rawAuthData;
      }
    }
  }

  if (!authDataBuf) {
    throw new EconomyError("Missing authenticatorData in registration", 400);
  }

  const { counter } = verifyAuthDataHeader(authDataBuf, rp.rpID, false);

  let spkiBase64Url = payload.publicKey?.trim() || "";
  if (!spkiBase64Url) {
    spkiBase64Url = extractSpkiFromAttestationAuthData(authDataBuf);
  }

  // Validate SPKI public key strictly with Node crypto before persisting
  const keyObj = crypto.createPublicKey({
    key: Buffer.from(spkiBase64Url, "base64url"),
    format: "der",
    type: "spki",
  });
  if (keyObj.asymmetricKeyType !== "ec" && keyObj.asymmetricKeyType !== "rsa") {
    throw new EconomyError("Unsupported passkey public key type", 400);
  }

  const cleanLabel = (payload.deviceLabel || "Face ID / Device Passkey")
    .trim()
    .slice(0, 60);
  const transportsJson = JSON.stringify(
    Array.isArray(payload.transports)
      ? payload.transports.filter((t) => typeof t === "string").slice(0, 6)
      : []
  );

  await db.run(
    `INSERT INTO passkey_credentials (
      id, household_id, profile_id, public_key, counter, transports_json, device_label
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      household_id = excluded.household_id,
      profile_id = excluded.profile_id,
      public_key = excluded.public_key,
      counter = excluded.counter,
      transports_json = excluded.transports_json,
      device_label = excluded.device_label`,
    payload.id,
    householdId,
    profile.id,
    spkiBase64Url,
    counter,
    transportsJson,
    cleanLabel || "Face ID / Device Passkey"
  );

  return (await db.get<PasskeyCredentialSummary>(
    `SELECT id, profile_id, device_label, created_at, last_used_at
     FROM passkey_credentials WHERE id = ?`,
    payload.id
  ))!;
}

export async function createAuthOptions(
  db: DbExecutor,
  householdId: number,
  profile: Profile,
  rp: WebAuthnRpConfig
) {
  const creds = await db.all<StoredPasskeyRow>(
    `SELECT * FROM passkey_credentials
     WHERE household_id = ? AND profile_id = ?`,
    householdId,
    profile.id
  );
  if (creds.length === 0) {
    throw new EconomyError("No Face ID / passkey registered for this parent", 404);
  }

  await db.run(
    "DELETE FROM webauthn_challenges WHERE expires_at < datetime('now')"
  );
  const challenge = crypto.randomBytes(32).toString("base64url");
  await db.run(
    `INSERT INTO webauthn_challenges (challenge, household_id, profile_id, kind, expires_at)
     VALUES (?, ?, ?, 'AUTH', datetime('now', '+5 minutes'))`,
    challenge,
    householdId,
    profile.id
  );

  return {
    challenge,
    rpId: rp.rpID,
    timeout: 60000,
    userVerification: "preferred" as const,
    allowCredentials: creds.map((c) => {
      let transports: string[] = [];
      try {
        const parsed = JSON.parse(c.transports_json);
        if (Array.isArray(parsed)) {
          transports = parsed.filter((t): t is string => typeof t === "string");
        }
      } catch {
        transports = [];
      }
      return {
        id: c.id,
        type: "public-key" as const,
        ...(transports.length > 0 ? { transports } : {}),
      };
    }),
  };
}

export async function verifyAuthAssertion(
  db: DbExecutor,
  householdId: number,
  profile: Profile,
  payload: PasskeyAuthPayload,
  rp: WebAuthnRpConfig
): Promise<void> {
  if (
    !payload?.id ||
    !payload?.response?.clientDataJSON ||
    !payload?.response?.authenticatorData ||
    !payload?.response?.signature
  ) {
    throw new EconomyError("Incomplete passkey authentication response", 400);
  }

  const { challenge, clientDataBuf } = parseClientData(
    payload.response.clientDataJSON,
    "webauthn.get",
    rp.origin
  );
  await consumeChallenge(db, householdId, profile.id, "AUTH", challenge);

  const cred = await db.get<StoredPasskeyRow>(
    `SELECT * FROM passkey_credentials
     WHERE id = ? AND household_id = ? AND profile_id = ?`,
    payload.id,
    householdId,
    profile.id
  );
  if (!cred) {
    throw new EconomyError("Passkey not recognized for this profile", 401);
  }

  const authDataBuf = Buffer.from(
    payload.response.authenticatorData,
    "base64url"
  );
  const { counter: nextCounter } = verifyAuthDataHeader(
    authDataBuf,
    rp.rpID,
    false
  );

  if (cred.counter > 0 && nextCounter > 0 && nextCounter <= cred.counter) {
    throw new EconomyError("Passkey counter check failed (possible replay)", 401);
  }

  const publicKey = crypto.createPublicKey({
    key: Buffer.from(cred.public_key, "base64url"),
    format: "der",
    type: "spki",
  });

  const clientDataHash = crypto.createHash("sha256").update(clientDataBuf).digest();
  const signedData = Buffer.concat([authDataBuf, clientDataHash]);
  const signatureBuf = Buffer.from(payload.response.signature, "base64url");

  const valid = crypto.verify("sha256", signedData, publicKey, signatureBuf);
  if (!valid) {
    throw new EconomyError("Face ID / passkey signature verification failed", 401);
  }

  await db.run(
    `UPDATE passkey_credentials
     SET counter = ?, last_used_at = datetime('now')
     WHERE id = ?`,
    Math.max(cred.counter, nextCounter),
    cred.id
  );
}
