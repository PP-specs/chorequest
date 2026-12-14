import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, purchaseReward } from "@/lib/economy";
import { sendPushToParents } from "@/lib/push";

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    if (ctx.profile.role !== "KID") {
      throw new EconomyError("Switch to a kid profile to buy rewards", 403);
    }

    const body = await req.json();
    const rewardId = Number(body.rewardId);
    const customCredits =
      body.customCredits !== undefined && body.customCredits !== null && body.customCredits !== ""
        ? Number(body.customCredits)
        : undefined;
    const note = body.note ? String(body.note) : undefined;

    const db = await getDb();
    const result = await purchaseReward(
      db,
      ctx.household,
      ctx.profile.id,
      rewardId,
      customCredits,
      note
    );

    await sendPushToParents(db, ctx.household.id, {
      title: `🛍️ ${ctx.profile.name} Bought a Reward`,
      body: `${result.redemption.icon_snapshot} ${result.redemption.title_snapshot} (${result.redemption.credit_cost_snapshot} credits)`,
      url: "/parent?tab=queue",
      tag: `redemption-${result.redemption.id}`,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
