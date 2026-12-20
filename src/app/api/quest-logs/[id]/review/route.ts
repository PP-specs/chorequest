import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError, reviewQuestLog } from "@/lib/economy";
import { sendPushToKid } from "@/lib/push";
import type { Quest } from "@/db/types";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const logId = Number(id);
    const body = await req.json();
    const action = body?.action;
    const rawCreditsAwarded = body?.creditsAwarded;
    const creditsAwarded =
      rawCreditsAwarded !== undefined && rawCreditsAwarded !== null
        ? Number(rawCreditsAwarded)
        : undefined;
    const parentNote =
      typeof body?.parentNote === "string" ? body.parentNote : undefined;

    if (action !== "APPROVE" && action !== "REJECT" && action !== "REVOKE") {
      throw new EconomyError("Invalid review action", 400);
    }

    const db = await getDb();
    const log = await reviewQuestLog(
      db,
      ctx.household,
      logId,
      ctx.profile.id,
      action,
      creditsAwarded,
      parentNote
    );

    if (action === "APPROVE" || action === "REJECT") {
      const quest = await db.get<Quest>(
        "SELECT title, credit_reward FROM quests WHERE id = ?",
        log.quest_id
      );
      const isPartial =
        action === "APPROVE" &&
        quest !== undefined &&
        log.credits_awarded < quest.credit_reward;
      await sendPushToKid(db, ctx.household.id, log.kid_id, {
        title:
          action === "APPROVE"
            ? isPartial
              ? `🌗 Partial Reward! +${log.credits_awarded}/${quest.credit_reward} Credits`
              : `✅ Quest Approved! +${log.credits_awarded} Credits`
            : `❌ Check-In Not Approved`,
        body:
          action === "REJECT" && log.parent_note
            ? `${quest?.title || "Quest"} — "${log.parent_note}"`.slice(0, 180)
            : quest?.title || "Quest check-in reviewed by parent",
        url: "/kid",
        tag: `quest-review-${log.id}`,
      });
    }

    return NextResponse.json({ log });
  } catch (err) {
    return handleApiError(err);
  }
}
