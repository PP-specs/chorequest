import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  buildExtCorsHeaders,
  extError,
  extJson,
  extOptions,
  getExternalFamilyBundle,
  revokeAppToken,
  verifyAppToken,
} from "@/lib/family-hub";

export function OPTIONS(req: Request) {
  return extOptions(req);
}

export async function GET(req: Request) {
  try {
    const db = await getDb();
    const ctx = await verifyAppToken(db, req);
    const bundle = await getExternalFamilyBundle(db, ctx.household);

    const reqVersion = new URL(req.url).searchParams.get("v");
    if (reqVersion && reqVersion === bundle.version) {
      return new NextResponse(null, {
        status: 204,
        headers: buildExtCorsHeaders(req),
      });
    }

    return extJson(req, {
      appId: ctx.appId,
      version: bundle.version,
      household: bundle.household,
      profiles: bundle.profiles,
    });
  } catch (err) {
    return extError(req, err);
  }
}

export async function DELETE(req: Request) {
  try {
    const db = await getDb();
    const ctx = await verifyAppToken(db, req);
    await revokeAppToken(db, ctx.tokenId, ctx.household.id);
    return extJson(req, { ok: true });
  } catch (err) {
    return extError(req, err);
  }
}
