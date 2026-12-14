import * as webPushNs from "web-push";
import type { DbExecutor } from "@/db";
import type { PushSubscriptionRecord } from "@/db/types";

const webPush =
  (webPushNs as unknown as { default?: typeof webPushNs }).default ?? webPushNs;

export interface PushNotificationPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

interface StoredVapidKeys {
  publicKey: string;
  privateKey: string;
}

let cachedVapid: (StoredVapidKeys & { subject: string }) | null = null;

function getVapidSubject(): string {
  return process.env.VAPID_SUBJECT || "mailto:chorequest-alerts@example.com";
}

/**
 * Returns the VAPID keypair from environment variables or persists a generated
 * keypair in `app_settings` so Web Push works out of the box on Vercel.
 */
export async function getOrCreateVapidKeys(
  db: DbExecutor
): Promise<StoredVapidKeys & { subject: string }> {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = getVapidSubject();

  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate, subject };
  }

  if (cachedVapid && process.env.NODE_ENV === "production") {
    return cachedVapid;
  }

  const existing = await db.get<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = 'vapid_keys'"
  );
  if (existing?.value) {
    try {
      const parsed = JSON.parse(existing.value) as Partial<StoredVapidKeys>;
      if (parsed.publicKey && parsed.privateKey) {
        cachedVapid = {
          publicKey: parsed.publicKey,
          privateKey: parsed.privateKey,
          subject,
        };
        return cachedVapid;
      }
    } catch {
      // Fall through and regenerate cleanly
    }
  }

  const generated = webPush.generateVAPIDKeys();
  await db.run(
    "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('vapid_keys', ?)",
    JSON.stringify({
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
    })
  );

  const row = await db.get<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = 'vapid_keys'"
  );
  if (row?.value) {
    const parsed = JSON.parse(row.value) as StoredVapidKeys;
    cachedVapid = { ...parsed, subject };
    return cachedVapid;
  }

  cachedVapid = { ...generated, subject };
  return cachedVapid;
}

export async function upsertPushSubscription(
  db: DbExecutor,
  householdId: number,
  profileId: number,
  subscription: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  },
  userAgent?: string | null
): Promise<void> {
  await db.run(
    `INSERT INTO push_subscriptions (
      household_id, profile_id, endpoint, p256dh, auth, user_agent
    ) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET
      household_id = excluded.household_id,
      profile_id = excluded.profile_id,
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      user_agent = excluded.user_agent,
      updated_at = datetime('now')`,
    householdId,
    profileId,
    subscription.endpoint,
    subscription.keys.p256dh,
    subscription.keys.auth,
    userAgent ?? null
  );
}

export async function removePushSubscription(
  db: DbExecutor,
  profileId: number,
  endpoint: string
): Promise<void> {
  await db.run(
    "DELETE FROM push_subscriptions WHERE profile_id = ? AND endpoint = ?",
    profileId,
    endpoint
  );
}

export async function sendPushToProfiles(
  db: DbExecutor,
  householdId: number,
  targetProfileIds: number[],
  payload: PushNotificationPayload
): Promise<void> {
  const uniqueIds = Array.from(new Set(targetProfileIds)).filter((n) => n > 0);
  if (uniqueIds.length === 0) return;

  const placeholders = uniqueIds.map(() => "?").join(", ");
  const subs = await db.all<PushSubscriptionRecord>(
    `SELECT * FROM push_subscriptions
     WHERE household_id = ? AND profile_id IN (${placeholders})`,
    householdId,
    ...uniqueIds
  );

  if (subs.length === 0) return;

  const vapid = await getOrCreateVapidKeys(db);
  const message = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || "/",
    tag: payload.tag || "chorequest-alert",
  });

  await Promise.allSettled(
    subs.map(async (sub) => {
      try {
        await webPush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          message,
          {
            urgency: "high",
            TTL: 60 * 60 * 12,
            vapidDetails: {
              subject: vapid.subject,
              publicKey: vapid.publicKey,
              privateKey: vapid.privateKey,
            },
          }
        );
      } catch (err) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await db.run("DELETE FROM push_subscriptions WHERE id = ?", sub.id);
        }
      }
    })
  );
}

export async function sendPushToParents(
  db: DbExecutor,
  householdId: number,
  payload: PushNotificationPayload
): Promise<void> {
  const parents = await db.all<{ id: number }>(
    "SELECT id FROM profiles WHERE household_id = ? AND role = 'PARENT'",
    householdId
  );
  await sendPushToProfiles(
    db,
    householdId,
    parents.map((p) => p.id),
    payload
  );
}

export async function sendPushToKid(
  db: DbExecutor,
  householdId: number,
  kidId: number,
  payload: PushNotificationPayload
): Promise<void> {
  await sendPushToProfiles(db, householdId, [kidId], payload);
}
