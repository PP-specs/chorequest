import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  getBoundHouseholdId,
  getPrimaryDeviceProfileId,
  verifyPin,
} from "@/lib/auth";
import {
  attachPrimaryProfileCookie,
  clearPrimaryProfileCookie,
  getAuthContext,
  handleApiError,
} from "@/lib/api-helpers";
import {
  EconomyError,
  getHouseholdById,
  getProfileById,
  toPublicProfile,
} from "@/lib/economy";

async function authorizePrimaryChange(options: {
  householdPinHash: string;
  existingPrimaryRole: "PARENT" | "KID" | null;
  targetRole: "PARENT" | "KID" | null;
  pin: string;
  activeSessionRole: "PARENT" | "KID" | null;
}): Promise<void> {
  const needsPin =
    options.targetRole === "PARENT" || options.existingPrimaryRole === "PARENT";
  if (!needsPin) return;

  if (options.activeSessionRole === "PARENT") {
    return;
  }
  if (!verifyPin(options.pin, options.householdPinHash)) {
    throw new EconomyError(
      "Enter the 4-digit Family PIN to set or change a Parent device account.",
      401
    );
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
    const rawProfileId = body?.profileId;
    const pin = body?.pin !== undefined ? String(body.pin).trim() : "";

    const ctx = await getAuthContext();
    const activeSessionRole =
      ctx && ctx.household.id === household.id ? ctx.profile.role : null;

    const existingPrimaryId = await getPrimaryDeviceProfileId(household.id);
    const existingPrimary =
      existingPrimaryId !== null
        ? await getProfileById(db, household.id, existingPrimaryId)
        : null;

    if (rawProfileId === null || rawProfileId === undefined) {
      await authorizePrimaryChange({
        householdPinHash: household.parent_pin_hash,
        existingPrimaryRole: existingPrimary?.role ?? null,
        targetRole: null,
        pin,
        activeSessionRole,
      });
      const res = NextResponse.json({ primaryProfile: null });
      return clearPrimaryProfileCookie(res);
    }

    const profileId = Number(rawProfileId);
    const target = await getProfileById(db, household.id, profileId);
    if (!target) {
      throw new EconomyError("Profile not found", 404);
    }

    await authorizePrimaryChange({
      householdPinHash: household.parent_pin_hash,
      existingPrimaryRole: existingPrimary?.role ?? null,
      targetRole: target.role,
      pin,
      activeSessionRole,
    });

    const res = NextResponse.json({
      primaryProfile: toPublicProfile(target),
    });
    return attachPrimaryProfileCookie(res, household.id, target.id);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  const body = await req.json().catch(() => ({}));
  return POST(
    new Request(req.url, {
      method: "POST",
      headers: req.headers,
      body: JSON.stringify({ profileId: null, pin: body?.pin }),
    })
  );
}
