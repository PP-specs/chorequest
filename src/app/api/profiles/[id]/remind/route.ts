import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { createKidReminder, EconomyError } from "@/lib/economy";
import { sendPushToKid } from "@/lib/push";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const kidId = Number(id);
    if (!Number.isInteger(kidId) || kidId <= 0) {
      throw new EconomyError("Invalid kid profile ID", 400);
    }

    const body = await req.json().catch(() => ({}));
    const note = typeof body?.note === "string" ? body.note : undefined;

    const db = await getDb();
    const { reminder, kid } = await createKidReminder(
      db,
      ctx.household,
      ctx.profile,
      kidId,
      note
    );

    await sendPushToKid(db, ctx.household.id, kid.id, {
      title: `⏰ Reminder from ${ctx.profile.name}`,
      body: reminder.message.slice(0, 140),
      url: "/kid",
      tag: `kid-reminder-${reminder.id}`,
    });

    return NextResponse.json({ reminder }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
