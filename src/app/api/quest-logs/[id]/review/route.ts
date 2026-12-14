import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError, reviewQuestLog } from "@/lib/economy";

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

    if (action !== "APPROVE" && action !== "REJECT" && action !== "REVOKE") {
      throw new EconomyError("Invalid review action", 400);
    }

    const db = await getDb();
    const log = await reviewQuestLog(
      db,
      ctx.household,
      logId,
      ctx.profile.id,
      action
    );

    return NextResponse.json({ log });
  } catch (err) {
    return handleApiError(err);
  }
}
