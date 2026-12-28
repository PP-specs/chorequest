import type {
  CreditGoalPeriod,
  QuestCadence,
  ReminderRepeatRule,
} from "@/db/types";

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

export function expandDateRangesToKeys(
  ranges: { start_day_key: string; end_day_key: string }[],
  upToDayKey?: string,
  maxDaysPerRange: number = 180
): string[] {
  const result = new Set<string>();
  for (const r of ranges) {
    if (!isValidDateKey(r.start_day_key) || !isValidDateKey(r.end_day_key)) {
      continue;
    }
    if (r.end_day_key < r.start_day_key) continue;
    const effectiveEnd =
      upToDayKey && isValidDateKey(upToDayKey) && upToDayKey < r.end_day_key
        ? upToDayKey
        : r.end_day_key;
    if (effectiveEnd < r.start_day_key) continue;

    let cursor = r.start_day_key;
    let count = 0;
    while (cursor <= effectiveEnd && count < maxDaysPerRange) {
      result.add(cursor);
      cursor = shiftDateKey(cursor, 1);
      count += 1;
    }
  }
  return Array.from(result);
}

export function computeStreak(
  completedDateKeys: string[],
  todayKey: string,
  frozenDateKeys: string[] = []
): number {
  const completed = new Set(
    completedDateKeys.filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
  );
  if (completed.size === 0) return 0;

  const frozen = new Set(
    frozenDateKeys.filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
  );

  // If today is completed or frozen, start walking backward from today.
  // Otherwise give today grace (walk backward from yesterday).
  let cursor =
    completed.has(todayKey) || frozen.has(todayKey)
      ? todayKey
      : shiftDateKey(todayKey, -1);

  if (!completed.has(cursor) && !frozen.has(cursor)) return 0;

  let streak = 0;
  let steps = 0;
  while (steps < 3650) {
    if (completed.has(cursor)) {
      streak += 1;
    } else if (!frozen.has(cursor)) {
      break;
    }
    cursor = shiftDateKey(cursor, -1);
    steps += 1;
  }
  return streak;
}

export function isValidClockHHMM(value: string): boolean {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.trim());
}

/**
 * Returns local 24-hour clock `"HH:MM"` in `timezone`.
 */
export function getLocalClockHHMM(
  timezone: string,
  date: Date = new Date()
): string {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    let hh = parts.find((p) => p.type === "hour")?.value ?? "00";
    const mm = parts.find((p) => p.type === "minute")?.value ?? "00";
    if (hh === "24") hh = "00";
    return `${hh.padStart(2, "0")}:${mm.padStart(2, "0")}`;
  } catch {
    return `${String(date.getUTCHours()).padStart(2, "0")}:${String(
      date.getUTCMinutes()
    ).padStart(2, "0")}`;
  }
}

/**
 * Returns local weekday `0..6` (Sunday = 0, Monday = 1, ..., Saturday = 6).
 */
export function getLocalWeekday(
  timezone: string,
  date: Date = new Date()
): number {
  const key = getLocalDateKey(timezone, date);
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isBeforeLocalCutoff(
  timezone: string,
  date: Date,
  cutoffHHMM: string | null | undefined
): boolean {
  if (!cutoffHHMM || !isValidClockHHMM(cutoffHHMM)) return false;
  return getLocalClockHHMM(timezone, date) <= cutoffHHMM.trim();
}

/**
 * Converts a local `(YYYY-MM-DD, HH:MM)` pair in `timezone` into a UTC `Date`.
 */
export function zonedDateTimeToDate(
  timezone: string,
  dateKey: string,
  timeHHMM: string
): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  const [hh, mm] = timeHHMM.split(":").map(Number);
  let guessMs = Date.UTC(y, m - 1, d, hh, mm, 0);

  for (let pass = 0; pass < 2; pass++) {
    const guessDate = new Date(guessMs);
    const localKey = getLocalDateKey(timezone, guessDate);
    const localClock = getLocalClockHHMM(timezone, guessDate);
    const [ly, lm, ld] = localKey.split("-").map(Number);
    const [lhh, lmm] = localClock.split(":").map(Number);
    const localAsUtc = Date.UTC(ly, lm - 1, ld, lhh, lmm, 0);
    const desiredAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0);
    const diff = desiredAsUtc - localAsUtc;
    if (diff === 0) break;
    guessMs += diff;
  }

  return new Date(guessMs);
}

