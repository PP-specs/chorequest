import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDatabase, generateFamilyCode, type DbClient } from "@/db";
import { hashPin } from "@/lib/auth";
import { getHousehold, getProfileById } from "@/lib/economy";
import {
  createAuthOptions,
  createRegistrationOptions,
  getProfileIdsWithPasskeys,
  removePasskeyCredential,
  verifyAuthAssertion,
  verifyRegistrationAndSave,
} from "@/lib/webauthn";

const RP = {
  rpID: "chorequest-olive.vercel.app",
  rpName: "ChoreQuest",
  origin: "https://chorequest-olive.vercel.app",
};

function makeAuthData(rpId: string, flags: number, counter: number): Buffer {
  const rpHash = crypto.createHash("sha256").update(rpId).digest();
  const flagsBuf = Buffer.from([flags]);
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(counter, 0);
  return Buffer.concat([rpHash, flagsBuf, counterBuf]);
}

describe("WebAuthn Passkey Verification", () => {
  const tempDirs: string[] = [];
  let db: DbClient | null = null;

  afterEach(async () => {
    await db?.close();
    db = null;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function setupDbAndParent() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cq-webauthn-"));
    tempDirs.push(dir);
    db = await createDatabase(path.join(dir, "test.db"));
    await db.run(
      `INSERT INTO households (
        name, family_code, currency_code, currency_symbol, rate_credits, rate_money_minor, timezone, parent_pin_hash
      ) VALUES ('Passkey Family', ?, 'INR', '₹', 100, 5000, 'Asia/Kolkata', ?)`,
      generateFamilyCode(),
      hashPin("1234")
    );
    const household = (await getHousehold(db))!;
    const pRes = await db.run(
      `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme, pin_hash)
       VALUES (?, 'Mom', 'PARENT', '👩', 'slate', ?)`,
      household.id,
      hashPin("1234")
    );
    const mom = (await getProfileById(db, pRes.lastInsertRowid, household.id))!;
    return { db, household, mom };
  }

  it("registers an ES256 passkey, verifies cryptographic assertions, and blocks challenge replay", async () => {
    const { db, household, mom } = await setupDbAndParent();
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    const spkiB64 = (
      publicKey.export({ format: "der", type: "spki" }) as Buffer
    ).toString("base64url");

    const regOpts = await createRegistrationOptions(db, household.id, mom, RP);
    const credId = crypto.randomBytes(16).toString("base64url");
    const regClientData = Buffer.from(
      JSON.stringify({
        type: "webauthn.create",
        challenge: regOpts.challenge,
        origin: RP.origin,
      })
    ).toString("base64url");
    const regAuthData = makeAuthData(RP.rpID, 0x05, 0).toString("base64url");

    const saved = await verifyRegistrationAndSave(
      db,
      household.id,
      mom,
      {
        id: credId,
        publicKey: spkiB64,
        publicKeyAlgorithm: -7,
        transports: ["internal"],
        deviceLabel: "iPhone Face ID",
        response: {
          clientDataJSON: regClientData,
          authenticatorData: regAuthData,
        },
      },
      RP
    );
    expect(saved.id).toBe(credId);
    expect((await getProfileIdsWithPasskeys(db, household.id)).has(mom.id)).toBe(
      true
    );

    // Sign an assertion using privateKey
    const authOpts = await createAuthOptions(db, household.id, mom, RP);
    const authClientDataBuf = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: authOpts.challenge,
        origin: RP.origin,
      })
    );
    const authDataBuf = makeAuthData(RP.rpID, 0x05, 1);
    const signedData = Buffer.concat([
      authDataBuf,
      crypto.createHash("sha256").update(authClientDataBuf).digest(),
    ]);
    const signature = crypto
      .sign("sha256", signedData, privateKey)
      .toString("base64url");

    await expect(
      verifyAuthAssertion(
        db,
        household.id,
        mom,
        {
          id: credId,
          response: {
            clientDataJSON: authClientDataBuf.toString("base64url"),
            authenticatorData: authDataBuf.toString("base64url"),
            signature,
          },
        },
        RP
      )
    ).resolves.toBeUndefined();

    // Replaying the exact same challenge must fail
    await expect(
      verifyAuthAssertion(
        db,
        household.id,
        mom,
        {
          id: credId,
          response: {
            clientDataJSON: authClientDataBuf.toString("base64url"),
            authenticatorData: authDataBuf.toString("base64url"),
            signature,
          },
        },
        RP
      )
    ).rejects.toThrow(/expired|already used/i);

    await removePasskeyCredential(db, household.id, mom.id, credId);
    expect((await getProfileIdsWithPasskeys(db, household.id)).has(mom.id)).toBe(
      false
    );
  });

  it("rejects mismatched origin on passkey authentication", async () => {
    const { db, household, mom } = await setupDbAndParent();
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    const spkiB64 = (
      publicKey.export({ format: "der", type: "spki" }) as Buffer
    ).toString("base64url");
    const regOpts = await createRegistrationOptions(db, household.id, mom, RP);
    const credId = crypto.randomBytes(16).toString("base64url");

    await verifyRegistrationAndSave(
      db,
      household.id,
      mom,
      {
        id: credId,
        publicKey: spkiB64,
        response: {
          clientDataJSON: Buffer.from(
            JSON.stringify({
              type: "webauthn.create",
              challenge: regOpts.challenge,
              origin: RP.origin,
            })
          ).toString("base64url"),
          authenticatorData: makeAuthData(RP.rpID, 0x05, 0).toString(
            "base64url"
          ),
        },
      },
      RP
    );

    const authOpts = await createAuthOptions(db, household.id, mom, RP);
    const badClientData = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: authOpts.challenge,
        origin: "https://evil.example.com",
      })
    );
    const authDataBuf = makeAuthData(RP.rpID, 0x05, 1);
    const sig = crypto
      .sign(
        "sha256",
        Buffer.concat([
          authDataBuf,
          crypto.createHash("sha256").update(badClientData).digest(),
        ]),
        privateKey
      )
      .toString("base64url");

    await expect(
      verifyAuthAssertion(
        db,
        household.id,
        mom,
        {
          id: credId,
          response: {
            clientDataJSON: badClientData.toString("base64url"),
            authenticatorData: authDataBuf.toString("base64url"),
            signature: sig,
          },
        },
        RP
      )
    ).rejects.toThrow(/Origin mismatch/i);
  });

  it("supports Touch ID / fallback mode passkey registration and unlock", async () => {
    const { db, household, mom } = await setupDbAndParent();
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
    });
    const spkiB64 = (
      publicKey.export({ format: "der", type: "spki" }) as Buffer
    ).toString("base64url");

    const touchOpts = await createRegistrationOptions(
      db,
      household.id,
      mom,
      RP,
      "touch"
    );
    expect(touchOpts.authenticatorSelection.userVerification).toBe("preferred");
    expect(touchOpts.authenticatorSelection).not.toHaveProperty(
      "authenticatorAttachment"
    );

    const touchCredId = crypto.randomBytes(16).toString("base64url");
    const saved = await verifyRegistrationAndSave(
      db,
      household.id,
      mom,
      {
        id: touchCredId,
        publicKey: spkiB64,
        deviceLabel: "Touch ID / Fallback",
        response: {
          clientDataJSON: Buffer.from(
            JSON.stringify({
              type: "webauthn.create",
              challenge: touchOpts.challenge,
              origin: RP.origin,
            })
          ).toString("base64url"),
          authenticatorData: makeAuthData(RP.rpID, 0x05, 0).toString(
            "base64url"
          ),
        },
      },
      RP
    );
    expect(saved.device_label).toBe("Touch ID / Fallback");

    const authOpts = await createAuthOptions(db, household.id, mom, RP);
    expect(authOpts.userVerification).toBe("preferred");
    const authClientBuf = Buffer.from(
      JSON.stringify({
        type: "webauthn.get",
        challenge: authOpts.challenge,
        origin: RP.origin,
      })
    );
    // Test userPresent=true (0x01) even if biometric UV fallback bit is cleared
    const authDataBuf = makeAuthData(RP.rpID, 0x01, 2);
    const sig = crypto
      .sign(
        "sha256",
        Buffer.concat([
          authDataBuf,
          crypto.createHash("sha256").update(authClientBuf).digest(),
        ]),
        privateKey
      )
      .toString("base64url");

    await expect(
      verifyAuthAssertion(
        db,
        household.id,
        mom,
        {
          id: touchCredId,
          response: {
            clientDataJSON: authClientBuf.toString("base64url"),
            authenticatorData: authDataBuf.toString("base64url"),
            signature: sig,
          },
        },
        RP
      )
    ).resolves.toBeUndefined();
  });
});
