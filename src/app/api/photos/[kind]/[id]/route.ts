import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireAuth } from "@/lib/api-helpers";

/**
 * Serves an immutable cached binary photo extracted from a stored `photos_json`
 * array (`quest-log` or `message`) so dashboard/chat JSON responses never ship
 * repeated multi-hundred-KB base64 blobs on every poll.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ kind: string; id: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { kind, id: rawId } = await context.params;
    const rowId = Number(rawId);
    if (!Number.isInteger(rowId) || rowId <= 0) {
      return NextResponse.json({ error: "Invalid photo id" }, { status: 400 });
    }

    const url = new URL(req.url);
    const index = Math.max(0, Number(url.searchParams.get("i") || "0") || 0);
    const db = await getDb();

    let rawPhotosJson: string | null = null;
    if (kind === "quest-log") {
      const row = await db.get<{ photos_json: string; kid_id: number }>(
        `SELECT photos_json, kid_id FROM quest_logs WHERE id = ? AND household_id = ?`,
        rowId,
        ctx.household.id
      );
      if (!row) {
        return NextResponse.json({ error: "Photo not found" }, { status: 404 });
      }
      if (ctx.profile.role === "KID" && row.kid_id !== ctx.profile.id) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      rawPhotosJson = row.photos_json;
    } else if (kind === "message") {
      const row = await db.get<{
        photos_json: string;
        channel_type: string;
        sender_id: number;
        recipient_id: number | null;
      }>(
        `SELECT photos_json, channel_type, sender_id, recipient_id
         FROM messages WHERE id = ? AND household_id = ?`,
        rowId,
        ctx.household.id
      );
      if (!row) {
        return NextResponse.json({ error: "Photo not found" }, { status: 404 });
      }
      if (
        row.channel_type === "DIRECT" &&
        row.sender_id !== ctx.profile.id &&
        row.recipient_id !== ctx.profile.id
      ) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      rawPhotosJson = row.photos_json;
    } else {
      return NextResponse.json({ error: "Unsupported photo kind" }, { status: 400 });
    }

    let photos: string[] = [];
    try {
      const parsed = JSON.parse(rawPhotosJson || "[]");
      if (Array.isArray(parsed)) {
        photos = parsed.filter((v): v is string => typeof v === "string");
      }
    } catch {
      photos = [];
    }

    const dataUrl = photos[index];
    if (!dataUrl || !dataUrl.startsWith("data:image/")) {
      return NextResponse.json({ error: "Photo not found" }, { status: 404 });
    }

    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
    if (!match) {
      return NextResponse.json({ error: "Corrupt photo encoding" }, { status: 400 });
    }

    const mime = match[1].toLowerCase() === "image/svg+xml" ? "application/octet-stream" : match[1];
    const buffer = Buffer.from(match[2], "base64");

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(buffer.byteLength),
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
}