export function normalizeRepeatDays(raw: string | number[]): string {
  const items = Array.isArray(raw)
    ? raw.map(Number)
    : String(raw)
        .split(",")
        .map((s) => Number(s.trim()));
  const unique = Array.from(
    new Set(items.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))
  ).sort((a, b) => a - b);
  return unique.join(",");
}

export function matchesRepeatWeekday(
  weekday: number,
  repeatRule: ReminderRepeatRule,
  repeatDays: string
): boolean {
  if (repeatRule === "DAILY") return true;
  if (repeatRule === "WEEKDAYS") return weekday >= 1 && weekday <= 5;
  if (repeatRule === "WEEKENDS") return weekday === 0 || weekday === 6;
  if (repeatRule === "CUSTOM") {
    const allowed = normalizeRepeatDays(repeatDays)
      .split(",")
      .filter(Boolean)
      .map(Number);
    return allowed.includes(weekday);
  }
  return false;
}

/**
 * Computes the next occurrence strictly after `afterDate` in `timezone` for a
 * repeating reminder, preserving local wall-clock time across DST shifts.
 */
export function computeNextRecurrence(input: {
  timezone: string;
  currentEventIso: string;
  repeatRule: ReminderRepeatRule;
  repeatDays: string;
  eventTimeHHMM?: string | null;
  leadMinutes: number;
  afterDate?: Date;
}): { eventAtIso: string; remindAtIso: string } | null {
  if (input.repeatRule === "NONE") return null;

  const afterDate = input.afterDate ?? new Date();
  const baseDate = new Date(Date.parse(input.currentEventIso) || afterDate.getTime());
  const clockHHMM =
    input.eventTimeHHMM && isValidClockHHMM(input.eventTimeHHMM)
      ? input.eventTimeHHMM
      : getLocalClockHHMM(input.timezone, baseDate);

  const startKey = getLocalDateKey(
    input.timezone,
    baseDate.getTime() > afterDate.getTime() ? baseDate : afterDate
  );

  for (let offset = 0; offset <= 14; offset++) {
    const candKey = shiftDateKey(startKey, offset);
    const [cy, cm, cd] = candKey.split("-").map(Number);
    const weekday = new Date(Date.UTC(cy, cm - 1, cd)).getUTCDay();
    if (!matchesRepeatWeekday(weekday, input.repeatRule, input.repeatDays)) {
      continue;
    }

    const candEvent = zonedDateTimeToDate(input.timezone, candKey, clockHHMM);
    const candRemind = new Date(candEvent.getTime() - input.leadMinutes * 60_000);
    if (
      candEvent.getTime() > baseDate.getTime() + 60_000 &&
      candRemind.getTime() > afterDate.getTime()
    ) {
      return {
        eventAtIso: candEvent.toISOString(),
        remindAtIso: candRemind.toISOString(),
      };
    }
  }

  return null;
}

export function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function diffDateKeysDays(startKey: string, endKey: string): number {
  const [sy, sm, sd] = startKey.split("-").map(Number);
  const [ey, em, ed] = endKey.split("-").map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.round((endMs - startMs) / 86_400_000);
}

export function getCreditGoalDateRange(
  periodType: CreditGoalPeriod,
  timezone: string,
  now: Date = new Date(),
  customStart?: string | null,
  customEnd?: string | null
): { startDayKey: string; endDayKey: string; daysRemaining: number } {
  const todayKey = getLocalDateKey(timezone, now);
  let startDayKey = todayKey;
  let endDayKey = todayKey;

  if (periodType === "WEEKLY") {
    const [y, m, d] = todayKey.split("-").map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const diffFromMonday = weekday === 0 ? -6 : 1 - weekday;
    startDayKey = shiftDateKey(todayKey, diffFromMonday);
    endDayKey = shiftDateKey(startDayKey, 6);
  } else if (periodType === "MONTHLY") {
    const [y, m] = todayKey.split("-").map(Number);
    const mm = String(m).padStart(2, "0");
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    startDayKey = `${y}-${mm}-01`;
    endDayKey = `${y}-${mm}-${String(lastDay).padStart(2, "0")}`;
  } else if (
    periodType === "CUSTOM" &&
    customStart &&
    customEnd &&
    isValidDateKey(customStart) &&
    isValidDateKey(customEnd)
  ) {
    startDayKey = customStart;
    endDayKey = customEnd;
  }

  const daysRemaining =
    todayKey <= endDayKey ? diffDateKeysDays(todayKey, endDayKey) + 1 : 0;

  return { startDayKey, endDayKey, daysRemaining };
}

