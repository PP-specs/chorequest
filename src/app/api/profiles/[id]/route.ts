import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import {
  EconomyError,
  getProfileById,
  getProfiles,
  toPublicProfile,
} from "@/lib/economy";
import { resolveParticleChoice, resolveThemeId } from "@/lib/themes";
import type { Profile } from "@/db/types";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const profileId = Number(id);
    const db = await getDb();

    const target = await getProfileById(db, ctx.household.id, profileId);
    if (!target) {
      throw new EconomyError("Profile not found", 404);
    }

    const body = await req.json();
    const name =
      body.name !== undefined ? String(body.name).trim() : target.name;
    const avatarEmoji =
      body.avatar_emoji !== undefined
        ? String(body.avatar_emoji).trim()
        : target.avatar_emoji;
    const colorTheme =
      body.color_theme !== undefined
        ? resolveThemeId(String(body.color_theme))
        : resolveThemeId(target.color_theme);
    let particleTheme: string | null = target.particle_theme ?? null;
    if (body.particle_theme !== undefined) {
      const choice = resolveParticleChoice(
        body.particle_theme === null ? null : String(body.particle_theme)
      );
      particleTheme = choice === "sync" ? null : choice;
    }

    if (!name) throw new EconomyError("Name is required", 400);

    await db.run(
      `UPDATE profiles
       SET name = ?, avatar_emoji = ?, color_theme = ?, particle_theme = ?, pin_hash = NULL
       WHERE id = ? AND household_id = ?`,
      name,
      avatarEmoji,
      colorTheme,
      particleTheme,
      profileId,
      ctx.household.id
    );

    const updated = (await db.get<Profile>(
      "SELECT * FROM profiles WHERE id = ?",
      profileId
    ))!;

    return NextResponse.json({ profile: toPublicProfile(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const profileId = Number(id);
    const db = await getDb();

    const target = await getProfileById(db, ctx.household.id, profileId);
    if (!target) {
      throw new EconomyError("Profile not found", 404);
    }

    if (target.role === "PARENT") {
      if (target.id === ctx.profile.id) {
        throw new EconomyError(
          "You cannot delete the parent profile you are currently signed into",
          409
        );
      }
      const parentCount = (await getProfiles(db, ctx.household.id)).filter(
        (p) => p.role === "PARENT"
      ).length;
      if (parentCount <= 1) {
        throw new EconomyError("Cannot remove the last parent profile", 409);
      }
    }

    await db.run(
      "DELETE FROM profiles WHERE id = ? AND household_id = ?",
      profileId,
      ctx.household.id
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
