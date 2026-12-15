import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getBoundHouseholdId } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { EconomyError, getHouseholdById, getProfileById } from "@/lib/economy";
import { createAuthOptions, resolveWebAuthnRp } from "@/lib/webauthn";

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const boundId = await getBoundHouseholdId();
    const household = boundId !== null ? await getHouseholdById(db, boundId) : null;
    if (!household) {
      throw new EconomyError("No family linked to this device yet", 404);
    }

    const body = await req.json();
    const profileId = Number(body?.profileId);
    const profile = await getProfileById(db, household.id, profileId);
    if (!profile || profile.role !== "PARENT") {
      throw new EconomyError("Parent profile not found", 404);
    }

    const rp = resolveWebAuthnRp(req);
    const options = await createAuthOptions(db, household.id, profile, rp);
    return NextResponse.json({ options });
  } catch (err) {
    return handleApiError(err);
  }
}
