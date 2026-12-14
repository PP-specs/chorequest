import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { getOrCreateVapidKeys } from "@/lib/push";

export async function GET() {
  try {
    await requireAuth();
    const db = await getDb();
    const { publicKey } = await getOrCreateVapidKeys(db);
    return NextResponse.json({ publicKey });
  } catch (err) {
    return handleApiError(err);
  }
}
