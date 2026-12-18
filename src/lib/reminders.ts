import type { DbExecutor } from "@/db";
import type { KidReminder } from "@/db/types";
import { claimDueRemindersForPush } from "@/lib/economy";
import { sendPushToKid } from "@/lib/push";

/**
 * Atomically claims any due scheduled reminders for a household and delivers
 * OS Web Push notifications to each target kid's subscribed devices.
 */
export async function dispatchDueRemindersForHousehold(
  db: DbExecutor,
  householdId: number,
  now: Date = new Date()
): Promise<KidReminder[]> {
  const claimed = await claimDueRemindersForPush(db, householdId, now);
  if (claimed.length === 0) return [];

  await Promise.all(
    claimed.map((rem) =>
      sendPushToKid(db, householdId, rem.kid_id, {
        title: `⏰ ${rem.title || "Reminder"} (${rem.parent_name})`,
        body: rem.message.slice(0, 140),
        url: "/kid",
        tag: `kid-reminder-${rem.id}`,
      }).catch(() => undefined)
    )
  );

  return claimed;
}
