import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, toPublicProfile } from "@/lib/economy";
import {
  resolveBankGlowId,
  resolveBankMotionId,
  resolveBankSkinId,
} from "@/lib/bank-skins";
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

    const bankSkin =
      body.bank_skin !== undefined
        ? resolveBankSkinId(String(body.bank_skin))
        : resolveBankSkinId(ctx.profile.bank_skin);

    const bankMotion =
      body.bank_motion !== undefined
        ? resolveBankMotionId(String(body.bank_motion))
        : resolveBankMotionId(ctx.profile.bank_motion);

    const bankGlow =
      body.bank_glow !== undefined
        ? resolveBankGlowId(String(body.bank_glow))
        : resolveBankGlowId(ctx.profile.bank_glow);

    let pinnedRewardId: number | null = ctx.profile.pinned_reward_id ?? null;
    if (body.pinned_reward_id !== undefined) {
      if (body.pinned_reward_id === null || body.pinned_reward_id === "") {
        pinnedRewardId = null;
      } else {
        const parsed = Number(body.pinned_reward_id);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          throw new EconomyError("Invalid reward ID", 400);
        }
        const exists = await db.get<{ id: number }>(
          "SELECT id FROM rewards WHERE id = ? AND household_id = ? AND is_active = 1",
          parsed,
          ctx.household.id
        );
        if (!exists) {
          throw new EconomyError("Reward not found", 404);
        }
        pinnedRewardId = parsed;
      }
    }

    await db.run(
      `UPDATE profiles
       SET avatar_emoji = ?, color_theme = ?, particle_theme = ?, bank_skin = ?, bank_motion = ?, bank_glow = ?, pinned_reward_id = ?
       WHERE id = ? AND household_id = ?`,
      avatarEmoji,
      colorTheme,
      particleTheme,
      bankSkin,
      bankMotion,
      bankGlow,
      pinnedRewardId,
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
