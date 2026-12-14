import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { createBonusRequest, EconomyError } from "@/lib/economy";

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    if (ctx.profile.role !== "KID") {
      throw new EconomyError(
        "Switch to a kid profile to request bonus credits",
        403
      );
    }

    const body = await req.json();
    const title = String(body.title || "");
    const requestedCredits = Number(body.requestedCredits);
    const reason = body.reason ? String(body.reason) : undefined;

    const db = await getDb();
    const bonusRequest = await createBonusRequest(
      db,
      ctx.household,
      ctx.profile.id,
      title,
      requestedCredits,
      reason
    );

    return NextResponse.json({ bonusRequest }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
