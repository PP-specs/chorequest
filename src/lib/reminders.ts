import type { DbExecutor } from "@/db";
import type { KidReminder, OverdueParentReviewSummary } from "@/db/types";
import {
  claimDueRemindersForPush,
  claimOverdueParentReviewItems,
} from "@/lib/economy";
import { sendPushToKid, sendPushToParents } from "@/lib/push";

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

/**
 * Checks for quest check-ins, bonus requests, quest ideas, and reward ideas
 * left unreviewed for 5+ hours, atomically marks them reminded, and sends a
 * single batched push notification to parents listing every pending item.
 */
export async function dispatchOverdueParentReminders(
  db: DbExecutor,
  householdId: number,
  now: Date = new Date()
): Promise<OverdueParentReviewSummary> {
  const claimed = await claimOverdueParentReviewItems(db, householdId, now);
  if (claimed.total === 0) return claimed;

  await sendPushToParents(db, householdId, {
    title: `⏰ ${claimed.total} ${claimed.total === 1 ? "item" : "items"} waiting 5h+ for review`,
    body: claimed.summaryText.slice(0, 220),
    url: "/parent?tab=queue",
    tag: "parent-overdue-review",
  }).catch(() => undefined);

  return claimed;
}
