import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { dismissKidReminder, EconomyError } from "@/lib/economy";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const reminderId = Number(id);
    if (!Number.isInteger(reminderId) || reminderId <= 0) {
      throw new EconomyError("Invalid reminder ID", 400);
    }

    const modeParam = new URL(req.url).searchParams.get("mode");
    const mode = modeParam === "next" ? "next" : "dismiss";

    const db = await getDb();
    const result = await dismissKidReminder(
      db,
      ctx.household.id,
      ctx.profile,
      reminderId,
      new Date(),
      mode,
      ctx.household.timezone
    );

    return NextResponse.json({ ok: true, rolledNext: result.rolledNext });
  } catch (err) {
    return handleApiError(err);
  }
}
