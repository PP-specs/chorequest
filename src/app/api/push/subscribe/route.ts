import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getPrimaryDeviceProfileId } from "@/lib/auth";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, getProfileById } from "@/lib/economy";
import { removePushSubscription, upsertPushSubscription } from "@/lib/push";

export async function POST(req: Request) {
  try {
    const ctx = await requireAuth();
    const body = await req.json();
    const sub = body?.subscription;

    const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint.trim() : "";
    const p256dh =
      typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh.trim() : "";
    const auth =
      typeof sub?.keys?.auth === "string" ? sub.keys.auth.trim() : "";

    if (!endpoint || !p256dh || !auth) {
      throw new EconomyError("Invalid push subscription payload", 400);
    }

    const db = await getDb();
    // If this device has a Main Account configured, keep the device's push endpoint
    // permanently bound to that Main Account even when another family member signs in briefly.
    const primaryProfileId = await getPrimaryDeviceProfileId(ctx.household.id);
    const primaryProfile =
      primaryProfileId !== null
        ? await getProfileById(db, ctx.household.id, primaryProfileId)
        : null;
    const ownerProfile = primaryProfile ?? ctx.profile;

    await upsertPushSubscription(
      db,
      ctx.household.id,
      ownerProfile.id,
      { endpoint, keys: { p256dh, auth } },
      req.headers.get("user-agent")
    );

    return NextResponse.json(
      { ok: true, ownerProfileId: ownerProfile.id, ownerProfileName: ownerProfile.name },
      { status: 201 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const ctx = await requireAuth();
    const body = await req.json().catch(() => ({}));
    const endpoint =
      typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
    if (!endpoint) {
      throw new EconomyError("Push endpoint is required", 400);
    }

    const db = await getDb();
    await removePushSubscription(db, ctx.profile.id, endpoint);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
