import type { QuestCadence } from "@/db/types";

export function getLocalDateKey(timezone: string, date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  }
}

export function getIsoWeekKey(localDateKey: string): string {
  const [y, m, d] = localDateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function getPeriodKey(
  cadence: QuestCadence,
  timezone: string,
  date: Date = new Date()
): string {
  if (cadence === "ONE_TIME") return "ONCE";
  const dayKey = getLocalDateKey(timezone, date);
  if (cadence === "DAILY") return dayKey;
  return getIsoWeekKey(dayKey);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(utc.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function computeStreak(completedDateKeys: string[], todayKey: string): number {
  const set = new Set(completedDateKeys.filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)));
  if (set.size === 0) return 0;

  let cursor = set.has(todayKey) ? todayKey : shiftDateKey(todayKey, -1);
  if (!set.has(cursor)) return 0;

  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = shiftDateKey(cursor, -1);
  }
  return streak;
}
