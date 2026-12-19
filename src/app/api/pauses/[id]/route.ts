import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { deleteStreakPause, EconomyError } from "@/lib/economy";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const pauseId = Number(id);
    if (!Number.isInteger(pauseId) || pauseId <= 0) {
      throw new EconomyError("Invalid pause id", 400);
    }
    const db = await getDb();
    await deleteStreakPause(db, ctx.household.id, pauseId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
