import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getBoundHouseholdId, verifyPin } from "@/lib/auth";
import { getAuthContext, handleApiError } from "@/lib/api-helpers";
import { EconomyError, getHouseholdById, toPublicProfile } from "@/lib/economy";
import type { Profile, Role } from "@/db/types";

export async function POST(req: Request) {
  try {
    const db = await getDb();
    const boundId = await getBoundHouseholdId();
    const household = boundId !== null ? await getHouseholdById(db, boundId) : null;
    if (!household) {
      throw new EconomyError("Household not initialized", 404);
    }

    const body = await req.json();
    const familyPin = body.familyPin !== undefined ? String(body.familyPin).trim() : "";

    const ctx = await getAuthContext();
    const authorizedBySession =
      ctx?.profile.role === "PARENT" && ctx.household.id === household.id;
    const authorizedByPin =
      familyPin !== "" && verifyPin(familyPin, household.parent_pin_hash);

    if (!authorizedBySession && !authorizedByPin) {
      throw new EconomyError("Valid Family PIN required to add a profile", 403);
    }

    const role: Role = body.role === "PARENT" ? "PARENT" : "KID";
    const name = String(body.name || "").trim();
    const avatarEmoji = String(
      body.avatar_emoji || (role === "PARENT" ? "👑" : "🦊")
    ).trim();
    const colorTheme = String(
      body.color_theme || (role === "PARENT" ? "slate" : "indigo")
    ).trim();

    if (!name) throw new EconomyError("Profile name is required", 400);

    const res = await db.run(
      `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme, pin_hash)
       VALUES (?, ?, ?, ?, ?, NULL)`,
      household.id,
      name,
      role,
      avatarEmoji,
      colorTheme
    );

    const created = (await db.get<Profile>(
      "SELECT * FROM profiles WHERE id = ?",
      res.lastInsertRowid
    ))!;

    return NextResponse.json(
      { profile: toPublicProfile(created) },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
