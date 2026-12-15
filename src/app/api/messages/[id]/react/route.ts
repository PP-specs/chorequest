import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, toggleMessageReaction } from "@/lib/economy";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { id } = await context.params;
    const messageId = Number(id);
    if (!Number.isInteger(messageId) || messageId <= 0) {
      throw new EconomyError("Invalid message ID", 400);
    }

    const body = await req.json();
    const emoji = typeof body?.emoji === "string" ? body.emoji : "";
    const db = await getDb();
    const result = await toggleMessageReaction(
      db,
      ctx.household,
      ctx.profile,
      messageId,
      emoji
    );
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
