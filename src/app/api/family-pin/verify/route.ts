import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getBoundHouseholdId, verifyPin } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { EconomyError, getHouseholdById } from "@/lib/economy";

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const boundId = await getBoundHouseholdId();
    const household = boundId !== null ? await getHouseholdById(db, boundId) : null;
    if (!household) {
      throw new EconomyError("Household not set up yet", 404);
    }

    const body = await req.json();
    const familyPin = String(body.familyPin || "").trim();

    if (!verifyPin(familyPin, household.parent_pin_hash)) {
      throw new EconomyError("Incorrect Family PIN", 401);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
