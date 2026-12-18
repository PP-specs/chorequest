import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError, getProfileById, parseEarlyBirdConfig } from "@/lib/economy";
import type { Quest } from "@/db/types";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const questId = Number(id);
    const db = await getDb();

    const existing = await db.get<Quest>(
      "SELECT * FROM quests WHERE id = ? AND household_id = ?",
      questId,
      ctx.household.id
    );

    if (!existing) throw new EconomyError("Quest not found", 404);

    const body = await req.json();
    const title =
      body.title !== undefined ? String(body.title).trim() : existing.title;
    const description =
      body.description !== undefined
        ? String(body.description).trim()
        : existing.description;
    const icon =
      body.icon !== undefined ? String(body.icon).trim() : existing.icon;
    const category =
      body.category === "HABIT" || body.category === "CHORE"
        ? body.category
        : existing.category;
    const creditReward =
      body.credit_reward !== undefined
        ? Number(body.credit_reward)
        : existing.credit_reward;
    const verificationMode =
      body.verification_mode === "AUTO_TRUST" ||
      body.verification_mode === "PARENT_APPROVAL"
        ? body.verification_mode
        : existing.verification_mode;
    const scope =
      body.scope === "PERSONAL" || body.scope === "HOUSEHOLD_SHARED"
        ? body.scope
        : existing.scope;
    const cadence =
      body.cadence === "DAILY" ||
      body.cadence === "WEEKLY" ||
      body.cadence === "ONE_TIME"
        ? body.cadence
        : existing.cadence;
    const maxPerPeriod =
      body.max_per_period !== undefined
        ? Number(body.max_per_period)
        : existing.max_per_period;
    const assignedKidId =
      body.assigned_kid_id === undefined
        ? existing.assigned_kid_id
        : body.assigned_kid_id === null || body.assigned_kid_id === ""
          ? null
          : Number(body.assigned_kid_id);

    if (!title) throw new EconomyError("Title is required", 400);
    if (!Number.isInteger(creditReward) || creditReward <= 0) {
      throw new EconomyError("Credit reward must be positive", 400);
    }
    if (!Number.isInteger(maxPerPeriod) || maxPerPeriod <= 0) {
      throw new EconomyError("Max per period must be positive", 400);
    }
    if (assignedKidId !== null) {
      const kid = await getProfileById(db, ctx.household.id, assignedKidId);
      if (!kid || kid.role !== "KID") {
        throw new EconomyError("Assigned kid not found", 404);
      }
    }

    const earlyBird =
      body.early_bird_cutoff !== undefined || body.early_bird_bonus !== undefined
        ? parseEarlyBirdConfig(
            body.early_bird_cutoff !== undefined
              ? body.early_bird_cutoff
              : existing.early_bird_cutoff,
            body.early_bird_bonus !== undefined
              ? body.early_bird_bonus
              : existing.early_bird_bonus
          )
        : {
            early_bird_cutoff: existing.early_bird_cutoff ?? null,
            early_bird_bonus: existing.early_bird_bonus ?? 0,
          };

    await db.run(
      `UPDATE quests
       SET title = ?, description = ?, icon = ?, category = ?, credit_reward = ?,
           verification_mode = ?, scope = ?, cadence = ?, max_per_period = ?, assigned_kid_id = ?,
           early_bird_cutoff = ?, early_bird_bonus = ?
       WHERE id = ? AND household_id = ?`,
      title,
      description,
      icon,
      category,
      creditReward,
      verificationMode,
      scope,
      cadence,
      maxPerPeriod,
      assignedKidId,
      earlyBird.early_bird_cutoff,
      earlyBird.early_bird_bonus,
      questId,
      ctx.household.id
    );

    const quest = (await db.get<Quest>(
      "SELECT * FROM quests WHERE id = ?",
      questId
    ))!;

    return NextResponse.json({ quest });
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
    const questId = Number(id);
    const db = await getDb();

    const res = await db.run(
      "UPDATE quests SET is_active = 0 WHERE id = ? AND household_id = ?",
      questId,
      ctx.household.id
    );

    if (res.rowsAffected === 0) {
      throw new EconomyError("Quest not found", 404);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
