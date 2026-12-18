import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { dismissKidReminder, EconomyError } from "@/lib/economy";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const reminderId = Number(id);
    if (!Number.isInteger(reminderId) || reminderId <= 0) {
      throw new EconomyError("Invalid reminder ID", 400);
    }

    const db = await getDb();
    await dismissKidReminder(db, ctx.household.id, ctx.profile, reminderId);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
