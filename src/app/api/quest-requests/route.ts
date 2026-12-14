import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { createQuestRequest, EconomyError } from "@/lib/economy";
import { sendPushToParents } from "@/lib/push";

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    if (ctx.profile.role !== "KID") {
      throw new EconomyError(
        "Switch to a kid profile to suggest a habit or chore",
        403
      );
    }

    const body = await req.json();
    const title = String(body.title || "");
    const description = body.description ? String(body.description) : "";
    const icon = body.icon ? String(body.icon) : "⭐";
    const category = body.category === "HABIT" ? "HABIT" : "CHORE";
    const suggestedCadence =
      body.suggested_cadence === "WEEKLY" ||
      body.suggested_cadence === "ONE_TIME"
        ? body.suggested_cadence
        : "DAILY";
    const suggestedScope =
      body.suggested_scope === "HOUSEHOLD_SHARED"
        ? "HOUSEHOLD_SHARED"
        : "PERSONAL";

    const db = await getDb();
    const questRequest = await createQuestRequest(db, ctx.household, ctx.profile.id, {
      title,
      description,
      icon,
      category,
      suggested_cadence: suggestedCadence,
      suggested_scope: suggestedScope,
    });

    await sendPushToParents(db, ctx.household.id, {
      title: `💡 Quest Idea from ${ctx.profile.name}`,
      body: `${questRequest.icon} ${questRequest.title}`,
      url: "/parent?tab=queue",
      tag: `quest-req-${questRequest.id}`,
    });

    return NextResponse.json({ questRequest }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
