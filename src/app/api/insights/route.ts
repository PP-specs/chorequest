import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { getKidActivityInsights } from "@/lib/economy";

export async function GET(req: NextRequest) {
  try {
    const ctx = await requireAuth();
    const db = await getDb();

    const search = req.nextUrl.searchParams;
    const rawKidId = search.get("kidId");
    const month = search.get("month");

    let kidId: number;
    if (ctx.profile.role === "KID") {
      kidId = ctx.profile.id;
    } else if (rawKidId && Number.isInteger(Number(rawKidId))) {
      kidId = Number(rawKidId);
    } else {
      const firstKid = await db.get<{ id: number }>(
        "SELECT id FROM profiles WHERE household_id = ? AND role = 'KID' ORDER BY id ASC LIMIT 1",
        ctx.household.id
      );
      if (!firstKid) {
        return NextResponse.json(
          { error: "No kid profiles found" },
          { status: 404 }
        );
      }
      kidId = firstKid.id;
    }

    const insights = await getKidActivityInsights(
      db,
      ctx.household,
      kidId,
      month
    );
    return NextResponse.json(insights);
  } catch (err) {
    return handleApiError(err);
  }
}
