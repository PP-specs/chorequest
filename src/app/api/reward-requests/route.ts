import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { createRewardRequest, EconomyError } from "@/lib/economy";
import { sendPushToParents } from "@/lib/push";

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    if (ctx.profile.role !== "KID") {
      throw new EconomyError(
        "Switch to a kid profile to request a new reward",
        403
      );
    }

    const body = await req.json();
    const title = String(body.title || "");
    const description = body.description ? String(body.description) : "";
    const icon = body.icon ? String(body.icon) : "🎁";
    const suggestedCredits =
      body.suggested_credits !== undefined &&
      body.suggested_credits !== null &&
      String(body.suggested_credits).trim() !== ""
        ? Number(body.suggested_credits)
        : null;

    const db = await getDb();
    const rewardRequest = await createRewardRequest(
      db,
      ctx.household,
      ctx.profile.id,
      {
        title,
        description,
        icon,
        suggested_credits: suggestedCredits,
      }
    );

    await sendPushToParents(db, ctx.household.id, {
      title: `🎁 Reward Idea from ${ctx.profile.name}`,
      body: `${rewardRequest.icon} ${rewardRequest.title}`,
      url: "/parent?tab=queue",
      tag: `reward-req-${rewardRequest.id}`,
    });

    return NextResponse.json({ rewardRequest }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
