import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { setKidBonusMute, toPublicProfile } from "@/lib/economy";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireParent();
    const { id } = await context.params;
    const kidId = Number(id);
    const body = await req.json();
    const mute = Boolean(body?.mute);

    const db = await getDb();
    const updated = await setKidBonusMute(
      db,
      ctx.household,
      kidId,
      ctx.profile.id,
      mute
    );

    return NextResponse.json({ profile: toPublicProfile(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}
