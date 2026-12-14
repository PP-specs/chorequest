import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError, reviewRewardRequest } from "@/lib/economy";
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
    const result = await reviewRewardRequest(
      db,
      ctx.household,
      requestId,
      ctx.profile.id,
      action,
      {
        credit_cost:
          body.credit_cost !== undefined ? Number(body.credit_cost) : undefined,
        stock:
          body.stock === undefined
            ? undefined
            : body.stock === null || String(body.stock).trim() === ""
              ? null
              : Number(body.stock),
        title: typeof body.title === "string" ? body.title : undefined,
        description:
          typeof body.description === "string" ? body.description : undefined,
        icon: typeof body.icon === "string" ? body.icon : undefined,
        parent_note: body.parent_note ? String(body.parent_note) : undefined,
      }
    );

    await sendPushToKid(db, ctx.household.id, result.request.kid_id, {
      title:
        action === "APPROVE"
          ? `🎁 Your Reward Request Is in the Shop!`
          : `Reward Idea Reviewed`,
      body: result.createdReward
        ? `${result.createdReward.icon} ${result.createdReward.title} (${result.createdReward.credit_cost} cr)`
        : result.request.title,
      url: "/kid?tab=shop",
      tag: `reward-req-review-${result.request.id}`,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
