import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, updateLockedSavings } from "@/lib/economy";

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    if (ctx.profile.role !== "KID") {
      throw new EconomyError("Only kids can lock or unlock their own savings", 403);
    }

    const body = await req.json().catch(() => ({}));
    const rawAction = String(body?.action || "").toUpperCase();
    const action =
      rawAction === "UNLOCK"
        ? "UNLOCK"
        : rawAction === "LOCK_FULL"
          ? "LOCK_FULL"
          : rawAction === "LOCK"
            ? "LOCK"
            : null;
    if (!action) {
      throw new EconomyError("Action must be LOCK, LOCK_FULL, or UNLOCK", 400);
    }

    const amount =
      body?.amount !== undefined && body?.amount !== null
        ? Number(body.amount)
        : undefined;

    const db = await getDb();
    const wallet = await updateLockedSavings(
      db,
      ctx.household,
      ctx.profile.id,
      action,
      amount
    );

    return NextResponse.json({ wallet });
  } catch (err) {
    return handleApiError(err);
  }
}
