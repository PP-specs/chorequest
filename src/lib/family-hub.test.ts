import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, normalizeFamilyCode, type DbClient } from "@/db";
import { hashPin } from "@/lib/auth";
import { getHouseholdById, getProfiles } from "@/lib/economy";
import {
  APP_TOKEN_PREFIX,
  assertOptionalAppKey,
  hashAppToken,
  issueAppToken,
  listActiveAppTokens,
  normalizeAppId,
  normalizeDataKey,
  resetPinRateLimitForTests,
  revokeAppToken,
  toExternalFamilyPayload,
  verifyAppToken,
  verifyExternalPinWithRateLimit,
} from "./family-hub";

describe("family-hub", () => {
  let db: DbClient;
  let householdId: number;
  let parentId: number;
  let kidId: number;

  beforeEach(async () => {
    resetPinRateLimitForTests();
    delete process.env.FAMILY_HUB_APP_KEYS;
    db = await createDatabase(":memory:");
    const pinHash = hashPin("2468");
    const hRes = await db.run(
      `INSERT INTO households (name, icon, family_code, currency_code, currency_symbol, rate_credits, rate_money_minor, timezone, parent_pin_hash)
       VALUES ('Test Family', '🏠', 'CQ-7K4M-9P2X', 'INR', '₹', 100, 5000, 'Asia/Kolkata', ?)`,
      pinHash
    );
    householdId = Number(hRes.lastInsertRowid);
    const pRes = await db.run(
      `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme, pin_hash)
       VALUES (?, 'Mom', 'PARENT', '👩', 'indigo', ?)`,
      householdId,
      pinHash
    );
    parentId = Number(pRes.lastInsertRowid);
    const kRes = await db.run(
      `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme)
       VALUES (?, 'Aarav', 'KID', '🚀', 'gold')`,
      householdId
    );
    kidId = Number(kRes.lastInsertRowid);
  });

  afterEach(() => {
    delete process.env.FAMILY_HUB_APP_KEYS;
    db.close();
  });

  it("normalizes CQ-, FAM-, and bare 8-character family codes", () => {
    expect(normalizeFamilyCode("cq-7k4m-9p2x")).toBe("CQ-7K4M-9P2X");
    expect(normalizeFamilyCode("7k4m 9p2x")).toBe("CQ-7K4M-9P2X");
    expect(normalizeFamilyCode("FAM-7K4M-9P2X")).toBe("CQ-7K4M-9P2X");
    expect(normalizeFamilyCode("fam7k4m9p2x")).toBe("CQ-7K4M-9P2X");
  });

  it("validates appId and data keys strictly", () => {
    expect(normalizeAppId("  Find ")).toBe("find");
    expect(normalizeAppId("nudge_v2")).toBe("nudge_v2");
    expect(() => normalizeAppId("a")).toThrow();
    expect(() => normalizeAppId("../evil")).toThrow();
    expect(normalizeDataKey("items.v1:main")).toBe("items.v1:main");
    expect(() => normalizeDataKey("bad key!")).toThrow();
  });

  it("issues opaque tokens storing only SHA-256 hash, verifies Bearer tokens, and revokes cleanly", async () => {
    const { token, tokenId } = await issueAppToken(
      db,
      householdId,
      "find",
      "Find on iPhone"
    );
    expect(token.startsWith(APP_TOKEN_PREFIX)).toBe(true);

    // Raw token must never be stored in DB
    const stored = await db.get<{ token_hash: string }>(
      "SELECT token_hash FROM connected_app_tokens WHERE id = ?",
      tokenId
    );
    expect(stored?.token_hash).toBe(hashAppToken(token));
    expect(stored?.token_hash).not.toBe(token);

    const req = new Request("https://chorequest.test/api/ext/v1/family", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const ctx = await verifyAppToken(db, req);
    expect(ctx.appId).toBe("find");
    expect(ctx.household.id).toBe(householdId);

    const active = await listActiveAppTokens(db, householdId);
    expect(active).toHaveLength(1);
    expect(active[0].label).toBe("Find on iPhone");

    // Revoke and ensure immediate rejection
    const revoked = await revokeAppToken(db, tokenId, householdId);
    expect(revoked).toBe(true);
    await expect(verifyAppToken(db, req)).rejects.toThrow(/revoked/i);
    expect(await listActiveAppTokens(db, householdId)).toHaveLength(0);
  });

  it("sanitizes external family payload with zero secrets or ChoreQuest economy fields", async () => {
    const household = (await getHouseholdById(db, householdId))!;
    const profiles = await getProfiles(db, householdId);
    const payload = toExternalFamilyPayload(household, profiles);

    expect(payload.version).toHaveLength(16);
    expect(Object.keys(payload.household).sort()).toEqual([
      "family_code",
      "icon",
      "id",
      "name",
      "timezone",
    ]);
    expect(payload.profiles).toHaveLength(2);
    for (const p of payload.profiles) {
      expect(Object.keys(p).sort()).toEqual([
        "avatar_emoji",
        "color_theme",
        "id",
        "name",
        "particle_theme",
        "role",
      ]);
      expect("pin_hash" in p).toBe(false);
    }
    expect(payload.profiles.find((p) => p.id === parentId)?.role).toBe("PARENT");
    expect(payload.profiles.find((p) => p.id === kidId)?.color_theme).toBe("gold");
  });

  it("verifies 4-digit PIN and rate-limits after 5 consecutive failures", async () => {
    const household = (await getHouseholdById(db, householdId))!;
    const rateKey = `${householdId}:tok1`;

    for (let i = 0; i < 5; i++) {
      expect(() =>
        verifyExternalPinWithRateLimit(household, null, "0000", rateKey)
      ).toThrow(/incorrect pin/i);
    }
    // 6th attempt is blocked with 429 even if PIN is right
    expect(() =>
      verifyExternalPinWithRateLimit(household, null, "2468", rateKey)
    ).toThrow(/too many/i);

    // Fresh key succeeds with right PIN
    const ok = verifyExternalPinWithRateLimit(household, null, "2468", "fresh");
    expect(ok).toEqual({ ok: true, role: "PARENT" });
  });

  it("enforces optional FAMILY_HUB_APP_KEYS only when configured", () => {
    const plainReq = new Request("https://chorequest.test/api/ext/v1/family");
    expect(() => assertOptionalAppKey(plainReq, "find")).not.toThrow();

    process.env.FAMILY_HUB_APP_KEYS = "find:secret-123,nudge:secret-456";
    expect(() => assertOptionalAppKey(plainReq, "find")).toThrow(/missing/i);

    const badReq = new Request("https://chorequest.test/api/ext/v1/family", {
      headers: { "X-Family-App-Key": "secret-456" },
    });
    expect(() => assertOptionalAppKey(badReq, "find")).toThrow(/invalid/i);

    const goodReq = new Request("https://chorequest.test/api/ext/v1/family", {
      headers: { "X-Family-App-Key": "secret-123" },
    });
    expect(() => assertOptionalAppKey(goodReq, "find")).not.toThrow();
  });
});
