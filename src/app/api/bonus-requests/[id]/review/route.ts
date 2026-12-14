import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError, reviewBonusRequest } from "@/lib/economy";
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
      throw new EconomyError("Invalid bonus review action", 400);
    }

    const approvedCredits =
      body.approvedCredits !== undefined &&
      body.approvedCredits !== null &&
      body.approvedCredits !== ""
        ? Number(body.approvedCredits)
        : undefined;
    const parentNote = body.parentNote ? String(body.parentNote) : undefined;

    const db = await getDb();
    const bonusRequest = await reviewBonusRequest(
      db,
      ctx.household,
      requestId,
      ctx.profile.id,
      action,
      approvedCredits,
      parentNote
    );

    await sendPushToKid(db, ctx.household.id, bonusRequest.kid_id, {
      title:
        action === "APPROVE"
          ? `🌟 Bonus Approved! +${bonusRequest.approved_credits} Credits`
          : `Bonus Request Declined`,
      body: bonusRequest.title,
      url: "/kid",
      tag: `bonus-review-${bonusRequest.id}`,
    });

    return NextResponse.json({ bonusRequest });
  } catch (err) {
    return handleApiError(err);
  }
}
