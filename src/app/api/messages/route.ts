import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import {
  getProfiles,
  getThreadMessages,
  sendFamilyMessage,
  toPublicProfile,
} from "@/lib/economy";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(req.url);
    const channel = url.searchParams.get("channel") === "DIRECT" ? "DIRECT" : "GROUP";
    const peerParam = url.searchParams.get("peerId");
    const peerId = peerParam ? Number(peerParam) : null;

    const db = await getDb();
    const allProfiles = (await getProfiles(db, ctx.household.id)).map(
      toPublicProfile
    );
    const peers = allProfiles.filter((p) => {
      if (p.id === ctx.profile.id) return false;
      if (ctx.profile.role === "KID") return p.role === "PARENT";
      return true;
    });

    const messages = await getThreadMessages(
      db,
      ctx.household,
      ctx.profile,
      channel,
      peerId
    );

    return NextResponse.json({
      channel,
      peerId,
      peers,
      messages,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    const body = await req.json();
    const channelType = body?.channelType === "DIRECT" ? "DIRECT" : "GROUP";
    const recipientId =
      body?.recipientId !== undefined && body?.recipientId !== null
        ? Number(body.recipientId)
        : null;
    const text = String(body?.body || "");

    const db = await getDb();
    const message = await sendFamilyMessage(
      db,
      ctx.household,
      ctx.profile,
      channelType,
      text,
      recipientId
    );

    return NextResponse.json({ message }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
