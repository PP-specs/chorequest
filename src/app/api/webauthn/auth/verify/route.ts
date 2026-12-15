import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getBoundHouseholdId } from "@/lib/auth";
import {
  attachHouseholdCookie,
  attachPrimaryProfileCookie,
  attachSessionCookie,
  handleApiError,
  sanitizeHousehold,
} from "@/lib/api-helpers";
import {
  EconomyError,
  getHouseholdById,
  getProfileById,
  toPublicProfile,
} from "@/lib/economy";
import {
  resolveWebAuthnRp,
  verifyAuthAssertion,
  type PasskeyAuthPayload,
} from "@/lib/webauthn";

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const boundId = await getBoundHouseholdId();
    const household = boundId !== null ? await getHouseholdById(db, boundId) : null;
    if (!household) {
      throw new EconomyError("No family linked to this device yet", 404);
    }

    const body = (await req.json()) as {
      profileId?: number;
      makePrimary?: boolean;
      assertion?: PasskeyAuthPayload;
    };
    const profileId = Number(body?.profileId);
    const makePrimary = body?.makePrimary === true;

    const profile = await getProfileById(db, household.id, profileId);
    if (!profile || profile.role !== "PARENT") {
      throw new EconomyError("Parent profile not found", 404);
    }

    const rp = resolveWebAuthnRp(req);
    await verifyAuthAssertion(
      db,
      household.id,
      profile,
      body.assertion as PasskeyAuthPayload,
      rp
    );

    const res = NextResponse.json({
      profile: toPublicProfile(profile),
      household: sanitizeHousehold(household),
    });
    attachHouseholdCookie(res, household.id);
    if (makePrimary) {
      attachPrimaryProfileCookie(res, household.id, profile.id);
    }
    return attachSessionCookie(res, {
      householdId: household.id,
      profileId: profile.id,
      role: profile.role,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
