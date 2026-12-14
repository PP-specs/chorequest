import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, logQuestCompletion } from "@/lib/economy";
import { sendPushToParents } from "@/lib/push";
import type { Quest } from "@/db/types";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    if (ctx.profile.role !== "KID") {
      throw new EconomyError("Switch to a kid profile to log quests", 403);
    }

    const { id } = await context.params;
    const questId = Number(id);
    let note: string | undefined;
    let photos: string[] | undefined;
    try {
      const body = await req.json();
      if (typeof body?.note === "string" && body.note.trim()) {
        note = body.note;
      }
      if (body?.photos !== undefined) {
        if (!Array.isArray(body.photos)) {
          throw new EconomyError("Photos must be an array", 400);
        }
        photos = body.photos.map((p: unknown) => String(p));
      }
    } catch (err) {
      if (err instanceof EconomyError) throw err;
      // Optional JSON body
    }

    const db = await getDb();
    const result = await logQuestCompletion(
      db,
      ctx.household,
      ctx.profile.id,
      questId,
      note,
      new Date(),
      photos
    );

    if (result.log.status === "PENDING_APPROVAL") {
      const quest = await db.get<Quest>(
        "SELECT title FROM quests WHERE id = ?",
        questId
      );
      await sendPushToParents(db, ctx.household.id, {
        title: `📸 Check-In from ${ctx.profile.name}`,
        body: `${quest?.title || "Check-in quest"}${
          result.log.note ? ` — "${result.log.note.slice(0, 80)}"` : " (tap to review)"
        }`,
        url: "/parent?tab=queue",
        tag: `checkin-${result.log.id}`,
      });
    }

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
