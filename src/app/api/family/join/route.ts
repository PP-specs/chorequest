import { NextResponse } from "next/server";
import { getDb, normalizeFamilyCode } from "@/db";
import {
  attachHouseholdCookie,
  clearSessionCookie,
  handleApiError,
  sanitizeHousehold,
} from "@/lib/api-helpers";
import {
  EconomyError,
  getHouseholdByCode,
  getProfiles,
  toPublicProfile,
} from "@/lib/economy";

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const body = await req.json();
    const rawCode = String(body.familyCode || "").trim();
    if (!rawCode) {
      throw new EconomyError("Please enter a Family Code", 400);
    }

    const normalized = normalizeFamilyCode(rawCode);
    const household = await getHouseholdByCode(db, normalized);
    if (!household) {
      throw new EconomyError(
        "No family found with that Family Code. Please double-check and try again.",
        404
      );
    }

    const profiles = (await getProfiles(db, household.id)).map(toPublicProfile);
    const res = NextResponse.json({
      household: sanitizeHousehold(household),
      profiles,
    });

    clearSessionCookie(res);
    return attachHouseholdCookie(res, household.id);
  } catch (err) {
    return handleApiError(err);
  }
}
