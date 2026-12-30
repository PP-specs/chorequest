import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { listActiveAppTokens } from "@/lib/family-hub";

export async function GET() {
  try {
    const ctx = await requireParent();
    const db = await getDb();
    const tokens = await listActiveAppTokens(db, ctx.household.id);
    return NextResponse.json({ tokens });
  } catch (err) {
    return handleApiError(err);
  }
}
