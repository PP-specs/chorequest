import { getDb, normalizeFamilyCode } from "@/db";
import { EconomyError, getHouseholdByCode } from "@/lib/economy";
import {
  assertOptionalAppKey,
  extError,
  extJson,
  extOptions,
  getExternalFamilyBundle,
  issueAppToken,
  normalizeAppId,
} from "@/lib/family-hub";

export function OPTIONS(req: Request) {
  return extOptions(req);
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const rawCode = String(body.familyCode || "").trim();
    if (!rawCode) {
      throw new EconomyError("Please enter a Family Code", 400);
    }

    const appId = normalizeAppId(body.appId);
    assertOptionalAppKey(req, appId);

    const db = await getDb();
    const normalized = normalizeFamilyCode(rawCode);
    const household = await getHouseholdByCode(db, normalized);
    if (!household) {
      throw new EconomyError(
        "No family found with that Family Code. Please double-check and try again.",
        404
      );
    }

    const deviceLabel = String(body.deviceLabel || "").trim().slice(0, 80);
    const [{ token }, bundle] = await Promise.all([
      issueAppToken(db, household.id, appId, deviceLabel),
      getExternalFamilyBundle(db, household),
    ]);

    return extJson(req, {
      token,
      appId,
      version: bundle.version,
      household: bundle.household,
      profiles: bundle.profiles,
    });
  } catch (err) {
    return extError(req, err);
  }
}
