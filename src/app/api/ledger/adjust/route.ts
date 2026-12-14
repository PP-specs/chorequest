import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { adjustCreditsManually } from "@/lib/economy";

export async function POST(req: Request) {
  try {
    const ctx = await requireParent();
    const body = await req.json();
    const kidId = Number(body.kidId);
    const delta = Number(body.delta);
    const description = String(body.description || "").trim();

    const db = await getDb();
    const entry = await adjustCreditsManually(
      db,
      ctx.household,
      kidId,
      ctx.profile.id,
      delta,
      description
    );

    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
