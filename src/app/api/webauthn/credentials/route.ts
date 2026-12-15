import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import { EconomyError } from "@/lib/economy";
import {
  getPasskeysForProfile,
  removePasskeyCredential,
} from "@/lib/webauthn";

export async function GET() {
  try {
    const ctx = await requireParent();
    const db = await getDb();
    const credentials = await getPasskeysForProfile(
      db,
      ctx.household.id,
      ctx.profile.id
    );
    return NextResponse.json({ credentials });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const ctx = await requireParent();
    const body = await req.json().catch(() => ({}));
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    if (!id) {
      throw new EconomyError("Passkey id is required", 400);
    }
    const db = await getDb();
    await removePasskeyCredential(db, ctx.household.id, ctx.profile.id, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