/**
 * Returns local minutes since midnight (`0..1439`) in `timezone`.
 */
export function getLocalMinutesOfDay(
  timezone: string,
  date: Date = new Date()
): number {
  const hhmm = getLocalClockHHMM(timezone, date);
  const [hh, mm] = hhmm.split(":").map(Number);
  return ((hh % 24) * 60 + mm + 1440) % 1440;
}

/**
 * Formats minutes since midnight (`0..1439`) as 24h `"HH:MM"`.
 */
export function minutesToClockHHMM(minutes: number): string {
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hh = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

/**
 * Formats minutes since midnight (`0..1439`) as compact 12h clock (e.g. `"8:15 AM"`).
 */
export function formatMinutesAsClock12h(minutes: number): string {
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const hh24 = Math.floor(wrapped / 60);
  const mm = wrapped % 60;
  const suffix = hh24 >= 12 ? "PM" : "AM";
  const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
  return `${hh12}:${String(mm).padStart(2, "0")} ${suffix}`;
}

/**
 * Computes the circular mean time of day (in minutes `0..1439`) so times near
 * midnight (e.g. 11:50 PM and 12:10 AM) average cleanly to 12:00 AM.
 */
export function computeCircularMeanMinutes(
  minutesList: number[]
): number | null {
  if (minutesList.length === 0) return null;
  if (minutesList.length === 1) {
    return ((Math.round(minutesList[0]) % 1440) + 1440) % 1440;
  }

  let sinSum = 0;
  let cosSum = 0;
  let linearSum = 0;
  for (const m of minutesList) {
    const wrapped = ((m % 1440) + 1440) % 1440;
    const rad = (wrapped / 1440) * 2 * Math.PI;
    sinSum += Math.sin(rad);
    cosSum += Math.cos(rad);
    linearSum += wrapped;
  }

  const magnitude = Math.hypot(sinSum, cosSum);
  if (magnitude < 1e-6) {
    return Math.round(linearSum / minutesList.length) % 1440;
  }

  let angle = Math.atan2(sinSum, cosSum);
  if (angle < 0) angle += 2 * Math.PI;
  return Math.round((angle / (2 * Math.PI)) * 1440) % 1440;
}

export function circularMinuteDistance(a: number, b: number): number {
  const diff = Math.abs(a - b) % 1440;
  return Math.min(diff, 1440 - diff);
}

export interface QuestTimeLogSample {
  groupKey: string;
  minutes: number;
}

export interface ComputedQuestTimeSlot {
  slot: number;
  sample_count: number;
  avg_minutes_of_day: number;
  avg_time_hhmm: string;
  avg_time_label: string;
  earliest_minutes: number;
  earliest_time_label: string;
  latest_minutes: number;
  latest_time_label: string;
}

function buildTimeSlot(slot: number, minsList: number[]): ComputedQuestTimeSlot {
  const avgMins = computeCircularMeanMinutes(minsList) ?? 0;
  const earliest = Math.min(...minsList);
  const latest = Math.max(...minsList);
  return {
    slot,
    sample_count: minsList.length,
    avg_minutes_of_day: avgMins,
    avg_time_hhmm: minutesToClockHHMM(avgMins),
    avg_time_label: formatMinutesAsClock12h(avgMins),
    earliest_minutes: earliest,
    earliest_time_label: formatMinutesAsClock12h(earliest),
    latest_minutes: latest,
    latest_time_label: formatMinutesAsClock12h(latest),
  };
}

/**
 * Computes average completion time(s) per slot for a quest.
 *
 * - For `maxPerPeriod <= 1`, returns a single circular-mean slot.
 * - For `maxPerPeriod >= 2` (e.g. Brush Teeth 2x/day morning + night), separates
 *   the 1st, 2nd, ... completions within each `(kid, period)` group so opposite
 *   times of day do not cancel out into a bogus afternoon midpoint.
 * - Single-log days (e.g. today before the 2nd completion is logged) are
 *   assigned to the closest seeded slot.
 */
export function computeQuestTimeSlots(
  samples: QuestTimeLogSample[],
  maxPerPeriod: number
): ComputedQuestTimeSlot[] {
  if (samples.length === 0) return [];

  const targetSlots = Math.max(1, Math.trunc(maxPerPeriod) || 1);
  if (targetSlots === 1 || samples.length === 1) {
    return [buildTimeSlot(1, samples.map((s) => s.minutes))];
  }

  const byGroup = new Map<string, number[]>();
  for (const s of samples) {
    const wrapped = ((Math.round(s.minutes) % 1440) + 1440) % 1440;
    const list = byGroup.get(s.groupKey);
    if (list) list.push(wrapped);
    else byGroup.set(s.groupKey, [wrapped]);
  }

  const fullGroups: number[][] = [];
  const partialGroups: number[][] = [];
  for (const mins of byGroup.values()) {
    const sorted = [...mins].sort((a, b) => a - b);
    if (sorted.length >= 2) fullGroups.push(sorted);
    else partialGroups.push(sorted);
  }

  const slotBuckets: number[][] = [];

  if (fullGroups.length > 0) {
    // Seed buckets from multi-completion periods (earliest = 1st, next = 2nd, ...)
    const maxObserved = Math.min(
      targetSlots,
      Math.max(...fullGroups.map((g) => g.length))
    );
    for (let i = 0; i < maxObserved; i++) slotBuckets.push([]);

    for (const group of fullGroups) {
      for (let i = 0; i < group.length; i++) {
        const idx =
          group.length <= maxObserved
            ? i
            : Math.min(
                maxObserved - 1,
                Math.floor((i * maxObserved) / group.length)
              );
        slotBuckets[idx].push(group[i]);
      }
    }

    // Assign single-completion periods to whichever seeded slot is closest
    const seeds = slotBuckets.map((b) => computeCircularMeanMinutes(b) ?? 0);
    for (const group of partialGroups) {
      const m = group[0];
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < seeds.length; i++) {
        const d = circularMinuteDistance(m, seeds[i]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      slotBuckets[bestIdx].push(m);
    }
  } else {
    // No multi-log period yet: check if single logs span two distinct parts of the day
    const allMins = samples.map((s) => ((Math.round(s.minutes) % 1440) + 1440) % 1440);
    const overallMean = computeCircularMeanMinutes(allMins) ?? 0;
    const maxSpread = Math.max(
      ...allMins.map((m) => circularMinuteDistance(m, overallMean))
    );

    if (maxSpread < 240) {
      return [buildTimeSlot(1, allMins)];
    }

    // Two-cluster split using the two farthest points as initial seeds
    let seedA = allMins[0];
    let seedB = allMins[0];
    let farthest = -1;
    for (let i = 0; i < allMins.length; i++) {
      for (let j = i + 1; j < allMins.length; j++) {
        const d = circularMinuteDistance(allMins[i], allMins[j]);
        if (d > farthest) {
          farthest = d;
          seedA = allMins[i];
          seedB = allMins[j];
        }
      }
    }

    const bucketA: number[] = [];
    const bucketB: number[] = [];
    for (const m of allMins) {
      if (circularMinuteDistance(m, seedA) <= circularMinuteDistance(m, seedB)) {
        bucketA.push(m);
      } else {
        bucketB.push(m);
      }
    }
    if (bucketA.length > 0) slotBuckets.push(bucketA);
    if (bucketB.length > 0) slotBuckets.push(bucketB);
  }

  // Build final slots sorted chronologically (morning -> night)
  const nonEmpty = slotBuckets
    .filter((b) => b.length > 0)
    .map((b) => buildTimeSlot(1, b))
    .sort((a, b) => a.avg_minutes_of_day - b.avg_minutes_of_day);

  return nonEmpty.map((s, idx) => ({ ...s, slot: idx + 1 }));
}
