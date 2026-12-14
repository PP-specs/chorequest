import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, toPublicProfile } from "@/lib/economy";
import type { Profile } from "@/db/types";

export async function PATCH(req: Request) {
  try {
    const ctx = await requireAuth();
    const db = await getDb();
    const body = await req.json();

    const avatarEmoji = String(body.avatar_emoji || "").trim();
    if (!avatarEmoji) {
      throw new EconomyError("Please enter or choose a custom icon", 400);
    }
    if (avatarEmoji.length > 16) {
      throw new EconomyError("Custom icon is too long", 400);
    }

    await db.run(
      "UPDATE profiles SET avatar_emoji = ? WHERE id = ? AND household_id = ?",
      avatarEmoji,
      ctx.profile.id,
      ctx.household.id
    );

    const updated = (await db.get<Profile>(
      "SELECT * FROM profiles WHERE id = ?",
      ctx.profile.id
    ))!;

    return NextResponse.json({ profile: toPublicProfile(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}
