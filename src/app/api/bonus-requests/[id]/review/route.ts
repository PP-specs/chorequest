import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError, reviewBonusRequest } from "@/lib/economy";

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

    return NextResponse.json({ bonusRequest });
  } catch (err) {
    return handleApiError(err);
  }
}
