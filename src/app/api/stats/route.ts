import { NextResponse } from "next/server";
import { getDb } from "@/db";
import type { StatsRange } from "@/db/types";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, getEarningsStats } from "@/lib/economy";

const VALID_RANGES = new Set<StatsRange>(["WEEK", "MONTH", "YEAR", "ALL_TIME"]);

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth();
    const db = await getDb();
    const params = new URL(req.url).searchParams;

    const rawRange = String(params.get("range") || "WEEK").toUpperCase() as StatsRange;
    const range: StatsRange = VALID_RANGES.has(rawRange) ? rawRange : "WEEK";

    let kidId: number | "ALL";
    if (ctx.profile.role === "KID") {
      kidId = ctx.profile.id;
    } else {
      const rawKid = params.get("kidId") || "ALL";
      if (rawKid === "ALL") {
        kidId = "ALL";
      } else {
        const parsed = Number(rawKid);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          throw new EconomyError("Invalid kidId", 400);
        }
        kidId = parsed;
      }
    }

    const stats = await getEarningsStats(db, ctx.household, { range, kidId });
    return NextResponse.json(stats);
  } catch (err) {
    return handleApiError(err);
  }
}
