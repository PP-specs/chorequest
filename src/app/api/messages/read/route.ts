import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { getUnreadMessageSummary, markThreadAsRead } from "@/lib/economy";

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    const body = await req.json().catch(() => ({}));
    const channel = body?.channelType === "DIRECT" ? "DIRECT" : "GROUP";
    const peerId =
      body?.peerId !== undefined && body?.peerId !== null
        ? Number(body.peerId)
        : null;
    const upToMessageId =
      body?.upToMessageId !== undefined && body?.upToMessageId !== null
        ? Number(body.upToMessageId)
        : undefined;

    const db = await getDb();
    await markThreadAsRead(
      db,
      ctx.household.id,
      ctx.profile,
      channel,
      peerId,
      upToMessageId
    );
    const unread = await getUnreadMessageSummary(
      db,
      ctx.household.id,
      ctx.profile
    );
    return NextResponse.json({ unread });
  } catch (err) {
    return handleApiError(err);
  }
}
