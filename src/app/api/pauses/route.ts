import { NextResponse } from "next/server";
import { getDb } from "@/db";
import type { StreakPauseReason } from "@/db/types";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { createStreakPauses, EconomyError } from "@/lib/economy";

export async function POST(req: Request) {
  try {
    const ctx = await requireParent();
    const db = await getDb();
    const body = await req.json();

    const rawTarget = body?.kidId;
    const kidId: number | "ALL" =
      rawTarget === "ALL" ? "ALL" : Number(rawTarget);
    if (kidId !== "ALL" && (!Number.isInteger(kidId) || kidId <= 0)) {
      throw new EconomyError("Please select a kid or all kids", 400);
    }

    const pauses = await createStreakPauses(db, ctx.household, ctx.profile.id, {
      kidId,
      startDayKey: String(body?.startDayKey || ""),
      endDayKey: String(body?.endDayKey || ""),
      reason: String(body?.reason || "SICK").toUpperCase() as StreakPauseReason,
      note: body?.note ? String(body.note) : "",
    });

    return NextResponse.json({ pauses }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
