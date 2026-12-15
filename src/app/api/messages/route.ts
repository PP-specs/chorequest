import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import {
  getMessagesVersionStamp,
  getProfiles,
  getThreadMessages,
  getUnreadMessageSummary,
  markThreadAsRead,
  sendFamilyMessage,
  toPhotoUrlReferences,
  toPublicProfile,
} from "@/lib/economy";
import { sendPushToProfiles } from "@/lib/push";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth();
    const url = new URL(req.url);
    const channel = url.searchParams.get("channel") === "DIRECT" ? "DIRECT" : "GROUP";
    const peerParam = url.searchParams.get("peerId");
    const peerId = peerParam ? Number(peerParam) : null;
    const shouldMarkRead = url.searchParams.get("markRead") !== "0";
    const reqVersion = url.searchParams.get("v");

    const db = await getDb();
    const initialVersion = await getMessagesVersionStamp(
      db,
      ctx.household.id,
      ctx.profile.id,
      channel,
      peerId
    );
    if (reqVersion && reqVersion === initialVersion) {
      return new NextResponse(null, { status: 204 });
    }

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

    if (shouldMarkRead) {
      const maxId = messages.reduce((m, row) => Math.max(m, row.id), 0);
      await markThreadAsRead(
        db,
        ctx.household.id,
        ctx.profile,
        channel,
        peerId,
        maxId
      );
    }

    const [unread, version] = await Promise.all([
      getUnreadMessageSummary(db, ctx.household.id, ctx.profile),
      getMessagesVersionStamp(
        db,
        ctx.household.id,
        ctx.profile.id,
        channel,
        peerId
      ),
    ]);

    return NextResponse.json({
      channel,
      peerId,
      version,
      peers,
      messages: messages.map((m) => ({
        ...m,
        photos_json: toPhotoUrlReferences("message", m.id, m.photos_json),
      })),
      unread,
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
    const photos = Array.isArray(body?.photos)
      ? (body.photos as string[])
      : undefined;

    const db = await getDb();
    const message = await sendFamilyMessage(
      db,
      ctx.household,
      ctx.profile,
      channelType,
      text,
      recipientId,
      photos
    );

    const allProfiles = await getProfiles(db, ctx.household.id);
    const preview = (message.body || "📸 Sent a photo").slice(0, 120);
    if (channelType === "GROUP") {
      const otherParents = allProfiles
        .filter((p) => p.id !== ctx.profile.id && p.role === "PARENT")
        .map((p) => p.id);
      const otherKids = allProfiles
        .filter((p) => p.id !== ctx.profile.id && p.role === "KID")
        .map((p) => p.id);
      await Promise.all([
        sendPushToProfiles(db, ctx.household.id, otherParents, {
          title: `💬 Family Group • ${ctx.profile.name}`,
          body: preview,
          url: "/parent?tab=messages",
          tag: `msg-group-${message.id}`,
        }),
        sendPushToProfiles(db, ctx.household.id, otherKids, {
          title: `💬 Family Group • ${ctx.profile.name}`,
          body: preview,
          url: "/kid?tab=messages",
          tag: `msg-group-${message.id}`,
        }),
      ]);
    } else if (recipientId) {
      const target = allProfiles.find((p) => p.id === recipientId);
      if (target) {
        await sendPushToProfiles(db, ctx.household.id, [target.id], {
          title: `💬 Message from ${ctx.profile.name}`,
          body: preview,
          url: target.role === "PARENT" ? "/parent?tab=messages" : "/kid?tab=messages",
          tag: `msg-dm-${ctx.profile.id}-${target.id}`,
        });
      }
    }

    return NextResponse.json({ message }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
