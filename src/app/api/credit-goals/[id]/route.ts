import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { deleteKidCreditGoal, EconomyError } from "@/lib/economy";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const goalId = Number(id);
    if (!Number.isInteger(goalId) || goalId <= 0) {
      throw new EconomyError("Invalid goal ID", 400);
    }

    const db = await getDb();
    await deleteKidCreditGoal(db, ctx.household.id, ctx.profile, goalId);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
