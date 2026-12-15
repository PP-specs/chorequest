import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { handleApiError, requireParent } from "@/lib/api-helpers";
import {
  createRegistrationOptions,
  resolveWebAuthnRp,
  type BiometricRegistrationMode,
} from "@/lib/webauthn";

export async function POST(req: Request) {
  try {
    const ctx = await requireParent();
    const db = await getDb();
    let mode: BiometricRegistrationMode = "face";
    try {
      const body = (await req.json()) as { mode?: string };
      if (body?.mode === "touch") mode = "touch";
    } catch {
      // Optional empty JSON body defaults cleanly to "face"
    }
    const rp = resolveWebAuthnRp(req);
    const options = await createRegistrationOptions(
      db,
      ctx.household.id,
      ctx.profile,
      rp,
      mode
    );
    return NextResponse.json({ options });
  } catch (err) {
    return handleApiError(err);
  }
}
