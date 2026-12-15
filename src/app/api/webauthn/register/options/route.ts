import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import {
  createRegistrationOptions,
  resolveWebAuthnRp,
} from "@/lib/webauthn";

export async function POST(req: Request) {
  try {
    const ctx = await requireParent();
    const db = await getDb();
    const rp = resolveWebAuthnRp(req);
    const options = await createRegistrationOptions(
      db,
      ctx.household.id,
      ctx.profile,
      rp
    );
    return NextResponse.json({ options });
  } catch (err) {
    return handleApiError(err);
  }
}
