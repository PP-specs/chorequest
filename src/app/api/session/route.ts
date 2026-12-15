import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  getBoundHouseholdId,
  getPrimaryDeviceProfileId,
  verifyPin,
} from "@/lib/auth";
import {
  attachHouseholdCookie,
  attachPrimaryProfileCookie,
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
  getSessionVersionStamp,
  toPublicProfile,
} from "@/lib/economy";
import { getProfileIdsWithPasskeys } from "@/lib/webauthn";

export async function GET(req: Request) {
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
        primaryProfile: null,
      });
    }

    const reqVersion = new URL(req.url).searchParams.get("v");
    const [ctx, primaryId] = await Promise.all([
      getAuthContext(),
      getPrimaryDeviceProfileId(household.id),
    ]);
    const currentId =
      ctx && ctx.household.id === household.id ? ctx.profile.id : null;
    const version = await getSessionVersionStamp(
      db,
      household,
      currentId,
      primaryId
    );
    if (reqVersion && reqVersion === version) {
      return new NextResponse(null, { status: 204 });
    }

    const passkeySet = await getProfileIdsWithPasskeys(db, household.id);
    const profiles = (await getProfiles(db, household.id)).map((p) => ({
      ...toPublicProfile(p),
      has_passkey: passkeySet.has(p.id),
    }));
    const currentProfile =
      ctx && ctx.household.id === household.id
        ? {
            ...toPublicProfile(ctx.profile),
            has_passkey: passkeySet.has(ctx.profile.id),
          }
        : null;
    const primaryProfile =
      primaryId !== null
        ? profiles.find((p) => p.id === primaryId) ?? null
        : null;

    return NextResponse.json({
      initialized: true,
      version,
      household: sanitizeHousehold(household),
      profiles,
      currentProfile,
      primaryProfile,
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
    const makePrimary = body.makePrimary === true;

    const profile = await getProfileById(db, household.id, profileId);
    if (!profile) {
      throw new EconomyError("Profile not found", 404);
    }

    if (profile.role === "PARENT") {
      if (!verifyPin(pin, household.parent_pin_hash)) {
        throw new EconomyError("Incorrect Family PIN", 401);
      }
    }

    const existingPrimaryId = await getPrimaryDeviceProfileId(household.id);
    const existingPrimary =
      existingPrimaryId !== null
        ? await getProfileById(db, household.id, existingPrimaryId)
        : null;
    if (
      makePrimary &&
      existingPrimary?.role === "PARENT" &&
      profile.role !== "PARENT" &&
      !verifyPin(pin, household.parent_pin_hash)
    ) {
      throw new EconomyError(
        "Enter the 4-digit Family PIN to replace a Parent main account on this device.",
        401
      );
    }

    let primaryProfile = existingPrimary ? toPublicProfile(existingPrimary) : null;
    const resPayload = {
      profile: toPublicProfile(profile),
      household: sanitizeHousehold(household),
      primaryProfile,
    };

    if (makePrimary) {
      primaryProfile = toPublicProfile(profile);
      resPayload.primaryProfile = primaryProfile;
    }

    const res = NextResponse.json(resPayload);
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

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  return clearSessionCookie(res);
}
