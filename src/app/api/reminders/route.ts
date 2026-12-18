import { NextResponse } from "next/server";
import { getDb } from "@/db";
import type { ReminderRepeatRule } from "@/db/types";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { createScheduledKidReminder, EconomyError } from "@/lib/economy";
import { dispatchDueRemindersForHousehold } from "@/lib/reminders";

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    const body = await req.json().catch(() => ({}));

    const kidIdRaw =
      body?.kidId !== undefined && body?.kidId !== null
        ? Number(body.kidId)
        : ctx.profile.id;
    const title = typeof body?.title === "string" ? body.title : "";
    const eventAtIso =
      typeof body?.eventAtIso === "string" ? body.eventAtIso : "";
    const leadMinutes =
      body?.leadMinutes !== undefined && body?.leadMinutes !== null
        ? Number(body.leadMinutes)
        : 0;
    const repeatRule =
      typeof body?.repeatRule === "string"
        ? (body.repeatRule as ReminderRepeatRule)
        : "NONE";
    const repeatDays =
      Array.isArray(body?.repeatDays) || typeof body?.repeatDays === "string"
        ? (body.repeatDays as string | number[])
        : "";
    const note = typeof body?.note === "string" ? body.note : undefined;

    if (!Number.isInteger(kidIdRaw) || kidIdRaw <= 0) {
      throw new EconomyError("Invalid kid profile ID", 400);
    }

    const db = await getDb();
    const { reminder } = await createScheduledKidReminder(
      db,
      ctx.household,
      ctx.profile,
      {
        kidId: kidIdRaw,
        title,
        eventAtIso,
        leadMinutes,
        repeatRule,
        repeatDays,
        note,
      }
    );

    await dispatchDueRemindersForHousehold(db, ctx.household.id);

    return NextResponse.json({ reminder }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
