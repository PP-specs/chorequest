import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, transitionRedemption } from "@/lib/economy";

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

    return NextResponse.json({ redemption });
  } catch (err) {
    return handleApiError(err);
  }
}
