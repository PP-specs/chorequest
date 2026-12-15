import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import {
  resolveWebAuthnRp,
  verifyRegistrationAndSave,
  type PasskeyRegistrationPayload,
} from "@/lib/webauthn";

export async function POST(req: Request) {
  try {
    const ctx = await requireParent();
    const body = (await req.json()) as PasskeyRegistrationPayload;
    const db = await getDb();
    const rp = resolveWebAuthnRp(req);
    const credential = await verifyRegistrationAndSave(
      db,
      ctx.household.id,
      ctx.profile,
      body,
      rp
    );
    return NextResponse.json({ credential }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
