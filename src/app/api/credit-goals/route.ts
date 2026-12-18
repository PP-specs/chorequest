import { NextResponse } from "next/server";
import { getDb } from "@/db";
import type { CreditGoalPeriod } from "@/db/types";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { createKidCreditGoal, EconomyError } from "@/lib/economy";

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    const body = await req.json().catch(() => ({}));

    const title = typeof body?.title === "string" ? body.title : undefined;
    const periodType =
      typeof body?.periodType === "string"
        ? (body.periodType as CreditGoalPeriod)
        : null;
    if (!periodType) {
      throw new EconomyError("Goal time period is required", 400);
    }

    const targetCredits = Number(body?.targetCredits);
    const startDayKey =
      typeof body?.startDayKey === "string" ? body.startDayKey : null;
    const endDayKey =
      typeof body?.endDayKey === "string" ? body.endDayKey : null;

    const db = await getDb();
    const goal = await createKidCreditGoal(db, ctx.household, ctx.profile, {
      title,
      periodType,
      targetCredits,
      startDayKey,
      endDayKey,
    });

    return NextResponse.json({ goal }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
