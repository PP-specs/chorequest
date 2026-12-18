import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError, getProfileById, parseEarlyBirdConfig } from "@/lib/economy";
import type { Quest } from "@/db/types";

export async function POST(req: Request) {
  try {
    const ctx = await requireParent();
    const db = await getDb();
    const body = await req.json();

    const title = String(body.title || "").trim();
    const description = String(body.description || "").trim();
    const icon = String(body.icon || "⭐").trim();
    const category = body.category === "HABIT" ? "HABIT" : "CHORE";
    const creditReward = Number(body.credit_reward);
    const verificationMode =
      body.verification_mode === "AUTO_TRUST" ? "AUTO_TRUST" : "PARENT_APPROVAL";
    const scope =
      body.scope === "HOUSEHOLD_SHARED" ? "HOUSEHOLD_SHARED" : "PERSONAL";
    const cadence =
      body.cadence === "WEEKLY" || body.cadence === "ONE_TIME"
        ? body.cadence
        : "DAILY";
    const maxPerPeriod = Number(body.max_per_period ?? 1);
    const assignedKidId =
      body.assigned_kid_id !== null &&
      body.assigned_kid_id !== undefined &&
      body.assigned_kid_id !== ""
        ? Number(body.assigned_kid_id)
        : null;

    if (!title) throw new EconomyError("Quest title is required", 400);
    if (!Number.isInteger(creditReward) || creditReward <= 0) {
      throw new EconomyError("Credit reward must be a positive integer", 400);
    }
    if (!Number.isInteger(maxPerPeriod) || maxPerPeriod <= 0) {
      throw new EconomyError("Max per period must be a positive integer", 400);
    }
    if (assignedKidId !== null) {
      const kid = await getProfileById(db, ctx.household.id, assignedKidId);
      if (!kid || kid.role !== "KID") {
        throw new EconomyError("Assigned kid not found", 404);
      }
    }

    const earlyBird = parseEarlyBirdConfig(
      body.early_bird_cutoff,
      body.early_bird_bonus
    );

    const res = await db.run(
      `INSERT INTO quests (
        household_id, title, description, icon, category, credit_reward,
        verification_mode, scope, cadence, max_per_period, assigned_kid_id,
        early_bird_cutoff, early_bird_bonus
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ctx.household.id,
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
      earlyBird.early_bird_bonus
    );

    const quest = (await db.get<Quest>(
      "SELECT * FROM quests WHERE id = ?",
      res.lastInsertRowid
    ))!;

    return NextResponse.json({ quest }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
