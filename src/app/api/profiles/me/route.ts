import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, toPublicProfile } from "@/lib/economy";
import { resolveParticleChoice, resolveThemeId } from "@/lib/themes";
import type { Profile } from "@/db/types";

export async function PATCH(req: Request) {
  try {
    const ctx = await requireAuth();
    const db = await getDb();
    const body = await req.json();

    const avatarEmoji =
      body.avatar_emoji !== undefined
        ? String(body.avatar_emoji || "").trim()
        : ctx.profile.avatar_emoji;
    if (!avatarEmoji) {
      throw new EconomyError("Please enter or choose a custom icon", 400);
    }
    if (avatarEmoji.length > 16) {
      throw new EconomyError("Custom icon is too long", 400);
    }

    const colorTheme =
      body.color_theme !== undefined
        ? resolveThemeId(String(body.color_theme))
        : resolveThemeId(ctx.profile.color_theme);

    let particleTheme: string | null = ctx.profile.particle_theme ?? null;
    if (body.particle_theme !== undefined) {
      const choice = resolveParticleChoice(
        body.particle_theme === null ? null : String(body.particle_theme)
      );
      particleTheme = choice === "sync" ? null : choice;
    }

    await db.run(
      "UPDATE profiles SET avatar_emoji = ?, color_theme = ?, particle_theme = ? WHERE id = ? AND household_id = ?",
      avatarEmoji,
      colorTheme,
      particleTheme,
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
