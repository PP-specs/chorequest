import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, transitionRedemption } from "@/lib/economy";
import { sendPushToKid } from "@/lib/push";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const redemptionId = Number(id);
    const body = await req.json();
    const action = body?.action;

    if (
      action !== "MARK_DELIVERED" &&
      action !== "CONFIRM_RECEIVED" &&
      action !== "FORCE_SETTLE" &&
      action !== "CANCEL"
    ) {
      throw new EconomyError("Invalid redemption action", 400);
    }

    const db = await getDb();
    const redemption = await transitionRedemption(
      db,
      ctx.household,
      redemptionId,
      { id: ctx.profile.id, role: ctx.profile.role },
      action
    );

    if (action === "MARK_DELIVERED") {
      await sendPushToKid(db, ctx.household.id, redemption.kid_id, {
        title: `🎁 Reward Ready — Tick "I Got It!"`,
        body: `${redemption.icon_snapshot} ${redemption.title_snapshot} was marked given by ${ctx.profile.name}`,
        url: "/kid",
        tag: `redemption-delivered-${redemption.id}`,
      });
    }

    return NextResponse.json({ redemption });
  } catch (err) {
    return handleApiError(err);
  }
}
