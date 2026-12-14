import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getBoundHouseholdId, verifyPin } from "@/lib/auth";
import {
  attachHouseholdCookie,
  attachSessionCookie,
  clearSessionCookie,
  getAuthContext,
  handleApiError,
  sanitizeHousehold,
} from "@/lib/api-helpers";
import {
  EconomyError,
  getHouseholdById,
  getProfileById,
  getProfiles,
  toPublicProfile,
} from "@/lib/economy";

export async function GET() {
  try {
    const db = await getDb();
    const boundId = await getBoundHouseholdId();
    const household = boundId !== null ? await getHouseholdById(db, boundId) : null;

    if (!household) {
      return NextResponse.json({
        initialized: false,
        household: null,
        profiles: [],
        currentProfile: null,
      });
    }

    const profiles = (await getProfiles(db, household.id)).map(toPublicProfile);
    const ctx = await getAuthContext();
    const currentProfile =
      ctx && ctx.household.id === household.id
        ? toPublicProfile(ctx.profile)
        : null;

    return NextResponse.json({
      initialized: true,
      household: sanitizeHousehold(household),
      profiles,
      currentProfile,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const boundId = await getBoundHouseholdId();
    const household = boundId !== null ? await getHouseholdById(db, boundId) : null;
    if (!household) {
      throw new EconomyError("No family linked to this device yet", 404);
    }

    const body = await req.json();
    const profileId = Number(body.profileId);
    const pin = body.pin !== undefined ? String(body.pin).trim() : "";

    const profile = await getProfileById(db, household.id, profileId);
    if (!profile) {
      throw new EconomyError("Profile not found", 404);
    }

    if (profile.role === "PARENT") {
      if (!verifyPin(pin, household.parent_pin_hash)) {
        throw new EconomyError("Incorrect Family PIN", 401);
      }
    }

    const res = NextResponse.json({
      profile: toPublicProfile(profile),
      household: sanitizeHousehold(household),
    });

    attachHouseholdCookie(res, household.id);
    return attachSessionCookie(res, {
      householdId: household.id,
      profileId: profile.id,
      role: profile.role,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  return clearSessionCookie(res);
}
