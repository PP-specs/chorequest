import { NextResponse } from "next/server";
import { getDb } from "@/db";
import type { PhotoGalleryItem, QuestLogStatus } from "@/db/types";
import { handleApiError, requireAuth } from "@/lib/api-helpers";
import { EconomyError, pruneOldPhotos, toPhotoUrlReferences } from "@/lib/economy";

const VALID_STATUSES = new Set<QuestLogStatus>([
  "CREDITED",
  "PENDING_APPROVAL",
  "REJECTED",
  "REVOKED",
]);

/**
 * Returns paginated check-in photo metadata with immutable cached URL
 * references (`/api/photos/quest-log/<id>?i=<idx>`). Never returns raw base64.
 */
export async function GET(req: Request) {
  try {
    const ctx = await requireAuth();
    const db = await getDb();
    await pruneOldPhotos(db, ctx.household.id);
    const params = new URL(req.url).searchParams;

    let kidFilter: number | null = null;
    if (ctx.profile.role === "KID") {
      kidFilter = ctx.profile.id;
    } else {
      const rawKid = params.get("kidId") || "ALL";
      if (rawKid !== "ALL") {
        const parsed = Number(rawKid);
        if (!Number.isInteger(parsed) || parsed <= 0) {
          throw new EconomyError("Invalid kidId", 400);
        }
        kidFilter = parsed;
      }
    }

    let questFilter: number | null = null;
    const rawQuest = params.get("questId") || "ALL";
    if (rawQuest !== "ALL") {
      const parsed = Number(rawQuest);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new EconomyError("Invalid questId", 400);
      }
      questFilter = parsed;
    }

    const rawStatus = String(params.get("status") || "CREDITED").toUpperCase();
    const statusFilter: QuestLogStatus | null =
      rawStatus === "ALL"
        ? null
        : VALID_STATUSES.has(rawStatus as QuestLogStatus)
          ? (rawStatus as QuestLogStatus)
          : "CREDITED";

    const limit = Math.min(48, Math.max(1, Math.trunc(Number(params.get("limit")) || 18)));
    const offset = Math.max(0, Math.trunc(Number(params.get("offset")) || 0));

    const where: string[] = [
      "ql.household_id = ?",
      "ql.photos_json IS NOT NULL",
      "ql.photos_json != ''",
      "ql.photos_json != '[]'",
    ];
    const args: (number | string)[] = [ctx.household.id];

    if (kidFilter !== null) {
      where.push("ql.kid_id = ?");
      args.push(kidFilter);
    }
    if (questFilter !== null) {
      where.push("ql.quest_id = ?");
      args.push(questFilter);
    }
    if (statusFilter !== null) {
      where.push("ql.status = ?");
      args.push(statusFilter);
    }

    const whereSql = where.join(" AND ");

    const [countRow, rows, questsWithPhotos] = await Promise.all([
      db.get<{ total: number }>(
        `SELECT COUNT(*) AS total FROM quest_logs ql WHERE ${whereSql}`,
        ...args
      ),
      db.all<{
        id: number;
        quest_id: number;
        quest_title: string;
        quest_icon: string;
        kid_id: number;
        kid_name: string;
        kid_avatar: string;
        status: QuestLogStatus;
        credits_awarded: number;
        note: string | null;
        parent_note: string | null;
        completed_at: string | null;
        logged_at: string;
        photos_json: string;
      }>(
        `SELECT
           ql.id,
           ql.quest_id,
           q.title AS quest_title,
           q.icon AS quest_icon,
           ql.kid_id,
           p.name AS kid_name,
           p.avatar_emoji AS kid_avatar,
           ql.status,
           ql.credits_awarded,
           ql.note,
           ql.parent_note,
           ql.completed_at,
           ql.logged_at,
           ql.photos_json
         FROM quest_logs ql
         JOIN quests q ON q.id = ql.quest_id
         JOIN profiles p ON p.id = ql.kid_id
         WHERE ${whereSql}
         ORDER BY ql.id DESC
         LIMIT ? OFFSET ?`,
        ...args,
        limit,
        offset
      ),
      ctx.profile.role === "KID"
        ? db.all<{ id: number; title: string; icon: string }>(
            `SELECT DISTINCT q.id, q.title, q.icon
             FROM quest_logs ql
             JOIN quests q ON q.id = ql.quest_id
             WHERE ql.household_id = ?
               AND ql.kid_id = ?
               AND ql.photos_json IS NOT NULL
               AND ql.photos_json != ''
               AND ql.photos_json != '[]'
             ORDER BY q.title ASC`,
            ctx.household.id,
            ctx.profile.id
          )
        : db.all<{ id: number; title: string; icon: string }>(
            `SELECT DISTINCT q.id, q.title, q.icon
             FROM quest_logs ql
             JOIN quests q ON q.id = ql.quest_id
             WHERE ql.household_id = ?
               AND ql.photos_json IS NOT NULL
               AND ql.photos_json != ''
               AND ql.photos_json != '[]'
             ORDER BY q.title ASC`,
            ctx.household.id
          ),
    ]);

    const items: PhotoGalleryItem[] = rows
      .map((row) => {
        const refsJson = toPhotoUrlReferences("quest-log", row.id, row.photos_json);
        let photos: string[] = [];
        try {
          const parsed = JSON.parse(refsJson);
          if (Array.isArray(parsed)) {
            photos = parsed.filter((v): v is string => typeof v === "string");
          }
        } catch {
          photos = [];
        }
        return {
          log_id: row.id,
          quest_id: row.quest_id,
          quest_title: row.quest_title,
          quest_icon: row.quest_icon,
          kid_id: row.kid_id,
          kid_name: row.kid_name,
          kid_avatar: row.kid_avatar,
          status: row.status,
          credits_awarded: row.credits_awarded,
          note: row.note,
          parent_note: row.parent_note,
          completed_at: row.completed_at || row.logged_at,
          photos,
        };
      })
      .filter((item) => item.photos.length > 0);

    const total = countRow?.total ?? 0;
    return NextResponse.json({
      items,
      total,
      hasMore: offset + rows.length < total,
      quests: questsWithPhotos,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
