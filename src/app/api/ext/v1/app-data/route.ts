import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { EconomyError, getProfileById } from "@/lib/economy";
import {
  buildExtCorsHeaders,
  extError,
  extJson,
  extOptions,
  MAX_APP_DATA_BYTES,
  normalizeDataKey,
  verifyAppToken,
} from "@/lib/family-hub";

interface AppDataRow {
  payload_json: string;
  version: number;
  updated_at: string;
}

export function OPTIONS(req: Request) {
  return extOptions(req);
}

export async function GET(req: Request) {
  try {
    const db = await getDb();
    const ctx = await verifyAppToken(db, req);
    const params = new URL(req.url).searchParams;

    const profileId = Number(params.get("profileId"));
    if (!Number.isInteger(profileId) || profileId <= 0) {
      throw new EconomyError("Valid profileId query param is required", 400);
    }
    const profile = await getProfileById(db, ctx.household.id, profileId);
    if (!profile) {
      throw new EconomyError("Profile not found in this family", 404);
    }

    const key = normalizeDataKey(params.get("key") || "state");
    const sinceVersionRaw = params.get("sinceVersion");
    const sinceVersion =
      sinceVersionRaw !== null && sinceVersionRaw !== ""
        ? Number(sinceVersionRaw)
        : null;

    const row = await db.get<AppDataRow>(
      `SELECT payload_json, version, updated_at
       FROM connected_app_data
       WHERE household_id = ? AND profile_id = ? AND app_id = ? AND data_key = ?`,
      ctx.household.id,
      profileId,
      ctx.appId,
      key
    );

    if (!row) {
      return extJson(req, {
        appId: ctx.appId,
        profileId,
        key,
        version: 0,
        updatedAt: null,
        payload: null,
      });
    }

    if (sinceVersion !== null && Number.isInteger(sinceVersion) && sinceVersion === row.version) {
      return new NextResponse(null, {
        status: 204,
        headers: buildExtCorsHeaders(req),
      });
    }

    return extJson(req, {
      appId: ctx.appId,
      profileId,
      key,
      version: row.version,
      updatedAt: row.updated_at,
      payload: JSON.parse(row.payload_json),
    });
  } catch (err) {
    return extError(req, err);
  }
}

export async function PUT(req: Request) {
  try {
    const db = await getDb();
    const ctx = await verifyAppToken(db, req);
    const body = await req.json();

    const profileId = Number(body.profileId);
    if (!Number.isInteger(profileId) || profileId <= 0) {
      throw new EconomyError("Valid profileId is required", 400);
    }
    const profile = await getProfileById(db, ctx.household.id, profileId);
    if (!profile) {
      throw new EconomyError("Profile not found in this family", 404);
    }

    const key = normalizeDataKey(body.key || "state");
    const payload = body.payload ?? null;
    const serialized = JSON.stringify(payload);
    if (Buffer.byteLength(serialized, "utf8") > MAX_APP_DATA_BYTES) {
      throw new EconomyError(
        `Synced payload exceeds ${Math.round(MAX_APP_DATA_BYTES / 1024)} KB limit`,
        413
      );
    }

    const baseVersion =
      body.baseVersion !== undefined && body.baseVersion !== null
        ? Number(body.baseVersion)
        : null;

    const existing = await db.get<{ version: number }>(
      `SELECT version FROM connected_app_data
       WHERE household_id = ? AND profile_id = ? AND app_id = ? AND data_key = ?`,
      ctx.household.id,
      profileId,
      ctx.appId,
      key
    );

    if (
      baseVersion !== null &&
      Number.isInteger(baseVersion) &&
      (existing?.version ?? 0) !== baseVersion
    ) {
      return extJson(
        req,
        {
          error: "Data was updated on another device. Pull latest and retry.",
          currentVersion: existing?.version ?? 0,
        },
        409
      );
    }

    const nextVersion = (existing?.version ?? 0) + 1;
    const nowSql = new Date().toISOString().slice(0, 19).replace("T", " ");

    if (existing) {
      await db.run(
        `UPDATE connected_app_data
         SET payload_json = ?, version = ?, updated_at = ?
         WHERE household_id = ? AND profile_id = ? AND app_id = ? AND data_key = ?`,
        serialized,
        nextVersion,
        nowSql,
        ctx.household.id,
        profileId,
        ctx.appId,
        key
      );
    } else {
      await db.run(
        `INSERT INTO connected_app_data (household_id, profile_id, app_id, data_key, payload_json, version, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ctx.household.id,
        profileId,
        ctx.appId,
        key,
        serialized,
        nextVersion,
        nowSql
      );
    }

    return extJson(req, {
      ok: true,
      appId: ctx.appId,
      profileId,
      key,
      version: nextVersion,
      updatedAt: nowSql,
    });
  } catch (err) {
    return extError(req, err);
  }
}

export async function DELETE(req: Request) {
  try {
    const db = await getDb();
    const ctx = await verifyAppToken(db, req);
    const params = new URL(req.url).searchParams;

    const profileId = Number(params.get("profileId"));
    if (!Number.isInteger(profileId) || profileId <= 0) {
      throw new EconomyError("Valid profileId query param is required", 400);
    }
    const profile = await getProfileById(db, ctx.household.id, profileId);
    if (!profile) {
      throw new EconomyError("Profile not found in this family", 404);
    }
    const key = normalizeDataKey(params.get("key") || "state");

    await db.run(
      `DELETE FROM connected_app_data
       WHERE household_id = ? AND profile_id = ? AND app_id = ? AND data_key = ?`,
      ctx.household.id,
      profileId,
      ctx.appId,
      key
    );

    return extJson(req, { ok: true });
  } catch (err) {
    return extError(req, err);
  }
}
