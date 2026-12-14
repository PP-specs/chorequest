import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError, reviewQuestRequest } from "@/lib/economy";
import { sendPushToKid } from "@/lib/push";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const requestId = Number(id);
    const body = await req.json();

    const action = body?.action;
    if (action !== "APPROVE" && action !== "REJECT") {
      throw new EconomyError("Invalid action", 400);
    }

    const db = await getDb();
    const result = await reviewQuestRequest(
      db,
      ctx.household,
      requestId,
      ctx.profile.id,
      action,
      {
        credit_reward:
          body.credit_reward !== undefined
            ? Number(body.credit_reward)
            : undefined,
        verification_mode: body.verification_mode,
        scope: body.scope,
        cadence: body.cadence,
        max_per_period:
          body.max_per_period !== undefined
            ? Number(body.max_per_period)
            : undefined,
        assigned_kid_id:
          body.assigned_kid_id === undefined
            ? undefined
            : body.assigned_kid_id === null || body.assigned_kid_id === ""
              ? null
              : Number(body.assigned_kid_id),
        parent_note: body.parent_note ? String(body.parent_note) : undefined,
      }
    );

    await sendPushToKid(db, ctx.household.id, result.request.kid_id, {
      title:
        action === "APPROVE"
          ? `💡 Your Quest Idea Was Approved!`
          : `Quest Idea Reviewed`,
      body: result.createdQuest
        ? `${result.createdQuest.icon} ${result.createdQuest.title} (+${result.createdQuest.credit_reward} cr)`
        : result.request.title,
      url: "/kid",
      tag: `quest-req-review-${result.request.id}`,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
