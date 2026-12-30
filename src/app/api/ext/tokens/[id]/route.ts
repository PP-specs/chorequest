import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError } from "@/lib/economy";
import { revokeAppToken } from "@/lib/family-hub";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const tokenId = Number(id);
    if (!Number.isInteger(tokenId) || tokenId <= 0) {
      throw new EconomyError("Invalid token ID", 400);
    }
    const db = await getDb();
    const removed = await revokeAppToken(db, tokenId, ctx.household.id);
    if (!removed) {
      throw new EconomyError("Connected app token not found", 404);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
