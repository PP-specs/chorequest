import { getDb } from "@/db";
import { EconomyError, getProfileById } from "@/lib/economy";
import {
  extError,
  extJson,
  extOptions,
  verifyAppToken,
  verifyExternalPinWithRateLimit,
} from "@/lib/family-hub";

export function OPTIONS(req: Request) {
  return extOptions(req);
}

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const ctx = await verifyAppToken(db, req);
    const body = await req.json();

    const pin = String(body.pin ?? body.familyPin ?? "").trim();
    if (!/^\d{4}$/.test(pin)) {
      throw new EconomyError("PIN must be exactly 4 digits", 400);
    }

    let profile = null;
    if (body.profileId !== undefined && body.profileId !== null && body.profileId !== "") {
      const parsedId = Number(body.profileId);
      if (!Number.isInteger(parsedId) || parsedId <= 0) {
        throw new EconomyError("Invalid profileId", 400);
      }
      profile = await getProfileById(db, ctx.household.id, parsedId);
      if (!profile) {
        throw new EconomyError("Profile not found in this family", 404);
      }
    }

    const rateKey = `${ctx.household.id}:${ctx.tokenId}`;
    const result = verifyExternalPinWithRateLimit(
      ctx.household,
      profile,
      pin,
      rateKey
    );

    return extJson(req, {
      ok: result.ok,
      role: result.role,
      profileId: profile?.id ?? null,
    });
  } catch (err) {
    return extError(req, err);
  }
}
