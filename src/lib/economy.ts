import crypto from "node:crypto";
import { withTransaction, type DbExecutor } from "@/db";
import type {
  BonusRequest,
  CreditGoalEtaStatus,
  CreditGoalPeriod,
  EarningsBucket,
  EarningsStatsResponse,
  FamilyMessage,
  FamilyWeeklyDigest,
  HeatmapDayCell,
  HeatmapDayChore,
  Household,
  KidActivityInsights,
  KidCreditGoal,
  KidCreditGoalWithProgress,
  KidReminder,
  KidWallet,
  KidWeeklyDigest,
  LedgerEntry,
  MessageChannelType,
  MessageReactionSummary,
  OverdueParentReviewItem,
  OverdueParentReviewSummary,
  Profile,
  PublicProfile,
  Quest,
  QuestAvgTimeStat,
  QuestCadence,
  QuestCategory,
  QuestLog,
  QuestRequest,
  QuestScope,
  QuestWithProgress,
  Redemption,
  ReminderRepeatRule,
  Reward,
  RewardRequest,
  StatsRange,
  StreakPause,
  StreakPauseReason,
  UnreadMessageSummary,
  VerificationMode,
} from "@/db/types";
import {
  computeRoundUpToWholeMajor,
  creditsToMoneyMinor,
} from "@/lib/currency";
import {
  computeNextRecurrence,
  computeQuestTimeSlots,
  computeStreak,
  diffDateKeysDays,
  expandDateRangesToKeys,
  formatMinutesAsClock12h,
  getCreditGoalDateRange,
  getLocalClockHHMM,
  getLocalDateKey,
  getLocalMinutesOfDay,
  getPeriodKey,
  isBeforeLocalCutoff,
  isValidClockHHMM,
  isValidDateKey,
  normalizeRepeatDays,
  shiftDateKey,
  zonedDateTimeToDate,
  type QuestTimeLogSample,
} from "@/lib/time";

export class EconomyError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function parseEarlyBirdConfig(
  cutoffRaw: unknown,
  bonusRaw: unknown
): { early_bird_cutoff: string | null; early_bird_bonus: number } {
  const cutoffStr = typeof cutoffRaw === "string" ? cutoffRaw.trim() : "";
  const bonusNum =
    bonusRaw === undefined || bonusRaw === null || bonusRaw === ""
      ? 0
      : Math.trunc(Number(bonusRaw));

  if (!cutoffStr && bonusNum <= 0) {
    return { early_bird_cutoff: null, early_bird_bonus: 0 };
  }
  if (!cutoffStr && bonusNum > 0) {
    throw new EconomyError(
      "Choose an Early Bird cutoff time when setting an Early Bird bonus",
      400
    );
  }
  if (!isValidClockHHMM(cutoffStr)) {
    throw new EconomyError("Early Bird cutoff time must be in HH:MM format", 400);
  }
  if (!Number.isInteger(bonusNum) || bonusNum <= 0 || bonusNum > 500) {
    throw new EconomyError(
      "Early Bird bonus must be between 1 and 500 credits",
      400
    );
  }
  return { early_bird_cutoff: cutoffStr, early_bird_bonus: bonusNum };
}

export function toPublicProfile(p: Profile): PublicProfile {
  return {
    id: p.id,
    household_id: p.household_id,
    name: p.name,
    role: p.role,
    avatar_emoji: p.avatar_emoji,
    color_theme: p.color_theme,
    particle_theme: p.particle_theme ?? null,
    bank_skin: p.bank_skin || "none",
    bank_motion: p.bank_motion || "none",
    bank_glow: p.bank_glow || "none",
    pinned_reward_id: p.pinned_reward_id ?? null,
    full_safe_locked: p.full_safe_locked ? 1 : 0,
    has_pin: p.role === "PARENT",
    bonus_muted_until: p.bonus_muted_until ?? null,
  };
}

export async function getHousehold(db: DbExecutor): Promise<Household | null> {
  const row = await db.get<Household>(
    "SELECT * FROM households ORDER BY id ASC LIMIT 1"
  );
  return row ?? null;
}

export async function getHouseholdById(
  db: DbExecutor,
  householdId: number
): Promise<Household | null> {
  const row = await db.get<Household>(
    "SELECT * FROM households WHERE id = ?",
    householdId
  );
  return row ?? null;
}

export async function getHouseholdByCode(
  db: DbExecutor,
  familyCode: string
): Promise<Household | null> {
  const row = await db.get<Household>(
    "SELECT * FROM households WHERE family_code = ?",
    familyCode
  );
  return row ?? null;
}

export async function getProfiles(
  db: DbExecutor,
  householdId: number
): Promise<Profile[]> {
  return db.all<Profile>(
    "SELECT * FROM profiles WHERE household_id = ? ORDER BY role ASC, id ASC",
    householdId
  );
}

export async function getProfileById(
  db: DbExecutor,
  householdId: number,
  profileId: number
): Promise<Profile | null> {
  const row = await db.get<Profile>(
    "SELECT * FROM profiles WHERE id = ? AND household_id = ?",
    profileId,
    householdId
  );
  return row ?? null;
}

export async function getKidWallet(
  db: DbExecutor,
  kidId: number,
  household: Household,
  now: Date = new Date()
): Promise<KidWallet> {
  const [totalsRow, lockRow] = await Promise.all([
    db.get<{
      available_credits: number;
      escrow_credits: number;
      lifetime_earned: number;
    }>(
      `SELECT
        COALESCE(SUM(available_delta), 0) AS available_credits,
        COALESCE(SUM(escrow_delta), 0) AS escrow_credits,
        COALESCE(SUM(CASE WHEN entry_type IN ('EARN', 'REVOKE') OR (entry_type = 'MANUAL_ADJUST' AND available_delta > 0) THEN available_delta ELSE 0 END), 0) AS lifetime_earned
      FROM credit_ledger
      WHERE kid_id = ? AND household_id = ?`,
      kidId,
      household.id
    ),
    db.get<{ locked_credits: number; full_safe_locked: number }>(
      "SELECT COALESCE(locked_credits, 0) AS locked_credits, COALESCE(full_safe_locked, 0) AS full_safe_locked FROM profiles WHERE id = ? AND household_id = ?",
      kidId,
      household.id
    ),
  ]);

  const totals = totalsRow ?? {
    available_credits: 0,
    escrow_credits: 0,
    lifetime_earned: 0,
  };

  const [dailyRows, pauseRows] = await Promise.all([
    db.all<{ period_key: string }>(
      `SELECT DISTINCT ql.period_key
       FROM quest_logs ql
       JOIN quests q ON q.id = ql.quest_id
       WHERE ql.kid_id = ?
         AND ql.household_id = ?
         AND ql.status = 'CREDITED'
         AND q.cadence = 'DAILY'`,
      kidId,
      household.id
    ),
    db.all<{ start_day_key: string; end_day_key: string }>(
      `SELECT start_day_key, end_day_key
       FROM streak_pauses
       WHERE kid_id = ? AND household_id = ?`,
      kidId,
      household.id
    ),
  ]);

  const todayKey = getLocalDateKey(household.timezone, now);
  const frozenKeys = expandDateRangesToKeys(pauseRows, todayKey);
  const is_streak_frozen = pauseRows.some(
    (p) => p.start_day_key <= todayKey && todayKey <= p.end_day_key
  );
  const streak_days = computeStreak(
    dailyRows.map((r) => r.period_key),
    todayKey,
    frozenKeys
  );

  // Today's completion activity (credited & pending) across all quests so streak widgets stay accurate
  const todayStartSql = zonedDateTimeToDate(household.timezone, todayKey, "00:00")
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
  const tomorrowStartSql = zonedDateTimeToDate(
    household.timezone,
    shiftDateKey(todayKey, 1),
    "00:00"
  )
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");

  const [todayLogRows, activeDailyQuests] = await Promise.all([
    db.all<{
      quest_id: number;
      status: string;
      period_key: string;
      cadence: string;
    }>(
      `SELECT ql.quest_id, ql.status, ql.period_key, q.cadence
       FROM quest_logs ql
       JOIN quests q ON q.id = ql.quest_id
       WHERE ql.kid_id = ?
         AND ql.household_id = ?
         AND ql.status IN ('CREDITED', 'PENDING_APPROVAL')
         AND substr(replace(COALESCE(ql.completed_at, ql.logged_at), 'T', ' '), 1, 19) >= ?
         AND substr(replace(COALESCE(ql.completed_at, ql.logged_at), 'T', ' '), 1, 19) < ?`,
      kidId,
      household.id,
      todayStartSql,
      tomorrowStartSql
    ),
    db.all<{ id: number; max_per_period: number }>(
      `SELECT id, max_per_period
       FROM quests
       WHERE household_id = ?
         AND is_active = 1
         AND cadence = 'DAILY'
         AND (assigned_kid_id IS NULL OR assigned_kid_id = ?)`,
      household.id,
      kidId
    ),
  ]);

  let today_completed_count = 0;
  let today_pending_count = 0;
  const creditedDailyCounts = new Map<number, number>();
  for (const row of todayLogRows) {
    if (row.status === "CREDITED") {
      today_completed_count += 1;
      if (row.cadence === "DAILY") {
        creditedDailyCounts.set(
          row.quest_id,
          (creditedDailyCounts.get(row.quest_id) ?? 0) + 1
        );
      }
    } else if (row.status === "PENDING_APPROVAL") {
      today_pending_count += 1;
    }
  }
  const today_daily_all_done =
    activeDailyQuests.length > 0 &&
    activeDailyQuests.every(
      (q) => (creditedDailyCounts.get(q.id) ?? 0) >= q.max_per_period
    );

  const saved_credits = totals.available_credits;
  const full_safe_locked = Boolean(lockRow?.full_safe_locked);
  const locked_credits =
    saved_credits > 0
      ? full_safe_locked
        ? saved_credits
        : Math.min(saved_credits, Math.max(0, lockRow?.locked_credits ?? 0))
      : 0;
  const spendable_credits = saved_credits - locked_credits;

  return {
    kid_id: kidId,
    available_credits: spendable_credits,
    locked_credits,
    full_safe_locked,
    saved_credits,
    escrow_credits: totals.escrow_credits,
    lifetime_earned: Math.max(0, totals.lifetime_earned),
    available_money_minor: creditsToMoneyMinor(
      Math.max(0, spendable_credits),
      household.rate_credits,
      household.rate_money_minor
    ),
    saved_money_minor: creditsToMoneyMinor(
      Math.max(0, saved_credits),
      household.rate_credits,
      household.rate_money_minor
    ),
    escrow_money_minor: creditsToMoneyMinor(
      Math.max(0, totals.escrow_credits),
      household.rate_credits,
      household.rate_money_minor
    ),
    streak_days,
    is_streak_frozen,
    today_completed_count,
    today_pending_count,
    today_daily_all_done,
  };
}

/**
 * Whenever credits are added to a kid's balance, check the kid's TOTAL credit
 * balance and, if its converted currency value has a decimal fraction, round
 * UP to the next whole rupee/currency unit by adding the required whole credits.
 */
async function applyRoundUpToWholeMajor(
  tx: DbExecutor,
  household: Household,
  kidId: number,
  effectiveCreatedAt?: string | Date | null
): Promise<number> {
  const row = await tx.get<{ total: number }>(
    `SELECT COALESCE(SUM(available_delta), 0) AS total
     FROM credit_ledger
     WHERE kid_id = ? AND household_id = ?`,
    kidId,
    household.id
  );
  const total = row?.total ?? 0;
  const result = computeRoundUpToWholeMajor(
    total,
    household.rate_credits,
    household.rate_money_minor
  );
  if (result.bonusCredits <= 0) return 0;

  const createdAtSql = effectiveCreatedAt
    ? typeof effectiveCreatedAt === "string"
      ? toSqlUtcDateTime(new Date(parseSqlUtcMs(effectiveCreatedAt)))
      : toSqlUtcDateTime(effectiveCreatedAt)
    : null;

  if (createdAtSql) {
    await tx.run(
      `INSERT INTO credit_ledger (
         household_id, kid_id, entry_type, available_delta, escrow_delta,
         reference_type, reference_id, description, created_at
       ) VALUES (?, ?, 'EARN', ?, 0, 'ROUND_UP', ?, ?, ?)`,
      household.id,
      kidId,
      result.bonusCredits,
      result.roundedCredits,
      `⬆️ Rounded up to ${household.currency_symbol}${result.targetMajor} (+${result.bonusCredits} cr)`,
      createdAtSql
    );
  } else {
    await tx.run(
      `INSERT INTO credit_ledger (
         household_id, kid_id, entry_type, available_delta, escrow_delta,
         reference_type, reference_id, description
       ) VALUES (?, ?, 'EARN', ?, 0, 'ROUND_UP', ?, ?)`,
      household.id,
      kidId,
      result.bonusCredits,
      result.roundedCredits,
      `⬆️ Rounded up to ${household.currency_symbol}${result.targetMajor} (+${result.bonusCredits} cr)`
    );
  }
  return result.bonusCredits;
}

/**
 * Ensures an existing kid balance (e.g. before the round-up rule shipped, or
 * right after a household rate change) is rounded up to the next whole rupee
 * without looping infinitely on indivisible conversion rates.
 */
export async function ensureBalanceRoundedUp(
  db: DbExecutor,
  household: Household,
  kidId: number,
  options?: { force?: boolean }
): Promise<number> {
  return withTransaction(db, async (tx) => {
    if (!options?.force) {
      const lastEntry = await tx.get<{ reference_type: string | null }>(
        `SELECT reference_type
         FROM credit_ledger
         WHERE kid_id = ? AND household_id = ? AND available_delta != 0
         ORDER BY id DESC
         LIMIT 1`,
        kidId,
        household.id
      );
      if (lastEntry?.reference_type === "ROUND_UP") {
        return 0;
      }
    }
    return applyRoundUpToWholeMajor(tx, household, kidId);
  });
}

/**
 * Automatically grants `min(streak_days, 30)` free credits once per local day
 * when a kid has an active daily streak (`streak_days >= 1`).
 * Paused while the kid is inside an active Sick Day / Vacation streak freeze.
 */
export async function awardDailyStreakBonusIfEligible(
  db: DbExecutor,
  household: Household,
  kidId: number,
  now: Date = new Date()
): Promise<{ credits: number; streakDays: number; dayKey: string } | null> {
  const wallet = await getKidWallet(db, kidId, household, now);
  if (wallet.streak_days <= 0 || wallet.is_streak_frozen) return null;

  const dayKey = getLocalDateKey(household.timezone, now);
  const bonusCredits = Math.min(wallet.streak_days, 30);

  return withTransaction(db, async (tx) => {
    const claim = await tx.run(
      `INSERT OR IGNORE INTO streak_bonus_claims
        (kid_id, household_id, day_key, streak_days, credits_awarded)
       VALUES (?, ?, ?, ?, ?)`,
      kidId,
      household.id,
      dayKey,
      wallet.streak_days,
      bonusCredits
    );
    if (claim.rowsAffected !== 1) return null;

    await tx.run(
      `INSERT INTO credit_ledger (
         household_id, kid_id, entry_type, available_delta, escrow_delta,
         reference_type, reference_id, description, created_at
       ) VALUES (?, ?, 'EARN', ?, 0, 'STREAK_BONUS', ?, ?, ?)`,
      household.id,
      kidId,
      bonusCredits,
      wallet.streak_days,
      `🔥 Free ${wallet.streak_days}-day streak bonus (+${bonusCredits} cr)`,
      toSqlUtcDateTime(now)
    );

    await applyRoundUpToWholeMajor(tx, household, kidId, now);

    return {
      credits: bonusCredits,
      streakDays: wallet.streak_days,
      dayKey,
    };
  });
}

export const INVESTMENT_BONUS_RATE_PERCENT = 2;
export const DEFAULT_INVESTMENT_BONUS_BPS = 200;
export const DEFAULT_INVESTMENT_BONUS_INTERVAL_DAYS = 1;

/**
 * Formats basis points as a clean percent number/string (`200` -> `2`, `150` -> `1.5`).
 */
export function bpsToPercentNumber(bps: number): number {
  return Math.round(bps) / 100;
}

/**
 * Exact rounded-up investment bonus based on total positive savings
 * (`spendable + locked` credits) and rate in basis points (`200` = `2%`).
 * Uses integer math to avoid floating-point drift.
 */
export function computeDailyInvestmentBonus(
  savedCredits: number,
  bps: number = DEFAULT_INVESTMENT_BONUS_BPS
): number {
  const safe = Math.trunc(savedCredits);
  const safeBps = Math.trunc(bps);
  if (!Number.isFinite(safe) || safe <= 0) return 0;
  if (!Number.isFinite(safeBps) || safeBps <= 0) return 0;
  return Math.floor((safe * safeBps + 9999) / 10000);
}

/**
 * Automatically awards the parent-approved investment bonus on a kid's total
 * savings when `household.investment_bonus_enabled` is active and at least
 * `household.investment_bonus_interval_days` local calendar days have elapsed
 * since the kid's last payout. Runs atomically via `investment_bonus_claims`.
 */
export async function awardDailyInvestmentBonusIfEligible(
  db: DbExecutor,
  household: Household,
  kidId: number,
  now: Date = new Date()
): Promise<{
  credits: number;
  baseSavings: number;
  dayKey: string;
  percent: number;
  intervalDays: number;
} | null> {
  if (!household.investment_bonus_enabled) return null;

  const bps = Math.trunc(
    household.investment_bonus_bps ?? DEFAULT_INVESTMENT_BONUS_BPS
  );
  const intervalDays = Math.max(
    1,
    Math.trunc(
      household.investment_bonus_interval_days ??
        DEFAULT_INVESTMENT_BONUS_INTERVAL_DAYS
    )
  );
  if (bps <= 0) return null;

  const percent = bpsToPercentNumber(bps);
  const dayKey = getLocalDateKey(household.timezone, now);

  return withTransaction(db, async (tx) => {
    const lastClaim = await tx.get<{ day_key: string }>(
      `SELECT day_key
       FROM investment_bonus_claims
       WHERE kid_id = ?
       ORDER BY day_key DESC
       LIMIT 1`,
      kidId
    );
    if (lastClaim) {
      if (lastClaim.day_key >= dayKey) return null;
      const elapsedDays = diffDateKeysDays(lastClaim.day_key, dayKey);
      if (elapsedDays < intervalDays) return null;
    }

    const totalsRow = await tx.get<{ saved_credits: number }>(
      `SELECT COALESCE(SUM(available_delta), 0) AS saved_credits
       FROM credit_ledger
       WHERE kid_id = ? AND household_id = ?`,
      kidId,
      household.id
    );
    const baseSavings = Math.trunc(totalsRow?.saved_credits ?? 0);
    const bonusCredits = computeDailyInvestmentBonus(baseSavings, bps);
    if (bonusCredits <= 0) return null;

    const claim = await tx.run(
      `INSERT OR IGNORE INTO investment_bonus_claims
        (kid_id, household_id, day_key, base_savings_credits, credits_awarded)
       VALUES (?, ?, ?, ?, ?)`,
      kidId,
      household.id,
      dayKey,
      baseSavings,
      bonusCredits
    );
    if (claim.rowsAffected !== 1) return null;

    const intervalLabel =
      intervalDays === 1 ? "daily" : `every ${intervalDays} days`;
    await tx.run(
      `INSERT INTO credit_ledger (
         household_id, kid_id, entry_type, available_delta, escrow_delta,
         reference_type, reference_id, description, created_at
       ) VALUES (?, ?, 'EARN', ?, 0, 'INVESTMENT_BONUS', ?, ?, ?)`,
      household.id,
      kidId,
      bonusCredits,
      baseSavings,
      `📈 Investment bonus (${percent}% ${intervalLabel}) on ${baseSavings} cr savings (+${bonusCredits} cr)`,
      toSqlUtcDateTime(now)
    );

    await applyRoundUpToWholeMajor(tx, household, kidId, now);

    return {
      credits: bonusCredits,
      baseSavings,
      dayKey,
      percent,
      intervalDays,
    };
  });
}

/**
 * Locks a portion of unlocked spendable credits inside the kid's account, or
 * unlocks all locked credits (triggered client-side after 5 taps on the lock icon).
 */
export async function updateLockedSavings(
  db: DbExecutor,
  household: Household,
  kidId: number,
  action: "LOCK" | "LOCK_FULL" | "UNLOCK",
  amount?: number
): Promise<KidWallet> {
  return withTransaction(db, async (tx) => {
    const kid = await getProfileById(tx, household.id, kidId);
    if (!kid || kid.role !== "KID") {
      throw new EconomyError("Kid profile not found", 404);
    }

    if (action === "UNLOCK") {
      await tx.run(
        "UPDATE profiles SET locked_credits = 0, full_safe_locked = 0 WHERE id = ? AND household_id = ?",
        kidId,
        household.id
      );
    } else if (action === "LOCK_FULL") {
      const currentWallet = await getKidWallet(tx, kidId, household);
      await tx.run(
        "UPDATE profiles SET full_safe_locked = 1, locked_credits = ? WHERE id = ? AND household_id = ?",
        Math.max(0, currentWallet.saved_credits),
        kidId,
        household.id
      );
    } else {
      const lockAmt = Math.trunc(Number(amount));
      if (!Number.isFinite(lockAmt) || lockAmt <= 0) {
        throw new EconomyError("Enter a positive credit amount to lock", 400);
      }
      const currentWallet = await getKidWallet(tx, kidId, household);
      if (currentWallet.full_safe_locked) {
        throw new EconomyError(
          "Full safe lock is active — all credits are already locked",
          400
        );
      }
      if (lockAmt > currentWallet.available_credits) {
        throw new EconomyError(
          `You only have ${currentWallet.available_credits} unlocked spendable credits available`,
          400
        );
      }
      await tx.run(
        "UPDATE profiles SET locked_credits = ? WHERE id = ? AND household_id = ?",
        currentWallet.locked_credits + lockAmt,
        kidId,
        household.id
      );
    }

    return getKidWallet(tx, kidId, household);
  });
}

export async function getQuestsForKid(
  db: DbExecutor,
  household: Household,
  kidId: number,
  now: Date = new Date()
): Promise<QuestWithProgress[]> {
  const quests = await db.all<Quest>(
    `SELECT * FROM quests
     WHERE household_id = ? AND is_active = 1
       AND (assigned_kid_id IS NULL OR assigned_kid_id = ?)
     ORDER BY category ASC, id ASC`,
    household.id,
    kidId
  );

  const logSql = `
    SELECT ql.kid_id, ql.status, p.name AS kid_name
    FROM quest_logs ql
    JOIN profiles p ON p.id = ql.kid_id
    WHERE ql.quest_id = ? AND ql.period_key = ? AND ql.status IN ('CREDITED', 'PENDING_APPROVAL', 'REVOKED')
    ORDER BY ql.id ASC
  `;

  const historyRows = await db.all<{
    quest_id: number;
    period_key: string;
    completed_at: string | null;
    logged_at: string;
  }>(
    `SELECT quest_id, period_key, completed_at, logged_at
     FROM quest_logs
     WHERE household_id = ? AND kid_id = ?
       AND status IN ('CREDITED', 'PENDING_APPROVAL')`,
    household.id,
    kidId
  );

  const historySamplesByQuest = new Map<number, QuestTimeLogSample[]>();
  for (const row of historyRows) {
    const ts = row.completed_at || row.logged_at;
    const mins = getLocalMinutesOfDay(
      household.timezone,
      new Date(parseSqlUtcMs(ts))
    );
    const sample: QuestTimeLogSample = {
      groupKey: `${kidId}:${row.period_key}`,
      minutes: mins,
    };
    const list = historySamplesByQuest.get(row.quest_id);
    if (list) {
      list.push(sample);
    } else {
      historySamplesByQuest.set(row.quest_id, [sample]);
    }
  }

  return Promise.all(
    quests.map(async (q) => {
      const period_key = getPeriodKey(q.cadence, household.timezone, now);
      const allLogs = await db.all<{
        kid_id: number;
        status: "CREDITED" | "PENDING_APPROVAL" | "REVOKED";
        kid_name: string;
      }>(logSql, q.id, period_key);

      const kidRevoked = allLogs.some(
        (l) => l.kid_id === kidId && l.status === "REVOKED"
      );

      const activeLogs = allLogs.filter((l) => l.status !== "REVOKED");
      const relevantLogs =
        q.scope === "HOUSEHOLD_SHARED"
          ? activeLogs
          : activeLogs.filter((l) => l.kid_id === kidId);

      const completed_count = relevantLogs.filter(
        (l) => l.status === "CREDITED"
      ).length;
      const pending_count = relevantLogs.filter(
        (l) => l.status === "PENDING_APPROVAL"
      ).length;
      const totalUsed = relevantLogs.length;

      const claimedByOther =
        q.scope === "HOUSEHOLD_SHARED"
          ? activeLogs.find((l) => l.kid_id !== kidId) ?? null
          : null;

      const can_complete = !kidRevoked && totalUsed < q.max_per_period;
      let blocked_reason: string | null = null;

      if (!can_complete) {
        if (kidRevoked) {
          blocked_reason =
            q.cadence === "DAILY"
              ? "Revoked for today"
              : "Revoked for this period";
        } else if (claimedByOther && totalUsed >= q.max_per_period) {
          blocked_reason = `Already done by ${claimedByOther.kid_name}`;
        } else if (
          pending_count > 0 &&
          completed_count + pending_count >= q.max_per_period
        ) {
          blocked_reason = "Waiting for parent approval";
        } else {
          blocked_reason =
            q.cadence === "DAILY"
              ? "Completed for today"
              : q.cadence === "WEEKLY"
                ? "Completed for this week"
                : "Already completed";
        }
      }

      const avgSlots = computeQuestTimeSlots(
        historySamplesByQuest.get(q.id) ?? [],
        q.max_per_period
      );
      const firstSlot = avgSlots[0] ?? null;
      const avgLabel =
        avgSlots.length === 0
          ? null
          : avgSlots.length === 1
            ? avgSlots[0].avg_time_label
            : avgSlots.map((s) => s.avg_time_label).join(" & ");

      return {
        ...q,
        period_key,
        completed_count,
        pending_count,
        shared_claimed_by_kid_id: claimedByOther ? claimedByOther.kid_id : null,
        shared_claimed_by_name: claimedByOther ? claimedByOther.kid_name : null,
        can_complete,
        blocked_reason,
        avg_minutes_of_day: firstSlot ? firstSlot.avg_minutes_of_day : null,
        avg_time_label: avgLabel,
        avg_time_slots: avgSlots,
      };
    })
  );
}

const DATA_IMAGE_RE =
  /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const MAX_CHECKIN_PHOTOS = 3;
const MAX_PHOTO_DATA_CHARS = 1_500_000;

const MAX_CHAT_PHOTOS = 2;

function sanitizeQuestPhotos(
  photos: string[] | undefined,
  maxCount = MAX_CHECKIN_PHOTOS
): string[] {
  if (!photos) return [];
  if (!Array.isArray(photos)) {
    throw new EconomyError("Photos must be an array of image data URLs", 400);
  }
  if (photos.length > maxCount) {
    throw new EconomyError(
      `You can attach up to ${maxCount} photo${maxCount === 1 ? "" : "s"}`,
      400
    );
  }
  const cleaned: string[] = [];
  for (const raw of photos) {
    if (typeof raw !== "string") {
      throw new EconomyError("Invalid photo format", 400);
    }
    const trimmed = raw.trim();
    if (!DATA_IMAGE_RE.test(trimmed)) {
      throw new EconomyError(
        "Unsupported photo format. Please upload JPG, PNG, WebP, or GIF images.",
        400
      );
    }
    if (trimmed.length > MAX_PHOTO_DATA_CHARS) {
      throw new EconomyError(
        "One of the photos is too large (max ~1 MB after compression)",
        400
      );
    }
    cleaned.push(trimmed);
  }
  return cleaned;
}

export async function logQuestCompletion(
  db: DbExecutor,
  household: Household,
  kidId: number,
  questId: number,
  note?: string,
  now: Date = new Date(),
  photos?: string[]
): Promise<{ log: QuestLog; wallet: KidWallet }> {
  return withTransaction(db, async (tx) => {
    const kid = await getProfileById(tx, household.id, kidId);
    if (!kid || kid.role !== "KID") {
      throw new EconomyError("Kid profile not found", 404);
    }

    const quest = await tx.get<Quest>(
      "SELECT * FROM quests WHERE id = ? AND household_id = ?",
      questId,
      household.id
    );

    if (!quest || quest.is_active !== 1) {
      throw new EconomyError("Quest not found or inactive", 404);
    }

    if (quest.assigned_kid_id !== null && quest.assigned_kid_id !== kidId) {
      throw new EconomyError("This quest is assigned to another sibling", 403);
    }

    const periodKey = getPeriodKey(quest.cadence, household.timezone, now);

    const revokedEntry = await tx.get<{ id: number }>(
      `SELECT id FROM quest_logs
       WHERE quest_id = ? AND kid_id = ? AND period_key = ? AND status = 'REVOKED'
       LIMIT 1`,
      quest.id,
      kidId,
      periodKey
    );

    if (revokedEntry) {
      throw new EconomyError(
        "This quest was revoked by your parent and cannot be completed again for this period",
        409
      );
    }

    const existingLogs =
      quest.scope === "HOUSEHOLD_SHARED"
        ? await tx.all<QuestLog & { kid_name: string }>(
            `SELECT ql.*, p.name AS kid_name
             FROM quest_logs ql
             JOIN profiles p ON p.id = ql.kid_id
             WHERE ql.quest_id = ? AND ql.period_key = ?
               AND ql.status IN ('CREDITED', 'PENDING_APPROVAL')`,
            quest.id,
            periodKey
          )
        : await tx.all<QuestLog & { kid_name: string }>(
            `SELECT ql.*, p.name AS kid_name
             FROM quest_logs ql
             JOIN profiles p ON p.id = ql.kid_id
             WHERE ql.quest_id = ? AND ql.kid_id = ? AND ql.period_key = ?
               AND ql.status IN ('CREDITED', 'PENDING_APPROVAL')`,
            quest.id,
            kidId,
            periodKey
          );

    if (existingLogs.length >= quest.max_per_period) {
      const other = existingLogs.find((l) => l.kid_id !== kidId);
      if (quest.scope === "HOUSEHOLD_SHARED" && other) {
        throw new EconomyError(
          `Already claimed by ${other.kid_name} for this period`,
          409
        );
      }
      throw new EconomyError(
        `Completion limit (${quest.max_per_period}) reached for this period`,
        409
      );
    }

    const trimmedNote = note?.trim() || null;
    if (trimmedNote && trimmedNote.length > 500) {
      throw new EconomyError(
        "Comment must be 500 characters or fewer",
        400
      );
    }

    const sanitizedPhotos = sanitizeQuestPhotos(photos);
    if (
      quest.verification_mode === "PARENT_APPROVAL" &&
      sanitizedPhotos.length === 0
    ) {
      throw new EconomyError(
        "At least one photo is required for parent check-in tasks",
        400
      );
    }

    const isAuto = quest.verification_mode === "AUTO_TRUST";
    const status = isAuto ? "CREDITED" : "PENDING_APPROVAL";
    const earlyBirdBonus =
      (quest.early_bird_bonus || 0) > 0 &&
      isBeforeLocalCutoff(household.timezone, now, quest.early_bird_cutoff)
        ? quest.early_bird_bonus
        : 0;
    const creditsAwarded = isAuto ? quest.credit_reward + earlyBirdBonus : 0;
    const completedIso = now.toISOString();

    const insertRes = await tx.run(
      `INSERT INTO quest_logs (
        household_id, quest_id, kid_id, period_key, status, credits_awarded, early_bird_awarded, note, photos_json, logged_at, completed_at, reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      household.id,
      quest.id,
      kidId,
      periodKey,
      status,
      creditsAwarded,
      earlyBirdBonus,
      trimmedNote,
      JSON.stringify(sanitizedPhotos),
      completedIso,
      completedIso,
      isAuto ? completedIso : null
    );

    const logId = insertRes.lastInsertRowid;

    if (isAuto) {
      await tx.run(
        `INSERT INTO credit_ledger (
          household_id, kid_id, entry_type, available_delta, escrow_delta,
          reference_type, reference_id, description, created_at
        ) VALUES (?, ?, 'EARN', ?, 0, 'QUEST_LOG', ?, ?, ?)`,
        household.id,
        kidId,
        creditsAwarded,
        logId,
        earlyBirdBonus > 0
          ? `Completed quest: ${quest.title} (🌅 +${earlyBirdBonus} Early Bird)`
          : `Completed quest: ${quest.title}`,
        toSqlUtcDateTime(now)
      );
      await applyRoundUpToWholeMajor(tx, household, kidId, completedIso);
    }

    const log = (await tx.get<QuestLog>(
      "SELECT * FROM quest_logs WHERE id = ?",
      logId
    ))!;
    const wallet = await getKidWallet(tx, kidId, household, now);

    return { log, wallet };
  });
}

export async function reviewQuestLog(
  db: DbExecutor,
  household: Household,
  logId: number,
  parentId: number,
  action: "APPROVE" | "REJECT" | "REVOKE",
  awardedCredits?: number,
  parentNote?: string
): Promise<QuestLog> {
  return withTransaction(db, async (tx) => {
    const parent = await getProfileById(tx, household.id, parentId);
    if (!parent || parent.role !== "PARENT") {
      throw new EconomyError("Parent authorization required", 403);
    }

    const log = await tx.get<QuestLog>(
      "SELECT * FROM quest_logs WHERE id = ? AND household_id = ?",
      logId,
      household.id
    );

    if (!log) {
      throw new EconomyError("Quest log not found", 404);
    }

    const quest = (await tx.get<Quest>(
      "SELECT * FROM quests WHERE id = ?",
      log.quest_id
    ))!;

    const nowIso = new Date().toISOString();

    if (action === "APPROVE") {
      if (log.status !== "PENDING_APPROVAL") {
        throw new EconomyError("Only pending quests can be approved", 409);
      }

      const earlyBirdExtra = log.early_bird_awarded || 0;
      const maxPossibleAward = quest.credit_reward + earlyBirdExtra;
      let finalAward = maxPossibleAward;
      if (awardedCredits !== undefined) {
        if (
          !Number.isInteger(awardedCredits) ||
          awardedCredits < 1 ||
          awardedCredits > maxPossibleAward
        ) {
          throw new EconomyError(
            `Reward must be between 1 and ${maxPossibleAward} credits`,
            400
          );
        }
        finalAward = awardedCredits;
      }

      const isPartial = finalAward < maxPossibleAward;

      await tx.run(
        `UPDATE quest_logs
         SET status = 'CREDITED', credits_awarded = ?, reviewed_at = ?, reviewed_by = ?
         WHERE id = ?`,
        finalAward,
        nowIso,
        parentId,
        log.id
      );

      const effectiveCreatedAt = toSqlUtcDateTime(
        new Date(parseSqlUtcMs(log.completed_at || log.logged_at))
      );

      await tx.run(
        `INSERT INTO credit_ledger (
          household_id, kid_id, entry_type, available_delta, escrow_delta,
          reference_type, reference_id, description, created_at
        ) VALUES (?, ?, 'EARN', ?, 0, 'QUEST_LOG', ?, ?, ?)`,
        household.id,
        log.kid_id,
        finalAward,
        log.id,
        isPartial
          ? `Partial quest reward (${finalAward}/${maxPossibleAward}): ${quest.title}`
          : earlyBirdExtra > 0
            ? `Approved quest: ${quest.title} (🌅 +${earlyBirdExtra} Early Bird)`
            : `Approved quest: ${quest.title}`,
        effectiveCreatedAt
      );
      await applyRoundUpToWholeMajor(
        tx,
        household,
        log.kid_id,
        log.completed_at || log.logged_at
      );
    } else if (action === "REJECT") {
      if (log.status !== "PENDING_APPROVAL") {
        throw new EconomyError("Only pending quests can be rejected", 409);
      }
      const cleanedParentNote = parentNote
        ? String(parentNote).trim().slice(0, 180) || null
        : null;
      await tx.run(
        `UPDATE quest_logs
         SET status = 'REJECTED', parent_note = ?, reviewed_at = ?, reviewed_by = ?
         WHERE id = ?`,
        cleanedParentNote,
        nowIso,
        parentId,
        log.id
      );
    } else if (action === "REVOKE") {
      if (log.status !== "CREDITED") {
        throw new EconomyError("Only credited quests can be revoked", 409);
      }
      await tx.run(
        `UPDATE quest_logs
         SET status = 'REVOKED', reviewed_at = ?, reviewed_by = ?
         WHERE id = ?`,
        nowIso,
        parentId,
        log.id
      );

      const effectiveCreatedAt = toSqlUtcDateTime(
        new Date(parseSqlUtcMs(log.completed_at || log.logged_at))
      );

      await tx.run(
        `INSERT INTO credit_ledger (
          household_id, kid_id, entry_type, available_delta, escrow_delta,
          reference_type, reference_id, description, created_at
        ) VALUES (?, ?, 'REVOKE', ?, 0, 'QUEST_LOG', ?, ?, ?)`,
        household.id,
        log.kid_id,
        -log.credits_awarded,
        log.id,
        `Revoked quest: ${quest.title}`,
        effectiveCreatedAt
      );
    }

    return (await tx.get<QuestLog>(
      "SELECT * FROM quest_logs WHERE id = ?",
      log.id
    ))!;
  });
}

export async function purchaseReward(
  db: DbExecutor,
  household: Household,
  kidId: number,
  rewardId: number,
  customCredits?: number,
  note?: string
): Promise<{ redemption: Redemption; wallet: KidWallet }> {
  return withTransaction(db, async (tx) => {
    const kid = await getProfileById(tx, household.id, kidId);
    if (!kid || kid.role !== "KID") {
      throw new EconomyError("Kid profile not found", 404);
    }

    const reward = await tx.get<Reward>(
      "SELECT * FROM rewards WHERE id = ? AND household_id = ?",
      rewardId,
      household.id
    );

    if (!reward || reward.is_active !== 1) {
      throw new EconomyError("Reward not found or unavailable", 404);
    }

    if (reward.stock !== null && reward.stock <= 0) {
      throw new EconomyError("This reward is out of stock", 409);
    }

    let cost = reward.credit_cost;
    let cashSnapshot: number | null = null;

    if (reward.type === "CASH_OUT") {
      const minCashCredits = household.min_cashout_credits || 100;
      if (customCredits !== undefined) {
        if (!Number.isInteger(customCredits) || customCredits < minCashCredits) {
          throw new EconomyError(
            `Cash out amount must be a whole number of at least ${minCashCredits} credits`,
            400
          );
        }
        cost = customCredits;
      } else if (cost < minCashCredits) {
        throw new EconomyError(
          `Cash out amount must be at least ${minCashCredits} credits`,
          400
        );
      }
      cashSnapshot = creditsToMoneyMinor(
        cost,
        household.rate_credits,
        household.rate_money_minor
      );
      if (cashSnapshot <= 0) {
        throw new EconomyError(
          "Credit amount is too small to convert to money at the current rate",
          400
        );
      }
    }

    const wallet = await getKidWallet(tx, kidId, household);
    if (wallet.available_credits < cost) {
      throw new EconomyError(
        wallet.available_credits < 0
          ? `You currently owe ${Math.abs(wallet.available_credits)} credits before making purchases`
          : `Not enough available credits (need ${cost}, have ${wallet.available_credits})`,
        409
      );
    }

    if (reward.stock !== null) {
      await tx.run("UPDATE rewards SET stock = stock - 1 WHERE id = ?", reward.id);
    }

    const insertRes = await tx.run(
      `INSERT INTO redemptions (
        household_id, reward_id, kid_id, title_snapshot, icon_snapshot,
        type_snapshot, credit_cost_snapshot, cash_value_snapshot, status, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?)`,
      household.id,
      reward.id,
      kidId,
      reward.title,
      reward.icon,
      reward.type,
      cost,
      cashSnapshot,
      note?.trim() || null
    );

    const redemptionId = insertRes.lastInsertRowid;

    await tx.run(
      `INSERT INTO credit_ledger (
        household_id, kid_id, entry_type, available_delta, escrow_delta,
        reference_type, reference_id, description
      ) VALUES (?, ?, 'ESCROW_HOLD', ?, ?, 'REDEMPTION', ?, ?)`,
      household.id,
      kidId,
      -cost,
      cost,
      redemptionId,
      `Held in escrow for reward: ${reward.title}`
    );

    const redemption = (await tx.get<Redemption>(
      "SELECT * FROM redemptions WHERE id = ?",
      redemptionId
    ))!;
    const updatedWallet = await getKidWallet(tx, kidId, household);

    return { redemption, wallet: updatedWallet };
  });
}

export async function transitionRedemption(
  db: DbExecutor,
  household: Household,
  redemptionId: number,
  actor: { id: number; role: "PARENT" | "KID" },
  action: "MARK_DELIVERED" | "CONFIRM_RECEIVED" | "FORCE_SETTLE" | "CANCEL"
): Promise<Redemption> {
  return withTransaction(db, async (tx) => {
    const redemption = await tx.get<Redemption>(
      "SELECT * FROM redemptions WHERE id = ? AND household_id = ?",
      redemptionId,
      household.id
    );

    if (!redemption) {
      throw new EconomyError("Purchase request not found", 404);
    }

    const nowIso = new Date().toISOString();

    if (action === "MARK_DELIVERED") {
      if (actor.role !== "PARENT") {
        throw new EconomyError("Only parents can mark an item as given", 403);
      }
      if (redemption.status !== "REQUESTED") {
        throw new EconomyError("Purchase is not awaiting delivery", 409);
      }
      await tx.run(
        `UPDATE redemptions
         SET status = 'PARENT_DELIVERED', delivered_at = ?
         WHERE id = ?`,
        nowIso,
        redemption.id
      );
    } else if (action === "CONFIRM_RECEIVED") {
      if (actor.role !== "KID" || actor.id !== redemption.kid_id) {
        throw new EconomyError(
          "Only the purchasing kid can confirm receipt here",
          403
        );
      }
      if (
        redemption.status !== "REQUESTED" &&
        redemption.status !== "PARENT_DELIVERED"
      ) {
        throw new EconomyError(
          "This purchase is already finalized or cancelled",
          409
        );
      }
      await tx.run(
        `UPDATE redemptions
         SET status = 'RECEIVED_SETTLED',
             delivered_at = COALESCE(delivered_at, ?),
             settled_at = ?,
             settled_by = ?
         WHERE id = ?`,
        nowIso,
        nowIso,
        actor.id,
        redemption.id
      );

      await tx.run(
        `INSERT INTO credit_ledger (
          household_id, kid_id, entry_type, available_delta, escrow_delta,
          reference_type, reference_id, description
        ) VALUES (?, ?, 'ESCROW_SETTLE', 0, ?, 'REDEMPTION', ?, ?)`,
        household.id,
        redemption.kid_id,
        -redemption.credit_cost_snapshot,
        redemption.id,
        `Deducted after receipt confirmed: ${redemption.title_snapshot}`
      );
    } else if (action === "FORCE_SETTLE") {
      if (actor.role !== "PARENT") {
        throw new EconomyError("Parent authorization required", 403);
      }
      if (
        redemption.status !== "REQUESTED" &&
        redemption.status !== "PARENT_DELIVERED"
      ) {
        throw new EconomyError(
          "This purchase is already finalized or cancelled",
          409
        );
      }
      await tx.run(
        `UPDATE redemptions
         SET status = 'RECEIVED_SETTLED',
             delivered_at = COALESCE(delivered_at, ?),
             settled_at = ?,
             settled_by = ?
         WHERE id = ?`,
        nowIso,
        nowIso,
        actor.id,
        redemption.id
      );

      await tx.run(
        `INSERT INTO credit_ledger (
          household_id, kid_id, entry_type, available_delta, escrow_delta,
          reference_type, reference_id, description
        ) VALUES (?, ?, 'ESCROW_SETTLE', 0, ?, 'REDEMPTION', ?, ?)`,
        household.id,
        redemption.kid_id,
        -redemption.credit_cost_snapshot,
        redemption.id,
        `Settled by parent: ${redemption.title_snapshot}`
      );
    } else if (action === "CANCEL") {
      if (actor.role === "KID") {
        if (actor.id !== redemption.kid_id) {
          throw new EconomyError("Cannot cancel another kid's purchase", 403);
        }
        if (redemption.status !== "REQUESTED") {
          throw new EconomyError(
            "Cannot cancel after parent has already marked it given",
            409
          );
        }
      } else if (
        redemption.status !== "REQUESTED" &&
        redemption.status !== "PARENT_DELIVERED"
      ) {
        throw new EconomyError("Only active requests can be cancelled", 409);
      }

      await tx.run(
        "UPDATE redemptions SET status = 'CANCELLED' WHERE id = ?",
        redemption.id
      );

      await tx.run(
        `UPDATE rewards
         SET stock = CASE WHEN stock IS NOT NULL THEN stock + 1 ELSE NULL END
         WHERE id = ?`,
        redemption.reward_id
      );

      await tx.run(
        `INSERT INTO credit_ledger (
          household_id, kid_id, entry_type, available_delta, escrow_delta,
          reference_type, reference_id, description
        ) VALUES (?, ?, 'ESCROW_RELEASE_REFUND', ?, ?, 'REDEMPTION', ?, ?)`,
        household.id,
        redemption.kid_id,
        redemption.credit_cost_snapshot,
        -redemption.credit_cost_snapshot,
        redemption.id,
        `Refunded cancelled reward: ${redemption.title_snapshot}`
      );
    }

    return (await tx.get<Redemption>(
      "SELECT * FROM redemptions WHERE id = ?",
      redemption.id
    ))!;
  });
}

export async function adjustCreditsManually(
  db: DbExecutor,
  household: Household,
  kidId: number,
  parentId: number,
  delta: number,
  description: string
): Promise<LedgerEntry> {
  return withTransaction(db, async (tx) => {
    const parent = await getProfileById(tx, household.id, parentId);
    if (!parent || parent.role !== "PARENT") {
      throw new EconomyError("Parent authorization required", 403);
    }
    const kid = await getProfileById(tx, household.id, kidId);
    if (!kid || kid.role !== "KID") {
      throw new EconomyError("Kid profile not found", 404);
    }
    if (!Number.isInteger(delta) || delta === 0) {
      throw new EconomyError("Adjustment must be a non-zero whole number", 400);
    }

    const res = await tx.run(
      `INSERT INTO credit_ledger (
        household_id, kid_id, entry_type, available_delta, escrow_delta,
        reference_type, reference_id, description
      ) VALUES (?, ?, 'MANUAL_ADJUST', ?, 0, 'PROFILE', ?, ?)`,
      household.id,
      kidId,
      delta,
      parentId,
      description.trim() || (delta > 0 ? "Parent bonus" : "Parent deduction")
    );

    if (delta > 0) {
      await applyRoundUpToWholeMajor(tx, household, kidId);
    }

    return (await tx.get<LedgerEntry>(
      "SELECT * FROM credit_ledger WHERE id = ?",
      res.lastInsertRowid
    ))!;
  });
}

export function isKidBonusMuted(
  profile: Profile,
  now: Date = new Date()
): boolean {
  if (!profile.bonus_muted_until) return false;
  const untilMs = Date.parse(profile.bonus_muted_until);
  if (Number.isNaN(untilMs)) return false;
  return untilMs > now.getTime();
}

export async function createBonusRequest(
  db: DbExecutor,
  household: Household,
  kidId: number,
  title: string,
  requestedCredits: number,
  reason?: string,
  now: Date = new Date()
): Promise<BonusRequest> {
  return withTransaction(db, async (tx) => {
    const kid = await getProfileById(tx, household.id, kidId);
    if (!kid || kid.role !== "KID") {
      throw new EconomyError("Kid profile not found", 404);
    }

    if (isKidBonusMuted(kid, now)) {
      throw new EconomyError(
        "Bonus credit requests are paused by your parent for 24 hours. Keep doing your regular quests!",
        403
      );
    }

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      throw new EconomyError("Please describe what good chore you did", 400);
    }
    if (
      !Number.isInteger(requestedCredits) ||
      requestedCredits <= 0 ||
      requestedCredits > 5000
    ) {
      throw new EconomyError("Requested credits must be between 1 and 5000", 400);
    }

    const res = await tx.run(
      `INSERT INTO bonus_requests (
        household_id, kid_id, title, reason, requested_credits, status, created_at
      ) VALUES (?, ?, ?, ?, ?, 'PENDING', ?)`,
      household.id,
      kidId,
      cleanTitle,
      reason?.trim() || null,
      requestedCredits,
      toSqlUtcDateTime(now)
    );

    return (await tx.get<BonusRequest>(
      "SELECT * FROM bonus_requests WHERE id = ?",
      res.lastInsertRowid
    ))!;
  });
}

export async function reviewBonusRequest(
  db: DbExecutor,
  household: Household,
  requestId: number,
  parentId: number,
  action: "APPROVE" | "REJECT",
  approvedCredits?: number,
  parentNote?: string
): Promise<BonusRequest> {
  return withTransaction(db, async (tx) => {
    const parent = await getProfileById(tx, household.id, parentId);
    if (!parent || parent.role !== "PARENT") {
      throw new EconomyError("Parent authorization required", 403);
    }

    const reqRow = await tx.get<BonusRequest>(
      "SELECT * FROM bonus_requests WHERE id = ? AND household_id = ?",
      requestId,
      household.id
    );

    if (!reqRow) {
      throw new EconomyError("Bonus request not found", 404);
    }
    if (reqRow.status !== "PENDING") {
      throw new EconomyError("Bonus request has already been reviewed", 409);
    }

    const nowIso = new Date().toISOString();

    if (action === "APPROVE") {
      const award =
        approvedCredits !== undefined
          ? approvedCredits
          : reqRow.requested_credits;
      if (!Number.isInteger(award) || award <= 0) {
        throw new EconomyError("Approved credits must be a positive integer", 400);
      }

      await tx.run(
        `UPDATE bonus_requests
         SET status = 'APPROVED', approved_credits = ?, parent_note = ?, reviewed_at = ?, reviewed_by = ?
         WHERE id = ?`,
        award,
        parentNote?.trim() || null,
        nowIso,
        parentId,
        reqRow.id
      );

      const effectiveCreatedAt = toSqlUtcDateTime(
        new Date(parseSqlUtcMs(reqRow.created_at))
      );

      await tx.run(
        `INSERT INTO credit_ledger (
          household_id, kid_id, entry_type, available_delta, escrow_delta,
          reference_type, reference_id, description, created_at
        ) VALUES (?, ?, 'EARN', ?, 0, 'BONUS_REQUEST', ?, ?, ?)`,
        household.id,
        reqRow.kid_id,
        award,
        reqRow.id,
        `Bonus approved: ${reqRow.title}`,
        effectiveCreatedAt
      );
      await applyRoundUpToWholeMajor(
        tx,
        household,
        reqRow.kid_id,
        reqRow.created_at
      );
    } else {
      await tx.run(
        `UPDATE bonus_requests
         SET status = 'REJECTED', approved_credits = 0, parent_note = ?, reviewed_at = ?, reviewed_by = ?
         WHERE id = ?`,
        parentNote?.trim() || null,
        nowIso,
        parentId,
        reqRow.id
      );
    }

    return (await tx.get<BonusRequest>(
      "SELECT * FROM bonus_requests WHERE id = ?",
      reqRow.id
    ))!;
  });
}

export async function setKidBonusMute(
  db: DbExecutor,
  household: Household,
  kidId: number,
  parentId: number,
  mute: boolean,
  now: Date = new Date()
): Promise<Profile> {
  return withTransaction(db, async (tx) => {
    const parent = await getProfileById(tx, household.id, parentId);
    if (!parent || parent.role !== "PARENT") {
      throw new EconomyError("Parent authorization required", 403);
    }
    const kid = await getProfileById(tx, household.id, kidId);
    if (!kid || kid.role !== "KID") {
      throw new EconomyError("Kid profile not found", 404);
    }

    const mutedUntil = mute
      ? new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString()
      : null;

    await tx.run(
      "UPDATE profiles SET bonus_muted_until = ? WHERE id = ? AND household_id = ?",
      mutedUntil,
      kidId,
      household.id
    );

    return (await tx.get<Profile>(
      "SELECT * FROM profiles WHERE id = ?",
      kidId
    ))!;
  });
}

export async function createQuestRequest(
  db: DbExecutor,
  household: Household,
  kidId: number,
  input: {
    title: string;
    description?: string;
    icon?: string;
    category: QuestCategory;
    suggested_cadence: QuestCadence;
    suggested_scope: QuestScope;
  }
): Promise<QuestRequest> {
  return withTransaction(db, async (tx) => {
    const kid = await getProfileById(tx, household.id, kidId);
    if (!kid || kid.role !== "KID") {
      throw new EconomyError("Kid profile not found", 404);
    }
    const cleanTitle = input.title.trim();
    if (!cleanTitle) {
      throw new EconomyError("Please enter a habit or chore title", 400);
    }

    const res = await tx.run(
      `INSERT INTO quest_requests (
        household_id, kid_id, title, description, icon, category,
        suggested_cadence, suggested_scope, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
      household.id,
      kidId,
      cleanTitle,
      input.description?.trim() || "",
      input.icon?.trim() || "⭐",
      input.category === "HABIT" ? "HABIT" : "CHORE",
      input.suggested_cadence,
      input.suggested_scope
    );

    return (await tx.get<QuestRequest>(
      "SELECT * FROM quest_requests WHERE id = ?",
      res.lastInsertRowid
    ))!;
  });
}

export async function reviewQuestRequest(
  db: DbExecutor,
  household: Household,
  requestId: number,
  parentId: number,
  action: "APPROVE" | "REJECT",
  options?: {
    credit_reward?: number;
    verification_mode?: VerificationMode;
    scope?: QuestScope;
    cadence?: QuestCadence;
    max_per_period?: number;
    assigned_kid_id?: number | null;
    parent_note?: string;
  }
): Promise<{ request: QuestRequest; createdQuest: Quest | null }> {
  return withTransaction(db, async (tx) => {
    const parent = await getProfileById(tx, household.id, parentId);
    if (!parent || parent.role !== "PARENT") {
      throw new EconomyError("Parent authorization required", 403);
    }

    const reqRow = await tx.get<QuestRequest>(
      "SELECT * FROM quest_requests WHERE id = ? AND household_id = ?",
      requestId,
      household.id
    );

    if (!reqRow) {
      throw new EconomyError("Quest suggestion not found", 404);
    }
    if (reqRow.status !== "PENDING") {
      throw new EconomyError("Quest suggestion already reviewed", 409);
    }

    const nowIso = new Date().toISOString();

    if (action === "REJECT") {
      await tx.run(
        `UPDATE quest_requests
         SET status = 'REJECTED', parent_note = ?, reviewed_at = ?, reviewed_by = ?
         WHERE id = ?`,
        options?.parent_note?.trim() || null,
        nowIso,
        parentId,
        reqRow.id
      );

      const updated = (await tx.get<QuestRequest>(
        "SELECT * FROM quest_requests WHERE id = ?",
        reqRow.id
      ))!;
      return { request: updated, createdQuest: null };
    }

    const reward = Number(options?.credit_reward);
    if (!Number.isInteger(reward) || reward <= 0) {
      throw new EconomyError("Please set a positive credit price", 400);
    }
    const maxPerPeriod = Number(options?.max_per_period ?? 1);
    if (!Number.isInteger(maxPerPeriod) || maxPerPeriod <= 0) {
      throw new EconomyError("Max per period must be at least 1", 400);
    }

    const verificationMode: VerificationMode =
      options?.verification_mode === "AUTO_TRUST"
        ? "AUTO_TRUST"
        : "PARENT_APPROVAL";
    const scope: QuestScope = options?.scope ?? reqRow.suggested_scope;
    const cadence: QuestCadence = options?.cadence ?? reqRow.suggested_cadence;
    const assignedKidId =
      options?.assigned_kid_id !== undefined ? options.assigned_kid_id : null;

    if (assignedKidId !== null) {
      const assigned = await getProfileById(tx, household.id, assignedKidId);
      if (!assigned || assigned.role !== "KID") {
        throw new EconomyError("Assigned kid not found", 404);
      }
    }

    const qRes = await tx.run(
      `INSERT INTO quests (
        household_id, title, description, icon, category, credit_reward,
        verification_mode, scope, cadence, max_per_period, assigned_kid_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      household.id,
      reqRow.title,
      reqRow.description,
      reqRow.icon,
      reqRow.category,
      reward,
      verificationMode,
      scope,
      cadence,
      maxPerPeriod,
      assignedKidId
    );

    const questId = qRes.lastInsertRowid;

    await tx.run(
      `UPDATE quest_requests
       SET status = 'APPROVED', created_quest_id = ?, parent_note = ?, reviewed_at = ?, reviewed_by = ?
       WHERE id = ?`,
      questId,
      options?.parent_note?.trim() || null,
      nowIso,
      parentId,
      reqRow.id
    );

    const updated = (await tx.get<QuestRequest>(
      "SELECT * FROM quest_requests WHERE id = ?",
      reqRow.id
    ))!;
    const createdQuest = (await tx.get<Quest>(
      "SELECT * FROM quests WHERE id = ?",
      questId
    ))!;

    return { request: updated, createdQuest };
  });
}

export async function createRewardRequest(
  db: DbExecutor,
  household: Household,
  kidId: number,
  input: {
    title: string;
    description?: string;
    icon?: string;
    suggested_credits?: number | null;
  }
): Promise<RewardRequest> {
  return withTransaction(db, async (tx) => {
    const kid = await getProfileById(tx, household.id, kidId);
    if (!kid || kid.role !== "KID") {
      throw new EconomyError("Kid profile not found", 404);
    }
    const cleanTitle = input.title.trim();
    if (!cleanTitle) {
      throw new EconomyError("Please enter a reward name", 400);
    }

    let suggestedCredits: number | null = null;
    if (
      input.suggested_credits !== undefined &&
      input.suggested_credits !== null
    ) {
      const parsed = Number(input.suggested_credits);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new EconomyError(
          "Suggested credits must be a positive whole number",
          400
        );
      }
      suggestedCredits = parsed;
    }

    const res = await tx.run(
      `INSERT INTO reward_requests (
        household_id, kid_id, title, description, icon, suggested_credits, status
      ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING')`,
      household.id,
      kidId,
      cleanTitle,
      input.description?.trim() || "",
      input.icon?.trim() || "🎁",
      suggestedCredits
    );

    return (await tx.get<RewardRequest>(
      "SELECT * FROM reward_requests WHERE id = ?",
      res.lastInsertRowid
    ))!;
  });
}

export async function reviewRewardRequest(
  db: DbExecutor,
  household: Household,
  requestId: number,
  parentId: number,
  action: "APPROVE" | "REJECT",
  options?: {
    credit_cost?: number;
    stock?: number | null;
    title?: string;
    description?: string;
    icon?: string;
    parent_note?: string;
  }
): Promise<{ request: RewardRequest; createdReward: Reward | null }> {
  return withTransaction(db, async (tx) => {
    const parent = await getProfileById(tx, household.id, parentId);
    if (!parent || parent.role !== "PARENT") {
      throw new EconomyError("Parent authorization required", 403);
    }

    const reqRow = await tx.get<RewardRequest>(
      "SELECT * FROM reward_requests WHERE id = ? AND household_id = ?",
      requestId,
      household.id
    );

    if (!reqRow) {
      throw new EconomyError("Reward request not found", 404);
    }
    if (reqRow.status !== "PENDING") {
      throw new EconomyError("Reward request already reviewed", 409);
    }

    const nowIso = new Date().toISOString();

    if (action === "REJECT") {
      await tx.run(
        `UPDATE reward_requests
         SET status = 'REJECTED', parent_note = ?, reviewed_at = ?, reviewed_by = ?
         WHERE id = ?`,
        options?.parent_note?.trim() || null,
        nowIso,
        parentId,
        reqRow.id
      );

      const updated = (await tx.get<RewardRequest>(
        "SELECT * FROM reward_requests WHERE id = ?",
        reqRow.id
      ))!;
      return { request: updated, createdReward: null };
    }

    const cost = Number(options?.credit_cost);
    if (!Number.isInteger(cost) || cost <= 0) {
      throw new EconomyError("Please set a positive credit price", 400);
    }

    let stockVal: number | null = null;
    if (options?.stock !== undefined && options.stock !== null) {
      const parsedStock = Number(options.stock);
      if (!Number.isInteger(parsedStock) || parsedStock <= 0) {
        throw new EconomyError("Stock must be a positive integer or empty", 400);
      }
      stockVal = parsedStock;
    }

    const rewardTitle = options?.title?.trim() || reqRow.title;
    const rewardDesc =
      options?.description !== undefined
        ? options.description.trim()
        : reqRow.description;
    const rewardIcon = options?.icon?.trim() || reqRow.icon || "🎁";

    const rRes = await tx.run(
      `INSERT INTO rewards (
        household_id, title, description, icon, type, credit_cost, stock, is_active
      ) VALUES (?, ?, ?, ?, 'ITEM_OR_PRIVILEGE', ?, ?, 1)`,
      household.id,
      rewardTitle,
      rewardDesc,
      rewardIcon,
      cost,
      stockVal
    );

    const rewardId = rRes.lastInsertRowid;

    await tx.run(
      `UPDATE reward_requests
       SET status = 'APPROVED', created_reward_id = ?, parent_note = ?, reviewed_at = ?, reviewed_by = ?
       WHERE id = ?`,
      rewardId,
      options?.parent_note?.trim() || null,
      nowIso,
      parentId,
      reqRow.id
    );

    const updated = (await tx.get<RewardRequest>(
      "SELECT * FROM reward_requests WHERE id = ?",
      reqRow.id
    ))!;
    const createdReward = (await tx.get<Reward>(
      "SELECT * FROM rewards WHERE id = ?",
      rewardId
    ))!;

    return { request: updated, createdReward };
  });
}

export const ALLOWED_CHAT_REACTIONS = [
  "❤️",
  "👍",
  "🎉",
  "🌟",
  "😂",
  "👏",
] as const;

export async function sendFamilyMessage(
  db: DbExecutor,
  household: Household,
  sender: Profile,
  channelType: MessageChannelType,
  body: string,
  recipientId?: number | null,
  photos?: string[]
): Promise<FamilyMessage> {
  return withTransaction(db, async (tx) => {
    const cleanBody = body.trim();
    const sanitizedPhotos = sanitizeQuestPhotos(photos, MAX_CHAT_PHOTOS);
    if (!cleanBody && sanitizedPhotos.length === 0) {
      throw new EconomyError("Message cannot be empty", 400);
    }
    if (cleanBody.length > 1000) {
      throw new EconomyError("Message is too long (max 1000 characters)", 400);
    }
    const photosJson = JSON.stringify(sanitizedPhotos);

    if (channelType === "GROUP") {
      const res = await tx.run(
        `INSERT INTO messages (household_id, sender_id, channel_type, recipient_id, body, photos_json)
         VALUES (?, ?, 'GROUP', NULL, ?, ?)`,
        household.id,
        sender.id,
        cleanBody,
        photosJson
      );
      return (await tx.get<FamilyMessage>(
        "SELECT * FROM messages WHERE id = ?",
        res.lastInsertRowid
      ))!;
    }

    if (!recipientId || recipientId === sender.id) {
      throw new EconomyError("Choose a valid person to message", 400);
    }

    const recipient = await getProfileById(tx, household.id, recipientId);
    if (!recipient) {
      throw new EconomyError("Recipient not found", 404);
    }

    // Kids can message Parents directly (or reply to Parents), not siblings directly
    if (sender.role === "KID" && recipient.role !== "PARENT") {
      throw new EconomyError(
        "Kids can message the Family Group or any Parent directly",
        403
      );
    }

    const res = await tx.run(
      `INSERT INTO messages (household_id, sender_id, channel_type, recipient_id, body, photos_json)
       VALUES (?, ?, 'DIRECT', ?, ?, ?)`,
      household.id,
      sender.id,
      recipient.id,
      cleanBody,
      photosJson
    );

    return (await tx.get<FamilyMessage>(
      "SELECT * FROM messages WHERE id = ?",
      res.lastInsertRowid
    ))!;
  });
}

type RawThreadMessage = FamilyMessage & {
  sender_name: string;
  sender_avatar: string;
  sender_role: string;
};

async function attachMessageReactions(
  db: DbExecutor,
  viewerId: number,
  rows: RawThreadMessage[]
): Promise<(RawThreadMessage & { reactions: MessageReactionSummary[] })[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map(() => "?").join(", ");
  const reactionRows = await db.all<{
    message_id: number;
    profile_id: number;
    emoji: string;
    reactor_name: string;
  }>(
    `SELECT mr.message_id, mr.profile_id, mr.emoji, p.name AS reactor_name
     FROM message_reactions mr
     JOIN profiles p ON p.id = mr.profile_id
     WHERE mr.message_id IN (${placeholders})
     ORDER BY mr.created_at ASC`,
    ...ids
  );

  const byMsg = new Map<number, Map<string, MessageReactionSummary>>();
  for (const r of reactionRows) {
    let emojiMap = byMsg.get(r.message_id);
    if (!emojiMap) {
      emojiMap = new Map();
      byMsg.set(r.message_id, emojiMap);
    }
    let summary = emojiMap.get(r.emoji);
    if (!summary) {
      summary = {
        emoji: r.emoji,
        count: 0,
        reactedByMe: false,
        reactorNames: [],
      };
      emojiMap.set(r.emoji, summary);
    }
    summary.count += 1;
    if (r.profile_id === viewerId) summary.reactedByMe = true;
    summary.reactorNames.push(r.reactor_name);
  }

  return rows.map((row) => ({
    ...row,
    photos_json: row.photos_json || "[]",
    reactions: Array.from(byMsg.get(row.id)?.values() ?? []),
  }));
}

export async function getThreadMessages(
  db: DbExecutor,
  household: Household,
  viewer: Profile,
  channelType: MessageChannelType,
  peerId?: number | null
): Promise<(RawThreadMessage & { reactions: MessageReactionSummary[] })[]> {
  if (channelType === "GROUP") {
    const rows = await db.all<RawThreadMessage>(
      `SELECT m.*, p.name AS sender_name, p.avatar_emoji AS sender_avatar, p.role AS sender_role
       FROM messages m
       JOIN profiles p ON p.id = m.sender_id
       WHERE m.household_id = ? AND m.channel_type = 'GROUP'
       ORDER BY m.id DESC
       LIMIT 50`,
      household.id
    );
    return attachMessageReactions(db, viewer.id, rows.reverse());
  }

  if (!peerId) {
    throw new EconomyError("peerId is required for direct messages", 400);
  }
  const peer = await getProfileById(db, household.id, peerId);
  if (!peer) {
    throw new EconomyError("Conversation partner not found", 404);
  }
  if (viewer.role === "KID" && peer.role !== "PARENT") {
    throw new EconomyError(
      "Kids can only view direct messages with Parents",
      403
    );
  }

  const rows = await db.all<RawThreadMessage>(
    `SELECT m.*, p.name AS sender_name, p.avatar_emoji AS sender_avatar, p.role AS sender_role
     FROM messages m
     JOIN profiles p ON p.id = m.sender_id
     WHERE m.household_id = ?
       AND m.channel_type = 'DIRECT'
       AND ((m.sender_id = ? AND m.recipient_id = ?) OR (m.sender_id = ? AND m.recipient_id = ?))
     ORDER BY m.id DESC
     LIMIT 50`,
    household.id,
    viewer.id,
    peer.id,
    peer.id,
    viewer.id
  );
  return attachMessageReactions(db, viewer.id, rows.reverse());
}

export async function toggleMessageReaction(
  db: DbExecutor,
  household: Household,
  actor: Profile,
  messageId: number,
  emoji: string
): Promise<{ added: boolean }> {
  const cleanEmoji = emoji.trim();
  if (
    !(ALLOWED_CHAT_REACTIONS as readonly string[]).includes(cleanEmoji)
  ) {
    throw new EconomyError("Unsupported reaction emoji", 400);
  }

  return withTransaction(db, async (tx) => {
    const msg = await tx.get<FamilyMessage>(
      "SELECT * FROM messages WHERE id = ? AND household_id = ?",
      messageId,
      household.id
    );
    if (!msg) {
      throw new EconomyError("Message not found", 404);
    }
    if (
      msg.channel_type === "DIRECT" &&
      msg.sender_id !== actor.id &&
      msg.recipient_id !== actor.id
    ) {
      throw new EconomyError("Forbidden", 403);
    }

    const del = await tx.run(
      `DELETE FROM message_reactions
       WHERE message_id = ? AND profile_id = ? AND emoji = ?`,
      msg.id,
      actor.id,
      cleanEmoji
    );
    if (del.rowsAffected > 0) {
      return { added: false };
    }

    await tx.run(
      `INSERT INTO message_reactions (message_id, profile_id, emoji)
       VALUES (?, ?, ?)`,
      msg.id,
      actor.id,
      cleanEmoji
    );
    return { added: true };
  });
}

/**
 * Marks a Family Group or Direct Message thread as read up to the highest visible message ID.
 */
export async function markThreadAsRead(
  db: DbExecutor,
  householdId: number,
  viewer: Profile,
  channelType: MessageChannelType,
  peerId?: number | null,
  upToMessageId?: number
): Promise<void> {
  const effectivePeer = channelType === "GROUP" ? 0 : Number(peerId || 0);
  if (channelType === "DIRECT" && effectivePeer <= 0) {
    return;
  }

  let latestId = upToMessageId ?? 0;
  if (!latestId) {
    if (channelType === "GROUP") {
      const row = await db.get<{ max_id: number | null }>(
        `SELECT MAX(id) AS max_id
         FROM messages
         WHERE household_id = ? AND channel_type = 'GROUP'`,
        householdId
      );
      latestId = Number(row?.max_id ?? 0);
    } else {
      const row = await db.get<{ max_id: number | null }>(
        `SELECT MAX(id) AS max_id
         FROM messages
         WHERE household_id = ?
           AND channel_type = 'DIRECT'
           AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))`,
        householdId,
        viewer.id,
        effectivePeer,
        effectivePeer,
        viewer.id
      );
      latestId = Number(row?.max_id ?? 0);
    }
  }

  if (latestId <= 0) return;

  await db.run(
    `INSERT INTO message_reads (profile_id, channel_type, peer_id, last_read_message_id)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(profile_id, channel_type, peer_id) DO UPDATE SET
       last_read_message_id = CASE
         WHEN excluded.last_read_message_id > message_reads.last_read_message_id
           THEN excluded.last_read_message_id
         ELSE message_reads.last_read_message_id
       END,
       updated_at = datetime('now')`,
    viewer.id,
    channelType,
    effectivePeer,
    latestId
  );
}

/**
 * Counts unread Family Group and Direct messages for the given profile.
 */
export async function getUnreadMessageSummary(
  db: DbExecutor,
  householdId: number,
  viewer: Profile
): Promise<UnreadMessageSummary> {
  const [groupRow, directRows] = await Promise.all([
    db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM messages m
       LEFT JOIN message_reads mr
         ON mr.profile_id = ? AND mr.channel_type = 'GROUP' AND mr.peer_id = 0
       WHERE m.household_id = ?
         AND m.channel_type = 'GROUP'
         AND m.sender_id != ?
         AND m.id > COALESCE(mr.last_read_message_id, 0)`,
      viewer.id,
      householdId,
      viewer.id
    ),
    db.all<{ sender_id: number; cnt: number }>(
      `SELECT m.sender_id, COUNT(*) AS cnt
       FROM messages m
       LEFT JOIN message_reads mr
         ON mr.profile_id = ? AND mr.channel_type = 'DIRECT' AND mr.peer_id = m.sender_id
       WHERE m.household_id = ?
         AND m.channel_type = 'DIRECT'
         AND m.recipient_id = ?
         AND m.id > COALESCE(mr.last_read_message_id, 0)
       GROUP BY m.sender_id`,
      viewer.id,
      householdId,
      viewer.id
    ),
  ]);

  const group = Number(groupRow?.cnt ?? 0);
  const directByPeerId: Record<number, number> = {};
  let directTotal = 0;
  for (const r of directRows) {
    const count = Number(r.cnt ?? 0);
    if (count > 0) {
      directByPeerId[r.sender_id] = count;
      directTotal += count;
    }
  }

  return {
    total: group + directTotal,
    group,
    directByPeerId,
  };
}

/**
 * Creates a gentle reminder nudge for a child based on their remaining open quests today.
 */
export async function createKidReminder(
  db: DbExecutor,
  household: Household,
  parent: Profile,
  kidId: number,
  customNote?: string,
  now: Date = new Date()
): Promise<{ reminder: KidReminder; kid: Profile; remainingTitles: string[] }> {
  const kid = await getProfileById(db, household.id, kidId);
  if (!kid || kid.role !== "KID") {
    throw new EconomyError("Kid profile not found", 404);
  }

  const quests = await getQuestsForKid(db, household, kid.id, now);
  const openQuests = quests.filter((q) => q.can_complete);
  const remainingCount = openQuests.length;
  const remainingTitles = openQuests.slice(0, 3).map((q) => q.title);

  const cleanNote = customNote?.trim();
  let text: string;
  if (cleanNote) {
    if (cleanNote.length > 200) {
      throw new EconomyError("Reminder note must be 200 characters or fewer", 400);
    }
    text = cleanNote;
  } else if (remainingCount > 0) {
    const suffix = remainingCount > 3 ? `, +${remainingCount - 3} more` : "";
    text = `You still have ${remainingCount} quest${remainingCount === 1 ? "" : "s"} left today: ${remainingTitles.join(", ")}${suffix}`;
  } else {
    text = "Great job today! Check in on ChoreQuest to see your credits.";
  }

  const nowIso = now.toISOString();
  const res = await db.run(
    `INSERT INTO kid_reminders (
       household_id, kid_id, parent_id, title, message, remaining_count,
       event_at, lead_minutes, remind_at, push_sent_at
     )
     VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
    household.id,
    kid.id,
    parent.id,
    "Quest Nudge",
    text,
    remainingCount,
    nowIso,
    nowIso
  );

  const reminder = (await db.get<KidReminder>(
    `SELECT kr.*, p.name AS parent_name, p.avatar_emoji AS parent_avatar, p.role AS creator_role,
            k.name AS kid_name, k.avatar_emoji AS kid_avatar
     FROM kid_reminders kr
     JOIN profiles p ON p.id = kr.parent_id
     JOIN profiles k ON k.id = kr.kid_id
     WHERE kr.id = ?`,
    res.lastInsertRowid
  ))!;

  return { reminder, kid, remainingTitles };
}

function formatReminderClock(timezone: string, date: Date): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

function formatLeadMinutesLabel(leadMinutes: number): string {
  if (leadMinutes <= 0) return "right at start";
  if (leadMinutes < 60) {
    return `${leadMinutes} min${leadMinutes === 1 ? "" : "s"} before`;
  }
  const hrs = Math.floor(leadMinutes / 60);
  const mins = leadMinutes % 60;
  if (mins === 0) return `${hrs} hr${hrs === 1 ? "" : "s"} before`;
  return `${hrs}h ${mins}m before`;
}

/**
 * Schedules a timed event reminder for a kid (e.g. "20 mins before Math Class").
 * Both parents (for any household kid) and kids (for themselves only) can create one.
 */
export async function createScheduledKidReminder(
  db: DbExecutor,
  household: Household,
  actor: Profile,
  input: {
    kidId: number;
    title: string;
    eventAtIso: string;
    leadMinutes: number;
    repeatRule?: ReminderRepeatRule;
    repeatDays?: string | number[];
    note?: string;
    now?: Date;
  }
): Promise<{ reminder: KidReminder; kid: Profile }> {
  const now = input.now ?? new Date();
  if (actor.household_id !== household.id) {
    throw new EconomyError("Forbidden", 403);
  }

  const kid = await db.get<Profile>(
    "SELECT * FROM profiles WHERE id = ? AND household_id = ? AND role = 'KID'",
    input.kidId,
    household.id
  );
  if (!kid) {
    throw new EconomyError("Kid profile not found", 404);
  }
  if (actor.role === "KID" && kid.id !== actor.id) {
    throw new EconomyError("Kids can only set reminders for themselves", 403);
  }

  const cleanTitle = input.title.trim().slice(0, 80);
  if (cleanTitle.length < 2) {
    throw new EconomyError("Event title must be at least 2 characters", 400);
  }

  const eventMs = Date.parse(input.eventAtIso);
  if (!Number.isFinite(eventMs)) {
    throw new EconomyError("Please choose a valid event date and time", 400);
  }
  if (eventMs > now.getTime() + 30 * 86_400_000) {
    throw new EconomyError("Event time cannot be more than 30 days ahead", 400);
  }

  const leadMinutes = Math.trunc(input.leadMinutes);
  if (!Number.isFinite(leadMinutes) || leadMinutes < 0 || leadMinutes > 1440) {
    throw new EconomyError("Lead time must be between 0 and 1440 minutes", 400);
  }

  const repeatRule: ReminderRepeatRule =
    input.repeatRule === "DAILY" ||
    input.repeatRule === "WEEKDAYS" ||
    input.repeatRule === "WEEKENDS" ||
    input.repeatRule === "CUSTOM"
      ? input.repeatRule
      : "NONE";
  const normalizedDays =
    repeatRule === "CUSTOM"
      ? normalizeRepeatDays(input.repeatDays ?? "")
      : "";
  if (repeatRule === "CUSTOM" && !normalizedDays) {
    throw new EconomyError("Please pick at least one repeat weekday", 400);
  }

  const rawRemindMs = eventMs - leadMinutes * 60_000;
  if (rawRemindMs < now.getTime() - 5 * 60_000) {
    throw new EconomyError(
      "Reminder alert time is already in the past — choose a later event time or shorter notice",
      400
    );
  }

  const eventDate = new Date(eventMs);
  const effectiveEventIso = eventDate.toISOString();
  const effectiveRemindIso = new Date(
    Math.max(rawRemindMs, now.getTime())
  ).toISOString();
  const eventTimeHHMM = getLocalClockHHMM(household.timezone, eventDate);
  const eventClock = formatReminderClock(household.timezone, eventDate);
  const leadLabel = formatLeadMinutesLabel(leadMinutes);
  const cleanNote = input.note?.trim().slice(0, 140) ?? "";

  const message = cleanNote
    ? `${cleanNote} (${cleanTitle} · ${eventClock}, ${leadLabel})`
    : leadMinutes > 0
      ? `⏰ ${cleanTitle} starts at ${eventClock} (${leadLabel}) — time to get ready!`
      : `⏰ Time for ${cleanTitle} (${eventClock})!`;

  const res = await db.run(
    `INSERT INTO kid_reminders (
       household_id, kid_id, parent_id, title, message, remaining_count,
       event_at, lead_minutes, remind_at, repeat_rule, repeat_days, event_time, push_sent_at
     )
     VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, NULL)`,
    household.id,
    kid.id,
    actor.id,
    cleanTitle,
    message.slice(0, 220),
    effectiveEventIso,
    leadMinutes,
    effectiveRemindIso,
    repeatRule,
    normalizedDays,
    eventTimeHHMM
  );

  const reminder = (await db.get<KidReminder>(
    `SELECT kr.*, p.name AS parent_name, p.avatar_emoji AS parent_avatar, p.role AS creator_role,
            k.name AS kid_name, k.avatar_emoji AS kid_avatar
     FROM kid_reminders kr
     JOIN profiles p ON p.id = kr.parent_id
     JOIN profiles k ON k.id = kr.kid_id
     WHERE kr.id = ?`,
    res.lastInsertRowid
  ))!;

  return { reminder, kid };
}

export async function getKidReminders(
  db: DbExecutor,
  householdId: number,
  kidId: number
): Promise<KidReminder[]> {
  return db.all<KidReminder>(
    `SELECT kr.*, p.name AS parent_name, p.avatar_emoji AS parent_avatar, p.role AS creator_role,
            k.name AS kid_name, k.avatar_emoji AS kid_avatar
     FROM kid_reminders kr
     JOIN profiles p ON p.id = kr.parent_id
     JOIN profiles k ON k.id = kr.kid_id
     WHERE kr.household_id = ? AND kr.kid_id = ? AND kr.dismissed_at IS NULL
     ORDER BY CASE WHEN kr.event_at IS NOT NULL THEN 0 ELSE 1 END ASC,
              CASE WHEN kr.event_at IS NOT NULL THEN kr.remind_at ELSE '' END ASC,
              kr.id DESC
     LIMIT 25`,
    householdId,
    kidId
  );
}

export async function getHouseholdReminders(
  db: DbExecutor,
  householdId: number
): Promise<KidReminder[]> {
  return db.all<KidReminder>(
    `SELECT kr.*, p.name AS parent_name, p.avatar_emoji AS parent_avatar, p.role AS creator_role,
            k.name AS kid_name, k.avatar_emoji AS kid_avatar
     FROM kid_reminders kr
     JOIN profiles p ON p.id = kr.parent_id
     JOIN profiles k ON k.id = kr.kid_id
     WHERE kr.household_id = ? AND kr.dismissed_at IS NULL
     ORDER BY CASE WHEN kr.event_at IS NOT NULL THEN 0 ELSE 1 END ASC,
              CASE WHEN kr.event_at IS NOT NULL THEN kr.remind_at ELSE '' END ASC,
              kr.id DESC
     LIMIT 40`,
    householdId
  );
}

export async function rollExpiredRecurringReminders(
  db: DbExecutor,
  household: Household,
  now: Date = new Date()
): Promise<number> {
  const cutoffIso = new Date(now.getTime() - 2 * 3600_000).toISOString();
  const rows = await db.all<KidReminder>(
    `SELECT * FROM kid_reminders
     WHERE household_id = ?
       AND dismissed_at IS NULL
       AND repeat_rule != 'NONE'
       AND event_at IS NOT NULL
       AND event_at <= ?`,
    household.id,
    cutoffIso
  );

  let rolled = 0;
  for (const row of rows) {
    if (!row.event_at) continue;
    const next = computeNextRecurrence({
      timezone: household.timezone,
      currentEventIso: row.event_at,
      repeatRule: row.repeat_rule || "NONE",
      repeatDays: row.repeat_days || "",
      eventTimeHHMM: row.event_time,
      leadMinutes: row.lead_minutes,
      afterDate: now,
    });
    if (!next) continue;
    await db.run(
      `UPDATE kid_reminders
       SET event_at = ?, remind_at = ?, push_sent_at = NULL
       WHERE id = ?`,
      next.eventAtIso,
      next.remindAtIso,
      row.id
    );
    rolled += 1;
  }
  return rolled;
}

export async function dismissKidReminder(
  db: DbExecutor,
  householdId: number,
  actor: Profile,
  reminderId: number,
  now: Date = new Date(),
  mode: "dismiss" | "next" = "dismiss",
  timezone = "Asia/Kolkata"
): Promise<{ rolledNext: boolean }> {
  if (actor.household_id !== householdId) {
    throw new EconomyError("Forbidden", 403);
  }
  const existing = await db.get<KidReminder>(
    "SELECT * FROM kid_reminders WHERE id = ? AND household_id = ?",
    reminderId,
    householdId
  );
  if (!existing) {
    throw new EconomyError("Reminder not found", 404);
  }
  if (actor.role === "KID" && existing.kid_id !== actor.id) {
    throw new EconomyError("Kids can only dismiss their own reminders", 403);
  }

  if (mode === "next" && existing.repeat_rule !== "NONE" && existing.event_at) {
    const next = computeNextRecurrence({
      timezone,
      currentEventIso: existing.event_at,
      repeatRule: existing.repeat_rule,
      repeatDays: existing.repeat_days || "",
      eventTimeHHMM: existing.event_time,
      leadMinutes: existing.lead_minutes,
      afterDate: now,
    });
    if (next) {
      await db.run(
        `UPDATE kid_reminders
         SET event_at = ?, remind_at = ?, push_sent_at = NULL, dismissed_at = NULL
         WHERE id = ?`,
        next.eventAtIso,
        next.remindAtIso,
        reminderId
      );
      return { rolledNext: true };
    }
  }

  await db.run(
    "UPDATE kid_reminders SET dismissed_at = ? WHERE id = ?",
    now.toISOString(),
    reminderId
  );
  return { rolledNext: false };
}

/**
 * Computes a crisp 7-day rolling digest across the household and each kid.
 */
export async function getFamilyWeeklyDigest(
  db: DbExecutor,
  household: Household,
  kidProfiles: Profile[],
  now: Date = new Date()
): Promise<FamilyWeeklyDigest> {
  const endDayKey = getLocalDateKey(household.timezone, now);
  const startDayKey = shiftDateKey(endDayKey, -6);
  const windowStartIso = zonedDateTimeToDate(
    household.timezone,
    startDayKey,
    "00:00"
  ).toISOString();
  const cutoffSql = windowStartIso.slice(0, 19).replace("T", " ");

  const effectiveTsExpr = `substr(replace(
        CASE
          WHEN cl.reference_type = 'QUEST_LOG' AND ql.id IS NOT NULL
            THEN COALESCE(ql.completed_at, ql.logged_at, cl.created_at)
          WHEN cl.reference_type = 'BONUS_REQUEST' AND br.id IS NOT NULL
            THEN COALESCE(br.created_at, cl.created_at)
          ELSE cl.created_at
        END,
        'T',
        ' '
      ), 1, 19)`;

  const [ledgerRows, questRows] = await Promise.all([
    db.all<{
      kid_id: number;
      earned_7d: number;
      spent_7d: number;
      streak_bonus_7d: number;
    }>(
      `SELECT
         cl.kid_id,
         COALESCE(SUM(CASE
           WHEN cl.entry_type IN ('EARN', 'REVOKE') OR (cl.entry_type = 'MANUAL_ADJUST' AND cl.available_delta > 0)
           THEN cl.available_delta ELSE 0 END), 0) AS earned_7d,
         COALESCE(SUM(CASE
           WHEN cl.entry_type = 'ESCROW_SETTLE' THEN ABS(cl.escrow_delta) ELSE 0 END), 0) AS spent_7d,
         COALESCE(SUM(CASE
           WHEN cl.entry_type = 'EARN' AND cl.reference_type = 'STREAK_BONUS' THEN cl.available_delta ELSE 0 END), 0) AS streak_bonus_7d
       FROM credit_ledger cl
       LEFT JOIN quest_logs ql
         ON cl.reference_type = 'QUEST_LOG'
        AND ql.id = cl.reference_id
        AND ql.household_id = cl.household_id
       LEFT JOIN bonus_requests br
         ON cl.reference_type = 'BONUS_REQUEST'
        AND br.id = cl.reference_id
        AND br.household_id = cl.household_id
       WHERE cl.household_id = ?
         AND ${effectiveTsExpr} >= ?
       GROUP BY cl.kid_id`,
      household.id,
      cutoffSql
    ),
    db.all<{
      kid_id: number;
      quests_7d: number;
      early_birds_7d: number;
    }>(
      `SELECT
         kid_id,
         COUNT(*) AS quests_7d,
         COALESCE(SUM(CASE WHEN early_bird_awarded > 0 THEN 1 ELSE 0 END), 0) AS early_birds_7d
       FROM quest_logs
       WHERE household_id = ?
         AND status = 'CREDITED'
         AND substr(replace(COALESCE(completed_at, logged_at), 'T', ' '), 1, 19) >= ?
       GROUP BY kid_id`,
      household.id,
      cutoffSql
    ),
  ]);

  const ledgerByKid = new Map(ledgerRows.map((r) => [r.kid_id, r]));
  const questByKid = new Map(questRows.map((r) => [r.kid_id, r]));

  const kids: KidWeeklyDigest[] = await Promise.all(
    kidProfiles.map(async (k) => {
      const wallet = await getKidWallet(db, k.id, household, now);
      const l = ledgerByKid.get(k.id);
      const q = questByKid.get(k.id);
      return {
        kid_id: k.id,
        kid_name: k.name,
        kid_avatar: k.avatar_emoji,
        earned_7d: Math.max(0, l?.earned_7d ?? 0),
        spent_7d: Math.max(0, l?.spent_7d ?? 0),
        quests_7d: q?.quests_7d ?? 0,
        early_birds_7d: q?.early_birds_7d ?? 0,
        streak_bonus_7d: Math.max(0, l?.streak_bonus_7d ?? 0),
        streak_days: wallet.streak_days,
      };
    })
  );

  return {
    start_day_key: startDayKey,
    end_day_key: endDayKey,
    total_earned_7d: kids.reduce((sum, k) => sum + k.earned_7d, 0),
    total_spent_7d: kids.reduce((sum, k) => sum + k.spent_7d, 0),
    total_quests_7d: kids.reduce((sum, k) => sum + k.quests_7d, 0),
    total_early_birds_7d: kids.reduce((sum, k) => sum + k.early_birds_7d, 0),
    total_streak_bonus_7d: kids.reduce((sum, k) => sum + k.streak_bonus_7d, 0),
    kids,
  };
}

/**
 * Atomically claims scheduled reminders whose `remind_at <= now` so Web Push
 * notifications are sent at most once even under concurrent dashboard polls.
 */
export async function claimDueRemindersForPush(
  db: DbExecutor,
  householdId: number,
  now: Date = new Date()
): Promise<KidReminder[]> {
  const nowIso = now.toISOString();
  const candidates = await db.all<KidReminder>(
    `SELECT kr.*, p.name AS parent_name, p.avatar_emoji AS parent_avatar, p.role AS creator_role,
            k.name AS kid_name, k.avatar_emoji AS kid_avatar
     FROM kid_reminders kr
     JOIN profiles p ON p.id = kr.parent_id
     JOIN profiles k ON k.id = kr.kid_id
     WHERE kr.household_id = ?
       AND kr.dismissed_at IS NULL
       AND kr.push_sent_at IS NULL
       AND kr.event_at IS NOT NULL
       AND kr.remind_at != ''
       AND kr.remind_at <= ?
     ORDER BY kr.remind_at ASC, kr.id ASC
     LIMIT 10`,
    householdId,
    nowIso
  );

  const claimed: KidReminder[] = [];
  for (const row of candidates) {
    const upd = await db.run(
      "UPDATE kid_reminders SET push_sent_at = ? WHERE id = ? AND push_sent_at IS NULL",
      nowIso,
      row.id
    );
    if (upd.rowsAffected === 1) {
      claimed.push({ ...row, push_sent_at: nowIso });
    }
  }
  return claimed;
}

const DEFAULT_GOAL_TITLES: Record<CreditGoalPeriod, string> = {
  DAILY: "Daily Credit Goal",
  WEEKLY: "Weekly Credit Goal",
  MONTHLY: "Monthly Credit Goal",
  CUSTOM: "Custom Period Goal",
};

/**
 * Computes earned credits per goal window directly from `credit_ledger`.
 * Personal progress tracker only — grants zero extra reward credits.
 */
export async function getKidCreditGoalsWithProgress(
  db: DbExecutor,
  household: Household,
  kidId: number,
  now: Date = new Date()
): Promise<KidCreditGoalWithProgress[]> {
  const goals = await db.all<KidCreditGoal>(
    `SELECT * FROM kid_credit_goals
     WHERE household_id = ? AND kid_id = ?
     ORDER BY id DESC
     LIMIT 10`,
    household.id,
    kidId
  );
  if (goals.length === 0) return [];

  const windowCache = new Map<string, number>();
  const results: KidCreditGoalWithProgress[] = [];

  const todayKey = getLocalDateKey(household.timezone, now);
  const effectiveTsExpr = `substr(replace(
        CASE
          WHEN cl.reference_type = 'QUEST_LOG' AND ql.id IS NOT NULL
            THEN COALESCE(ql.completed_at, ql.logged_at, cl.created_at)
          WHEN cl.reference_type = 'BONUS_REQUEST' AND br.id IS NOT NULL
            THEN COALESCE(br.created_at, cl.created_at)
          ELSE cl.created_at
        END,
        'T',
        ' '
      ), 1, 19)`;

  // Compute recent 14-day earning pace for expected completion time estimates
  const paceWindowStartDay = shiftDateKey(todayKey, -13);
  const paceStartSql = zonedDateTimeToDate(
    household.timezone,
    paceWindowStartDay,
    "00:00"
  )
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
  const tomorrowSql = zonedDateTimeToDate(
    household.timezone,
    shiftDateKey(todayKey, 1),
    "00:00"
  )
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");

  const paceRows = await db.all<{
    delta: number;
    effective_ts: string;
  }>(
    `SELECT
       CASE
         WHEN cl.entry_type IN ('EARN', 'REVOKE') OR (cl.entry_type = 'MANUAL_ADJUST' AND cl.available_delta > 0)
         THEN cl.available_delta ELSE 0 END AS delta,
       ${effectiveTsExpr} AS effective_ts
     FROM credit_ledger cl
     LEFT JOIN quest_logs ql
       ON cl.reference_type = 'QUEST_LOG'
      AND ql.id = cl.reference_id
      AND ql.household_id = cl.household_id
     LEFT JOIN bonus_requests br
       ON cl.reference_type = 'BONUS_REQUEST'
      AND br.id = cl.reference_id
      AND br.household_id = cl.household_id
     WHERE cl.household_id = ?
       AND cl.kid_id = ?
       AND ${effectiveTsExpr} >= ?
       AND ${effectiveTsExpr} < ?`,
    household.id,
    kidId,
    paceStartSql,
    tomorrowSql
  );

  let totalPaceEarned = 0;
  let todayEarned = 0;
  let earliestEarnDay: string | null = null;
  for (const pr of paceRows) {
    if (pr.delta === 0) continue;
    totalPaceEarned += pr.delta;
    const dk = getLocalDateKey(household.timezone, new Date(parseSqlUtcMs(pr.effective_ts)));
    if (dk === todayKey) {
      todayEarned += pr.delta;
    }
    if (earliestEarnDay === null || dk < earliestEarnDay) {
      earliestEarnDay = dk;
    }
  }
  totalPaceEarned = Math.max(0, totalPaceEarned);
  todayEarned = Math.max(0, todayEarned);
  const paceDays =
    earliestEarnDay !== null
      ? Math.max(
          1,
          Math.min(14, diffDateKeysDays(earliestEarnDay, todayKey) + 1)
        )
      : 1;
  const baseAvgDailyCredits =
    totalPaceEarned > 0
      ? Math.round((totalPaceEarned / paceDays) * 10) / 10
      : 0;

  for (const g of goals) {
    const range = getCreditGoalDateRange(
      g.period_type,
      household.timezone,
      now,
      g.start_day_key,
      g.end_day_key
    );
    const cacheKey = `${range.startDayKey}|${range.endDayKey}`;
    let earned = windowCache.get(cacheKey);
    if (earned === undefined) {
      const startSql = zonedDateTimeToDate(
        household.timezone,
        range.startDayKey,
        "00:00"
      )
        .toISOString()
        .slice(0, 19)
        .replace("T", " ");
      const endExclusiveSql = zonedDateTimeToDate(
        household.timezone,
        shiftDateKey(range.endDayKey, 1),
        "00:00"
      )
        .toISOString()
        .slice(0, 19)
        .replace("T", " ");

      const row = await db.get<{ total: number }>(
        `SELECT COALESCE(SUM(CASE
           WHEN cl.entry_type IN ('EARN', 'REVOKE') OR (cl.entry_type = 'MANUAL_ADJUST' AND cl.available_delta > 0)
           THEN cl.available_delta ELSE 0 END), 0) AS total
         FROM credit_ledger cl
         LEFT JOIN quest_logs ql
           ON cl.reference_type = 'QUEST_LOG'
          AND ql.id = cl.reference_id
          AND ql.household_id = cl.household_id
         LEFT JOIN bonus_requests br
           ON cl.reference_type = 'BONUS_REQUEST'
          AND br.id = cl.reference_id
          AND br.household_id = cl.household_id
         WHERE cl.household_id = ?
           AND cl.kid_id = ?
           AND ${effectiveTsExpr} >= ?
           AND ${effectiveTsExpr} < ?`,
        household.id,
        kidId,
        startSql,
        endExclusiveSql
      );
      earned = Math.max(0, row?.total ?? 0);
      windowCache.set(cacheKey, earned);
    }

    const remaining_credits = Math.max(0, g.target_credits - earned);
    const is_completed = remaining_credits === 0;
    const progress_pct = Math.min(
      100,
      Math.round((earned / Math.max(1, g.target_credits)) * 100)
    );

    // Fallback to current goal window pace if 14-day window has no earnings yet
    let avg_daily_credits = baseAvgDailyCredits;
    if (avg_daily_credits <= 0 && earned > 0) {
      const elapsedGoalDays = Math.max(
        1,
        diffDateKeysDays(range.startDayKey, todayKey) + 1
      );
      avg_daily_credits = Math.round((earned / elapsedGoalDays) * 10) / 10;
    }

    let eta_days: number | null = null;
    let eta_date_key: string | null = null;
    let eta_label = "Earn credits to estimate";
    let eta_status: CreditGoalEtaStatus = "NO_DATA";

    if (is_completed) {
      eta_days = 0;
      eta_date_key = todayKey;
      eta_label = "Reached!";
      eta_status = "COMPLETED";
    } else if (avg_daily_credits > 0) {
      const exactDays = remaining_credits / avg_daily_credits;
      eta_days = Math.round(exactDays * 10) / 10;
      let dayOffset: number;
      if (g.period_type === "DAILY" && exactDays < 1) {
        dayOffset = 0;
      } else {
        dayOffset =
          todayEarned > 0
            ? Math.ceil(exactDays)
            : Math.max(0, Math.ceil(exactDays) - 1);
      }
      eta_date_key = shiftDateKey(todayKey, dayOffset);

      if (dayOffset === 0 && exactDays < 1) {
        const approxHours = Math.max(1, Math.min(12, Math.round(exactDays * 12)));
        eta_label = `Today (~${approxHours}h)`;
      } else if (dayOffset === 0) {
        eta_label = "Today";
      } else if (dayOffset === 1) {
        eta_label = `~1 day (${formatDayShort(eta_date_key)})`;
      } else if (dayOffset <= 365) {
        eta_label = `~${dayOffset} days (${formatDayShort(eta_date_key)})`;
      } else {
        eta_label = "> 1 year at current pace";
      }

      eta_status =
        range.daysRemaining <= 0
          ? "BEHIND"
          : eta_date_key <= range.endDayKey
            ? "ON_TRACK"
            : "BEHIND";
    }

    results.push({
      ...g,
      earned_credits: earned,
      remaining_credits,
      progress_pct,
      is_completed,
      window_start_day: range.startDayKey,
      window_end_day: range.endDayKey,
      days_remaining: range.daysRemaining,
      avg_daily_credits,
      eta_days,
      eta_date_key,
      eta_label,
      eta_status,
    });
  }

  return results;
}

export async function createKidCreditGoal(
  db: DbExecutor,
  household: Household,
  actor: Profile,
  input: {
    title?: string;
    periodType: CreditGoalPeriod;
    targetCredits: number;
    startDayKey?: string | null;
    endDayKey?: string | null;
    now?: Date;
  }
): Promise<KidCreditGoalWithProgress> {
  if (actor.household_id !== household.id || actor.role !== "KID") {
    throw new EconomyError("Only kids can create personal credit goals", 403);
  }

  const periodType: CreditGoalPeriod =
    input.periodType === "DAILY" ||
    input.periodType === "WEEKLY" ||
    input.periodType === "MONTHLY" ||
    input.periodType === "CUSTOM"
      ? input.periodType
      : (() => {
          throw new EconomyError("Invalid goal time period", 400);
        })();

  const targetCredits = Math.trunc(Number(input.targetCredits));
  if (!Number.isFinite(targetCredits) || targetCredits < 1 || targetCredits > 100_000) {
    throw new EconomyError("Goal target must be between 1 and 100,000 credits", 400);
  }

  const countRow = await db.get<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM kid_credit_goals WHERE household_id = ? AND kid_id = ?",
    household.id,
    actor.id
  );
  if ((countRow?.cnt ?? 0) >= 6) {
    throw new EconomyError("You can track up to 6 credit goals at a time — remove one first", 400);
  }

  let startKey: string | null = null;
  let endKey: string | null = null;
  if (periodType === "CUSTOM") {
    const rawStart = (input.startDayKey ?? "").trim();
    const rawEnd = (input.endDayKey ?? "").trim();
    if (!isValidDateKey(rawStart) || !isValidDateKey(rawEnd)) {
      throw new EconomyError("Please choose valid start and end dates", 400);
    }
    if (rawStart > rawEnd) {
      throw new EconomyError("Custom goal start date cannot be after end date", 400);
    }
    if (diffDateKeysDays(rawStart, rawEnd) > 366) {
      throw new EconomyError("Custom goal period cannot exceed 366 days", 400);
    }
    startKey = rawStart;
    endKey = rawEnd;
  }

  const cleanTitle =
    (input.title ?? "").trim().slice(0, 60) || DEFAULT_GOAL_TITLES[periodType];

  const res = await db.run(
    `INSERT INTO kid_credit_goals (
       household_id, kid_id, title, period_type, target_credits, start_day_key, end_day_key
     ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    household.id,
    actor.id,
    cleanTitle,
    periodType,
    targetCredits,
    startKey,
    endKey
  );

  const list = await getKidCreditGoalsWithProgress(
    db,
    household,
    actor.id,
    input.now ?? new Date()
  );
  return list.find((g) => g.id === res.lastInsertRowid) ?? list[0];
}

export async function deleteKidCreditGoal(
  db: DbExecutor,
  householdId: number,
  actor: Profile,
  goalId: number
): Promise<void> {
  if (actor.household_id !== householdId || actor.role !== "KID") {
    throw new EconomyError("Forbidden", 403);
  }
  const res = await db.run(
    "DELETE FROM kid_credit_goals WHERE id = ? AND household_id = ? AND kid_id = ?",
    goalId,
    householdId,
    actor.id
  );
  if (res.rowsAffected === 0) {
    throw new EconomyError("Credit goal not found", 404);
  }
}

/**
 * Replaces bulky inline base64 `data:image/` payloads in `photos_json` with tiny
 * immutable `/api/photos/<kind>/<id>?i=<idx>` URL references for JSON feeds.
 */
export function toPhotoUrlReferences(
  kind: "quest-log" | "message",
  rowId: number,
  rawPhotosJson: string | null | undefined
): string {
  if (!rawPhotosJson || rawPhotosJson === "[]") return "[]";
  try {
    const parsed = JSON.parse(rawPhotosJson);
    if (!Array.isArray(parsed) || parsed.length === 0) return "[]";
    const refs = parsed
      .map((item, idx) => {
        if (typeof item !== "string") return null;
        if (item.startsWith("/api/photos/")) return item;
        if (item.startsWith("data:image/")) {
          return `/api/photos/${kind}/${rowId}?i=${idx}`;
        }
        return null;
      })
      .filter((v): v is string => v !== null);
    return JSON.stringify(refs);
  } catch {
    return "[]";
  }
}

/**
 * Computes a tiny deterministic household sync fingerprint for conditional `204`
 * dashboard polling so idle clients receive 0 body bytes when nothing changed.
 */
export async function getDashboardVersionStamp(
  db: DbExecutor,
  household: Household,
  profile: Profile,
  primaryProfileId: number | null,
  now: Date = new Date()
): Promise<string> {
  const dayKey = getLocalDateKey(household.timezone, now);
  const agg = await db.get<{
    profiles_sig: string;
    quests_sig: string;
    rewards_sig: string;
    logs_sig: string;
    red_sig: string;
    bonus_sig: string;
    qreq_sig: string;
    rreq_sig: string;
    ledger_sig: string;
    msg_sig: string;
    reads_sig: number;
    rem_sig: string;
    goals_sig: string;
    pauses_sig: string;
    streak_sig: number;
    invest_sig: number;
    overdue_sig: string;
    pk_sig: string;
  }>(
    `SELECT
      (SELECT COALESCE(GROUP_CONCAT(id || ':' || name || ':' || role || ':' || avatar_emoji || ':' || COALESCE(color_theme,'') || ':' || COALESCE(particle_theme,'') || ':' || COALESCE(bank_skin,'none') || ':' || COALESCE(bank_motion,'none') || ':' || COALESCE(bank_glow,'none') || ':' || COALESCE(pinned_reward_id,0) || ':' || COALESCE(bonus_muted_until,'') || ':' || COALESCE(locked_credits,0) || ':' || COALESCE(full_safe_locked,0)), '') FROM profiles WHERE household_id = ?) AS profiles_sig,
      (SELECT COALESCE(GROUP_CONCAT(id || ':' || title || ':' || credit_reward || ':' || is_active || ':' || max_per_period || ':' || verification_mode || ':' || COALESCE(assigned_kid_id,0) || ':' || COALESCE(early_bird_cutoff,'') || ':' || COALESCE(early_bird_bonus,0)), '') FROM quests WHERE household_id = ?) AS quests_sig,
      (SELECT COALESCE(GROUP_CONCAT(id || ':' || title || ':' || credit_cost || ':' || is_active || ':' || COALESCE(stock,-1)), '') FROM rewards WHERE household_id = ?) AS rewards_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) || ':' || COALESCE(SUM(CASE status WHEN 'PENDING_APPROVAL' THEN 1 WHEN 'CREDITED' THEN 100 WHEN 'REJECTED' THEN 10000 WHEN 'REVOKED' THEN 1000000 ELSE 0 END), 0) FROM quest_logs WHERE household_id = ?) AS logs_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) || ':' || COALESCE(SUM(CASE status WHEN 'REQUESTED' THEN 1 WHEN 'PARENT_DELIVERED' THEN 100 WHEN 'KID_CONFIRMED' THEN 10000 WHEN 'CANCELLED' THEN 1000000 ELSE 0 END), 0) FROM redemptions WHERE household_id = ?) AS red_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) || ':' || COALESCE(SUM(CASE status WHEN 'PENDING' THEN 1 ELSE 100 END),0) FROM bonus_requests WHERE household_id = ?) AS bonus_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) || ':' || COALESCE(SUM(CASE status WHEN 'PENDING' THEN 1 ELSE 100 END),0) FROM quest_requests WHERE household_id = ?) AS qreq_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) || ':' || COALESCE(SUM(CASE status WHEN 'PENDING' THEN 1 ELSE 100 END),0) FROM reward_requests WHERE household_id = ?) AS rreq_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) FROM credit_ledger WHERE household_id = ?) AS ledger_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) FROM messages WHERE household_id = ?) AS msg_sig,
      (SELECT COALESCE(SUM(last_read_message_id),0) FROM message_reads WHERE profile_id = ?) AS reads_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) || ':' || COALESCE(MAX(remind_at),'') || ':' || COALESCE(MAX(dismissed_at),'') || ':' || COALESCE(MAX(push_sent_at),'') || ':' || COALESCE(SUM(CASE WHEN dismissed_at IS NULL AND push_sent_at IS NULL AND remind_at != '' AND remind_at <= ? THEN 1 ELSE 0 END), 0) || ':' || COALESCE(SUM(CASE WHEN dismissed_at IS NULL AND repeat_rule != 'NONE' AND event_at IS NOT NULL AND event_at <= ? THEN 1 ELSE 0 END), 0) FROM kid_reminders WHERE household_id = ?) AS rem_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) FROM kid_credit_goals WHERE household_id = ?) AS goals_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) || ':' || COALESCE(MAX(end_day_key),'') FROM streak_pauses WHERE household_id = ?) AS pauses_sig,
      (SELECT COUNT(*) FROM streak_bonus_claims WHERE household_id = ? AND day_key = ?) AS streak_sig,
      (SELECT COUNT(*) FROM investment_bonus_claims WHERE household_id = ? AND day_key = ?) AS invest_sig,
      ((SELECT COUNT(*) FROM quest_logs WHERE household_id = ? AND status = 'PENDING_APPROVAL' AND logged_at <= ?) || ':' ||
       (SELECT COUNT(*) FROM bonus_requests WHERE household_id = ? AND status = 'PENDING' AND created_at <= ?) || ':' ||
       (SELECT COUNT(*) FROM quest_requests WHERE household_id = ? AND status = 'PENDING' AND created_at <= ?) || ':' ||
       (SELECT COUNT(*) FROM reward_requests WHERE household_id = ? AND status = 'PENDING' AND created_at <= ?)) AS overdue_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(last_used_at), '') FROM passkey_credentials WHERE household_id = ? AND profile_id = ?) AS pk_sig`,
    household.id,
    household.id,
    household.id,
    household.id,
    household.id,
    household.id,
    household.id,
    household.id,
    household.id,
    household.id,
    profile.id,
    now.toISOString(),
    new Date(now.getTime() - 2 * 3600_000).toISOString(),
    household.id,
    household.id,
    household.id,
    household.id,
    dayKey,
    household.id,
    dayKey,
    household.id,
    toSqlUtcDateTime(new Date(now.getTime() - PARENT_REVIEW_OVERDUE_HOURS * 3600_000)),
    household.id,
    toSqlUtcDateTime(new Date(now.getTime() - PARENT_REVIEW_OVERDUE_HOURS * 3600_000)),
    household.id,
    toSqlUtcDateTime(new Date(now.getTime() - PARENT_REVIEW_OVERDUE_HOURS * 3600_000)),
    household.id,
    toSqlUtcDateTime(new Date(now.getTime() - PARENT_REVIEW_OVERDUE_HOURS * 3600_000)),
    household.id,
    profile.id
  );

  const raw = [
    "st9",
    household.id,
    household.name,
    household.icon,
    household.family_code,
    household.currency_code,
    household.currency_symbol,
    household.rate_credits,
    household.rate_money_minor,
    household.min_cashout_credits,
    household.investment_bonus_enabled ? 1 : 0,
    household.investment_bonus_bps ?? 200,
    household.investment_bonus_interval_days ?? 1,
    household.timezone,
    dayKey,
    profile.id,
    primaryProfileId ?? "",
    agg?.profiles_sig ?? "",
    agg?.quests_sig ?? "",
    agg?.rewards_sig ?? "",
    agg?.logs_sig ?? "",
    agg?.red_sig ?? "",
    agg?.bonus_sig ?? "",
    agg?.qreq_sig ?? "",
    agg?.rreq_sig ?? "",
    agg?.ledger_sig ?? "",
    agg?.msg_sig ?? "",
    agg?.reads_sig ?? 0,
    agg?.rem_sig ?? "",
    agg?.goals_sig ?? "",
    agg?.pauses_sig ?? "",
    agg?.streak_sig ?? 0,
    agg?.overdue_sig ?? "",
    agg?.pk_sig ?? "",
  ].join("|");

  return crypto.createHash("sha1").update(raw).digest("base64url").slice(0, 16);
}

/**
 * Computes a lightweight single-query thread + reactions + unread version stamp for `/api/messages`.
 */
export async function getMessagesVersionStamp(
  db: DbExecutor,
  householdId: number,
  viewerId: number,
  channelType: MessageChannelType,
  peerId: number | null
): Promise<string> {
  const agg = await db.get<{ msg_sig: string; react_sig: string; reads_sig: number }>(
    `SELECT
      (SELECT COUNT(*) || ':' || COALESCE(MAX(id),0) FROM messages WHERE household_id = ?) AS msg_sig,
      (SELECT COUNT(*) || ':' || COALESCE(MAX(mr.created_at),'') || ':' || COALESCE(SUM(mr.message_id * 31 + mr.profile_id),0) FROM message_reactions mr JOIN messages m ON m.id = mr.message_id WHERE m.household_id = ?) AS react_sig,
      (SELECT COALESCE(SUM(last_read_message_id),0) FROM message_reads WHERE profile_id = ?) AS reads_sig`,
    householdId,
    householdId,
    viewerId
  );

  const raw = `${householdId}|${viewerId}|${channelType}|${peerId ?? 0}|${agg?.msg_sig ?? ""}|${agg?.react_sig ?? ""}|${agg?.reads_sig ?? 0}`;
  return crypto.createHash("sha1").update(raw).digest("base64url").slice(0, 16);
}

/**
 * Lightweight version stamp for `GET /api/session` so reopening `/` skips
 * redundant session JSON downloads when household/profiles/passkeys haven't changed.
 */
export async function getSessionVersionStamp(
  db: DbExecutor,
  household: Household,
  currentProfileId: number | null,
  primaryProfileId: number | null
): Promise<string> {
  const agg = await db.get<{ profiles_sig: string; pk_sig: string }>(
    `SELECT
      (SELECT COALESCE(GROUP_CONCAT(id || ':' || name || ':' || role || ':' || avatar_emoji || ':' || COALESCE(color_theme,'') || ':' || COALESCE(particle_theme,'') || ':' || COALESCE(bank_skin,'none') || ':' || COALESCE(bank_motion,'none') || ':' || COALESCE(bank_glow,'none') || ':' || COALESCE(pinned_reward_id,0) || ':' || COALESCE(full_safe_locked,0)), '') FROM profiles WHERE household_id = ?) AS profiles_sig,
      (SELECT COALESCE(GROUP_CONCAT(DISTINCT profile_id), '') FROM passkey_credentials WHERE household_id = ?) AS pk_sig`,
    household.id,
    household.id
  );

  const raw = [
    "st9",
    household.id,
    household.name,
    household.icon,
    household.family_code,
    household.currency_symbol,
    household.rate_credits,
    household.rate_money_minor,
    household.investment_bonus_enabled ? 1 : 0,
    household.investment_bonus_bps ?? 200,
    household.investment_bonus_interval_days ?? 1,
    currentProfileId ?? "",
    primaryProfileId ?? "",
    agg?.profiles_sig ?? "",
    agg?.pk_sig ?? "",
  ].join("|");

  return crypto.createHash("sha1").update(raw).digest("base64url").slice(0, 16);
}

const VALID_PAUSE_REASONS: StreakPauseReason[] = [
  "SICK",
  "VACATION",
  "EXAM",
  "OTHER",
];

export async function getActiveStreakPauseForKid(
  db: DbExecutor,
  householdId: number,
  kidId: number,
  dayKey: string
): Promise<StreakPause | null> {
  const row = await db.get<StreakPause>(
    `SELECT *
     FROM streak_pauses
     WHERE household_id = ? AND kid_id = ?
       AND start_day_key <= ? AND end_day_key >= ?
     ORDER BY end_day_key DESC, id DESC
     LIMIT 1`,
    householdId,
    kidId,
    dayKey,
    dayKey
  );
  return row ?? null;
}

export async function listStreakPausesForHousehold(
  db: DbExecutor,
  householdId: number,
  todayKey: string
): Promise<(StreakPause & { kid_name: string; kid_avatar: string })[]> {
  return db.all<StreakPause & { kid_name: string; kid_avatar: string }>(
    `SELECT sp.*, p.name AS kid_name, p.avatar_emoji AS kid_avatar
     FROM streak_pauses sp
     JOIN profiles p ON p.id = sp.kid_id
     WHERE sp.household_id = ? AND sp.end_day_key >= ?
     ORDER BY sp.start_day_key ASC, sp.id DESC`,
    householdId,
    todayKey
  );
}

export async function createStreakPauses(
  db: DbExecutor,
  household: Household,
  parentId: number,
  input: {
    kidId: number | "ALL";
    startDayKey: string;
    endDayKey: string;
    reason: StreakPauseReason;
    note?: string;
  }
): Promise<StreakPause[]> {
  const startDayKey = String(input.startDayKey || "").trim();
  const endDayKey = String(input.endDayKey || "").trim();
  const reason = String(input.reason || "SICK").toUpperCase() as StreakPauseReason;
  const note = String(input.note || "").trim().slice(0, 120);

  if (!VALID_PAUSE_REASONS.includes(reason)) {
    throw new EconomyError("Invalid pause reason", 400);
  }
  if (!isValidDateKey(startDayKey) || !isValidDateKey(endDayKey)) {
    throw new EconomyError("Please choose valid start and end dates", 400);
  }
  if (endDayKey < startDayKey) {
    throw new EconomyError("End date must be on or after start date", 400);
  }
  const spanDays = diffDateKeysDays(startDayKey, endDayKey) + 1;
  if (spanDays > 60) {
    throw new EconomyError("A pause can be at most 60 days long", 400);
  }

  let targetKidIds: number[] = [];
  if (input.kidId === "ALL") {
    const kids = await db.all<{ id: number }>(
      "SELECT id FROM profiles WHERE household_id = ? AND role = 'KID' ORDER BY id ASC",
      household.id
    );
    targetKidIds = kids.map((k) => k.id);
    if (targetKidIds.length === 0) {
      throw new EconomyError("No kid profiles found to pause", 400);
    }
  } else {
    const numericId = Number(input.kidId);
    const kid = await getProfileById(db, household.id, numericId);
    if (!kid || kid.role !== "KID") {
      throw new EconomyError("Kid profile not found", 404);
    }
    targetKidIds = [kid.id];
  }

  return withTransaction(db, async (tx) => {
    const created: StreakPause[] = [];
    for (const kidId of targetKidIds) {
      // Remove any completely identical/subsumed overlap inside the new window
      await tx.run(
        `DELETE FROM streak_pauses
         WHERE household_id = ? AND kid_id = ?
           AND start_day_key >= ? AND end_day_key <= ?`,
        household.id,
        kidId,
        startDayKey,
        endDayKey
      );
      const res = await tx.run(
        `INSERT INTO streak_pauses (
           household_id, kid_id, start_day_key, end_day_key, reason, note, created_by_parent_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        household.id,
        kidId,
        startDayKey,
        endDayKey,
        reason,
        note,
        parentId
      );
      const row = await tx.get<StreakPause>(
        "SELECT * FROM streak_pauses WHERE id = ?",
        res.lastInsertRowid
      );
      if (row) created.push(row);
    }
    return created;
  });
}

export async function deleteStreakPause(
  db: DbExecutor,
  householdId: number,
  pauseId: number
): Promise<boolean> {
  const res = await db.run(
    "DELETE FROM streak_pauses WHERE id = ? AND household_id = ?",
    pauseId,
    householdId
  );
  if (res.rowsAffected === 0) {
    throw new EconomyError("Pause not found", 404);
  }
  return true;
}

export const PHOTO_RETENTION_DAYS = 5;

/**
 * Deletes photo attachments older than `retentionDays` (default 5 days) on
 * both `quest_logs` and `messages`, setting `photos_json` back to `'[]'` while
 * preserving completion logs, credits, notes, and chat text intact.
 */
export async function pruneOldPhotos(
  db: DbExecutor,
  householdId: number,
  now: Date = new Date(),
  retentionDays: number = PHOTO_RETENTION_DAYS
): Promise<{ prunedQuestLogs: number; prunedMessages: number }> {
  const safeDays = Math.max(1, Math.trunc(retentionDays));
  const cutoffSql = toSqlUtcDateTime(
    new Date(now.getTime() - safeDays * 86_400_000)
  );

  const [questRes, msgRes] = await Promise.all([
    db.run(
      `UPDATE quest_logs
       SET photos_json = '[]'
       WHERE household_id = ?
         AND photos_json IS NOT NULL
         AND photos_json != ''
         AND photos_json != '[]'
         AND substr(replace(COALESCE(completed_at, logged_at), 'T', ' '), 1, 19) < ?`,
      householdId,
      cutoffSql
    ),
    db.run(
      `UPDATE messages
       SET photos_json = '[]'
       WHERE household_id = ?
         AND photos_json IS NOT NULL
         AND photos_json != ''
         AND photos_json != '[]'
         AND substr(replace(created_at, 'T', ' '), 1, 19) < ?`,
      householdId,
      cutoffSql
    ),
  ]);

  return {
    prunedQuestLogs: questRes.rowsAffected ?? 0,
    prunedMessages: msgRes.rowsAffected ?? 0,
  };
}

export const PARENT_REVIEW_OVERDUE_HOURS = 5;

function toSqlUtcDateTime(date: Date): string {
  return date.toISOString().replace("T", " ").slice(0, 19);
}

function parseSqlUtcMs(raw: string | null | undefined): number {
  if (!raw) return Date.now();
  const normalized = raw.includes("T") ? raw : raw.replace(" ", "T") + "Z";
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : Date.now();
}

function formatOverdueSummaryText(
  questCheckIns: OverdueParentReviewItem[],
  bonusRequests: OverdueParentReviewItem[],
  questIdeas: OverdueParentReviewItem[],
  rewardIdeas: OverdueParentReviewItem[]
): string {
  const parts: string[] = [];
  if (questCheckIns.length > 0) {
    parts.push(
      `Quest check-ins: ${questCheckIns
        .map((i) => `${i.kid_name}'s ${i.title}`)
        .join(", ")}`
    );
  }
  if (bonusRequests.length > 0) {
    parts.push(
      `Bonuses: ${bonusRequests
        .map((i) => `${i.kid_name}'s ${i.title} (${i.detail})`)
        .join(", ")}`
    );
  }
  if (questIdeas.length > 0) {
    parts.push(
      `Quest ideas: ${questIdeas
        .map((i) => `${i.kid_name}'s ${i.title}`)
        .join(", ")}`
    );
  }
  if (rewardIdeas.length > 0) {
    parts.push(
      `Reward ideas: ${rewardIdeas
        .map((i) => `${i.kid_name}'s ${i.title}`)
        .join(", ")}`
    );
  }
  return parts.join(" • ");
}

async function queryOverdueItems(
  db: DbExecutor,
  householdId: number,
  now: Date,
  onlyUnreminded: boolean
): Promise<OverdueParentReviewSummary> {
  const cutoffSql = toSqlUtcDateTime(
    new Date(now.getTime() - PARENT_REVIEW_OVERDUE_HOURS * 3600_000)
  );
  const nowMs = now.getTime();
  const qlRemClause = onlyUnreminded ? " AND ql.parent_reminded_at IS NULL" : "";
  const brRemClause = onlyUnreminded ? " AND br.parent_reminded_at IS NULL" : "";
  const qrRemClause = onlyUnreminded ? " AND qr.parent_reminded_at IS NULL" : "";
  const rrRemClause = onlyUnreminded ? " AND rr.parent_reminded_at IS NULL" : "";

  const [logRows, bonusRows, qReqRows, rReqRows] = await Promise.all([
    db.all<{
      id: number;
      kid_name: string;
      title: string;
      logged_at: string;
    }>(
      `SELECT ql.id, p.name AS kid_name, q.title, ql.logged_at
       FROM quest_logs ql
       JOIN quests q ON q.id = ql.quest_id
       JOIN profiles p ON p.id = ql.kid_id
       WHERE ql.household_id = ?
         AND ql.status = 'PENDING_APPROVAL'
         AND ql.logged_at <= ?${qlRemClause}
       ORDER BY ql.logged_at ASC, ql.id ASC`,
      householdId,
      cutoffSql
    ),
    db.all<{
      id: number;
      kid_name: string;
      title: string;
      requested_credits: number;
      created_at: string;
    }>(
      `SELECT br.id, p.name AS kid_name, br.title, br.requested_credits, br.created_at
       FROM bonus_requests br
       JOIN profiles p ON p.id = br.kid_id
       WHERE br.household_id = ?
         AND br.status = 'PENDING'
         AND br.created_at <= ?${brRemClause}
       ORDER BY br.created_at ASC, br.id ASC`,
      householdId,
      cutoffSql
    ),
    db.all<{
      id: number;
      kid_name: string;
      title: string;
      category: string;
      created_at: string;
    }>(
      `SELECT qr.id, p.name AS kid_name, qr.title, qr.category, qr.created_at
       FROM quest_requests qr
       JOIN profiles p ON p.id = qr.kid_id
       WHERE qr.household_id = ?
         AND qr.status = 'PENDING'
         AND qr.created_at <= ?${qrRemClause}
       ORDER BY qr.created_at ASC, qr.id ASC`,
      householdId,
      cutoffSql
    ),
    db.all<{
      id: number;
      kid_name: string;
      title: string;
      suggested_credits: number | null;
      created_at: string;
    }>(
      `SELECT rr.id, p.name AS kid_name, rr.title, rr.suggested_credits, rr.created_at
       FROM reward_requests rr
       JOIN profiles p ON p.id = rr.kid_id
       WHERE rr.household_id = ?
         AND rr.status = 'PENDING'
         AND rr.created_at <= ?${rrRemClause}
       ORDER BY rr.created_at ASC, rr.id ASC`,
      householdId,
      cutoffSql
    ),
  ]);

  const toHours = (ts: string) =>
    Math.max(
      PARENT_REVIEW_OVERDUE_HOURS,
      Math.floor((nowMs - parseSqlUtcMs(ts)) / 3600_000)
    );

  const questCheckIns: OverdueParentReviewItem[] = logRows.map((r) => ({
    id: r.id,
    kind: "QUEST_CHECKIN",
    kid_name: r.kid_name,
    title: r.title,
    detail: "Photo check-in",
    submitted_at: r.logged_at,
    hours_waiting: toHours(r.logged_at),
  }));
  const bonusRequests: OverdueParentReviewItem[] = bonusRows.map((r) => ({
    id: r.id,
    kind: "BONUS_REQUEST",
    kid_name: r.kid_name,
    title: r.title,
    detail: `+${r.requested_credits} cr`,
    submitted_at: r.created_at,
    hours_waiting: toHours(r.created_at),
  }));
  const questIdeas: OverdueParentReviewItem[] = qReqRows.map((r) => ({
    id: r.id,
    kind: "QUEST_IDEA",
    kid_name: r.kid_name,
    title: r.title,
    detail: r.category === "HABIT" ? "Habit idea" : "Chore idea",
    submitted_at: r.created_at,
    hours_waiting: toHours(r.created_at),
  }));
  const rewardIdeas: OverdueParentReviewItem[] = rReqRows.map((r) => ({
    id: r.id,
    kind: "REWARD_IDEA",
    kid_name: r.kid_name,
    title: r.title,
    detail:
      r.suggested_credits !== null ? `${r.suggested_credits} cr` : "Reward idea",
    submitted_at: r.created_at,
    hours_waiting: toHours(r.created_at),
  }));

  const total =
    questCheckIns.length +
    bonusRequests.length +
    questIdeas.length +
    rewardIdeas.length;

  return {
    questCheckIns,
    bonusRequests,
    questIdeas,
    rewardIdeas,
    total,
    summaryText: formatOverdueSummaryText(
      questCheckIns,
      bonusRequests,
      questIdeas,
      rewardIdeas
    ),
  };
}

export async function getOverdueParentReviewSummary(
  db: DbExecutor,
  householdId: number,
  now: Date = new Date()
): Promise<OverdueParentReviewSummary> {
  return queryOverdueItems(db, householdId, now, false);
}

/**
 * Atomically marks any pending quest check-ins, bonus requests, quest ideas, or
 * reward ideas waiting >= 5 hours so each overdue item triggers at most one
 * batched parent push reminder.
 */
export async function claimOverdueParentReviewItems(
  db: DbExecutor,
  householdId: number,
  now: Date = new Date()
): Promise<OverdueParentReviewSummary> {
  const stamped = toSqlUtcDateTime(now);
  return withTransaction(db, async (tx) => {
    const candidates = await queryOverdueItems(tx, householdId, now, true);
    if (candidates.total === 0) return candidates;

    const claimedLogs: OverdueParentReviewItem[] = [];
    for (const item of candidates.questCheckIns) {
      const res = await tx.run(
        `UPDATE quest_logs SET parent_reminded_at = ?
         WHERE id = ? AND household_id = ? AND status = 'PENDING_APPROVAL' AND parent_reminded_at IS NULL`,
        stamped,
        item.id,
        householdId
      );
      if (res.rowsAffected === 1) claimedLogs.push(item);
    }

    const claimedBonuses: OverdueParentReviewItem[] = [];
    for (const item of candidates.bonusRequests) {
      const res = await tx.run(
        `UPDATE bonus_requests SET parent_reminded_at = ?
         WHERE id = ? AND household_id = ? AND status = 'PENDING' AND parent_reminded_at IS NULL`,
        stamped,
        item.id,
        householdId
      );
      if (res.rowsAffected === 1) claimedBonuses.push(item);
    }

    const claimedQuestIdeas: OverdueParentReviewItem[] = [];
    for (const item of candidates.questIdeas) {
      const res = await tx.run(
        `UPDATE quest_requests SET parent_reminded_at = ?
         WHERE id = ? AND household_id = ? AND status = 'PENDING' AND parent_reminded_at IS NULL`,
        stamped,
        item.id,
        householdId
      );
      if (res.rowsAffected === 1) claimedQuestIdeas.push(item);
    }

    const claimedRewardIdeas: OverdueParentReviewItem[] = [];
    for (const item of candidates.rewardIdeas) {
      const res = await tx.run(
        `UPDATE reward_requests SET parent_reminded_at = ?
         WHERE id = ? AND household_id = ? AND status = 'PENDING' AND parent_reminded_at IS NULL`,
        stamped,
        item.id,
        householdId
      );
      if (res.rowsAffected === 1) claimedRewardIdeas.push(item);
    }

    const total =
      claimedLogs.length +
      claimedBonuses.length +
      claimedQuestIdeas.length +
      claimedRewardIdeas.length;

    return {
      questCheckIns: claimedLogs,
      bonusRequests: claimedBonuses,
      questIdeas: claimedQuestIdeas,
      rewardIdeas: claimedRewardIdeas,
      total,
      summaryText: formatOverdueSummaryText(
        claimedLogs,
        claimedBonuses,
        claimedQuestIdeas,
        claimedRewardIdeas
      ),
    };
  });
}

const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatDayShort(dayKey: string): string {
  const [, m, d] = dayKey.split("-").map(Number);
  return `${d} ${MONTH_SHORT[m - 1] ?? ""}`.trim();
}

function formatMonthShort(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `${MONTH_SHORT[m - 1] ?? ""} '${String(y).slice(-2)}`;
}

/**
 * Computes time-bucketed net earned credits, rupee values, and quest counts
 * for Week (7d), Month (30d), Year (12m), or All Time (monthly or yearly).
 */
export async function getEarningsStats(
  db: DbExecutor,
  household: Household,
  options: { range: StatsRange; kidId: number | "ALL" },
  now: Date = new Date()
): Promise<EarningsStatsResponse> {
  const { range, kidId } = options;
  const kidFilterSql = kidId === "ALL" ? "" : " AND kid_id = ?";
  const clKidFilterSql = kidId === "ALL" ? "" : " AND cl.kid_id = ?";
  const baseArgs: (number | string)[] =
    kidId === "ALL" ? [household.id] : [household.id, kidId];
  const effectiveTsExpr = `substr(replace(
        CASE
          WHEN cl.reference_type = 'QUEST_LOG' AND ql.id IS NOT NULL
            THEN COALESCE(ql.completed_at, ql.logged_at, cl.created_at)
          WHEN cl.reference_type = 'BONUS_REQUEST' AND br.id IS NOT NULL
            THEN COALESCE(br.created_at, cl.created_at)
          ELSE cl.created_at
        END,
        'T',
        ' '
      ), 1, 19)`;

  const [ledgerRows, logRows, activeQuests, timeLogRows] = await Promise.all([
    db.all<{
      entry_type: string;
      available_delta: number;
      reference_type: string | null;
      created_at: string;
    }>(
      `SELECT cl.entry_type, cl.available_delta, cl.reference_type,
              ${effectiveTsExpr} AS created_at
       FROM credit_ledger cl
       LEFT JOIN quest_logs ql
         ON cl.reference_type = 'QUEST_LOG'
        AND ql.id = cl.reference_id
        AND ql.household_id = cl.household_id
       LEFT JOIN bonus_requests br
         ON cl.reference_type = 'BONUS_REQUEST'
        AND br.id = cl.reference_id
        AND br.household_id = cl.household_id
       WHERE cl.household_id = ?${clKidFilterSql}
       ORDER BY created_at ASC, cl.id ASC`,
      ...baseArgs
    ),
    db.all<{
      period_key: string;
      completed_at: string | null;
      logged_at: string;
    }>(
      `SELECT period_key, completed_at, logged_at
       FROM quest_logs
       WHERE household_id = ? AND status = 'CREDITED'${kidFilterSql}`,
      ...baseArgs
    ),
    kidId === "ALL"
      ? db.all<{
          id: number;
          title: string;
          icon: string;
          category: QuestCategory;
          credit_reward: number;
          max_per_period: number;
        }>(
          `SELECT id, title, icon, category, credit_reward, max_per_period
           FROM quests
           WHERE household_id = ? AND is_active = 1
           ORDER BY category ASC, title ASC`,
          household.id
        )
      : db.all<{
          id: number;
          title: string;
          icon: string;
          category: QuestCategory;
          credit_reward: number;
          max_per_period: number;
        }>(
          `SELECT id, title, icon, category, credit_reward, max_per_period
           FROM quests
           WHERE household_id = ? AND is_active = 1
             AND (assigned_kid_id IS NULL OR assigned_kid_id = ?)
           ORDER BY category ASC, title ASC`,
          household.id,
          kidId
        ),
    db.all<{
      quest_id: number;
      kid_id: number;
      period_key: string;
      completed_at: string | null;
      logged_at: string;
    }>(
      `SELECT quest_id, kid_id, period_key, completed_at, logged_at
       FROM quest_logs
       WHERE household_id = ?
         AND status IN ('CREDITED', 'PENDING_APPROVAL')${kidFilterSql}`,
      ...baseArgs
    ),
  ]);

  const todayKey = getLocalDateKey(household.timezone, now);
  const currentMonthKey = todayKey.slice(0, 7);
  const currentYear = Number(todayKey.slice(0, 4));

  const toLocalDay = (ts: string | null | undefined) => {
    if (!ts) return todayKey;
    const ms = parseSqlUtcMs(ts);
    return getLocalDateKey(household.timezone, new Date(ms));
  };

  let bucketMode: "DAY" | "MONTH" | "YEAR" = "DAY";
  const keys: string[] = [];
  let earliestAllTimeDay: string | null = null;

  if (range === "WEEK") {
    bucketMode = "DAY";
    for (let i = 6; i >= 0; i--) keys.push(shiftDateKey(todayKey, -i));
  } else if (range === "MONTH") {
    bucketMode = "DAY";
    for (let i = 29; i >= 0; i--) keys.push(shiftDateKey(todayKey, -i));
  } else if (range === "YEAR") {
    bucketMode = "MONTH";
    for (let i = 11; i >= 0; i--) keys.push(shiftMonthKey(currentMonthKey, -i));
  } else {
    // ALL_TIME: span from earliest ledger/log record to today
    const allDays: string[] = [];
    for (const r of ledgerRows) allDays.push(toLocalDay(r.created_at));
    for (const r of logRows) allDays.push(toLocalDay(r.completed_at || r.logged_at));
    allDays.sort();
    earliestAllTimeDay = allDays[0] ?? todayKey;
    const firstDay = allDays[0] ?? shiftDateKey(todayKey, -150);
    const firstMonth = firstDay.slice(0, 7);
    const firstYear = Number(firstDay.slice(0, 4));
    const monthsSpan =
      (currentYear - firstYear) * 12 +
      (Number(currentMonthKey.slice(5, 7)) - Number(firstMonth.slice(5, 7))) +
      1;
    if (monthsSpan > 24) {
      bucketMode = "YEAR";
      for (let y = firstYear; y <= currentYear; y++) keys.push(String(y));
    } else {
      bucketMode = "MONTH";
      const startMonth =
        monthsSpan < 6 ? shiftMonthKey(currentMonthKey, -5) : firstMonth;
      let cursor = startMonth;
      let guard = 0;
      while (cursor <= currentMonthKey && guard < 36) {
        keys.push(cursor);
        cursor = shiftMonthKey(cursor, 1);
        guard += 1;
      }
    }
  }

  const keySet = new Set(keys);
  const firstKey = keys[0] ?? "";
  const creditsByKey = new Map<string, number>();
  const netDeltaByKey = new Map<string, number>();
  const questsByKey = new Map<string, number>();
  for (const k of keys) {
    creditsByKey.set(k, 0);
    netDeltaByKey.set(k, 0);
    questsByKey.set(k, 0);
  }

  const toBucketKey = (dayKey: string) => {
    if (bucketMode === "DAY") return dayKey;
    if (bucketMode === "MONTH") return dayKey.slice(0, 7);
    return dayKey.slice(0, 4);
  };

  let totalSpentCredits = 0;
  let totalQuestCredits = 0;
  let totalBonusCredits = 0;
  let totalStreakBonusCredits = 0;
  let totalInvestmentBonusCredits = 0;
  let totalRoundUpCredits = 0;

  let currentBalanceCredits = 0;
  let lifetimeEarnedCredits = 0;
  let lifetimeSpentCredits = 0;
  let openingBalanceCredits = 0;
  let openingEarnedCredits = 0;

  for (const row of ledgerRows) {
    currentBalanceCredits += row.available_delta;
    const isEarnEntry =
      row.entry_type === "EARN" ||
      row.entry_type === "REVOKE" ||
      (row.entry_type === "MANUAL_ADJUST" && row.available_delta > 0);
    if (isEarnEntry) {
      lifetimeEarnedCredits += row.available_delta;
    } else if (row.entry_type === "ESCROW_SETTLE") {
      lifetimeSpentCredits += Math.abs(row.available_delta);
    }

    const dk = toLocalDay(row.created_at);
    const bk = toBucketKey(dk);
    if (bk < firstKey) {
      openingBalanceCredits += row.available_delta;
      if (isEarnEntry) openingEarnedCredits += row.available_delta;
      continue;
    }
    if (!keySet.has(bk)) continue;

    netDeltaByKey.set(bk, (netDeltaByKey.get(bk) ?? 0) + row.available_delta);

    if (isEarnEntry) {
      creditsByKey.set(bk, (creditsByKey.get(bk) ?? 0) + row.available_delta);
      if (row.entry_type === "EARN" && row.reference_type === "STREAK_BONUS") {
        totalStreakBonusCredits += row.available_delta;
      } else if (row.entry_type === "EARN" && row.reference_type === "INVESTMENT_BONUS") {
        totalInvestmentBonusCredits += row.available_delta;
      } else if (row.entry_type === "EARN" && row.reference_type === "ROUND_UP") {
        totalRoundUpCredits += row.available_delta;
      } else if (row.reference_type === "QUEST_LOG") {
        totalQuestCredits += row.available_delta;
      } else {
        totalBonusCredits += row.available_delta;
      }
    } else if (row.entry_type === "ESCROW_SETTLE") {
      totalSpentCredits += Math.abs(row.available_delta);
    }
  }

  for (const row of logRows) {
    const dk = toLocalDay(row.completed_at || row.logged_at);
    const bk = toBucketKey(dk);
    if (!keySet.has(bk)) continue;
    questsByKey.set(bk, (questsByKey.get(bk) ?? 0) + 1);
  }

  let runningBalance = openingBalanceCredits;
  let runningEarned = Math.max(0, openingEarnedCredits);

  const buckets: EarningsBucket[] = keys.map((k) => {
    const credits = Math.max(0, creditsByKey.get(k) ?? 0);
    runningBalance += netDeltaByKey.get(k) ?? 0;
    runningEarned = Math.max(0, runningEarned + (creditsByKey.get(k) ?? 0));
    const cumulative_credits = Math.max(0, runningBalance);
    const cumulative_earned_credits = Math.max(0, runningEarned);
    const label =
      bucketMode === "DAY"
        ? range === "WEEK"
          ? (() => {
              const [yy, mm, dd] = k.split("-").map(Number);
              return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][
                new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay()
              ];
            })()
          : formatDayShort(k)
        : bucketMode === "MONTH"
          ? formatMonthShort(k)
          : k;
    return {
      key: k,
      label,
      credits,
      money_minor: creditsToMoneyMinor(
        credits,
        household.rate_credits,
        household.rate_money_minor
      ),
      quests: questsByKey.get(k) ?? 0,
      cumulative_credits,
      cumulative_money_minor: creditsToMoneyMinor(
        cumulative_credits,
        household.rate_credits,
        household.rate_money_minor
      ),
      cumulative_earned_credits,
      cumulative_earned_money_minor: creditsToMoneyMinor(
        cumulative_earned_credits,
        household.rate_credits,
        household.rate_money_minor
      ),
    };
  });

  const safeLifetimeEarned = Math.max(0, lifetimeEarnedCredits);
  const safeCurrentBalance = Math.max(0, currentBalanceCredits);

  const totalCredits = buckets.reduce((s, b) => s + b.credits, 0);
  const totalQuests = buckets.reduce((s, b) => s + b.quests, 0);

  const daysInRange =
    range === "WEEK"
      ? 7
      : range === "MONTH"
        ? 30
        : range === "YEAR"
          ? 365
          : Math.max(1, diffDateKeysDays(earliestAllTimeDay ?? todayKey, todayKey) + 1);

  const avg_daily_credits = Math.round((totalCredits / daysInRange) * 10) / 10;
  const avg_daily_money_minor = creditsToMoneyMinor(
    avg_daily_credits,
    household.rate_credits,
    household.rate_money_minor
  );
  const avg_daily_quests = Math.round((totalQuests / daysInRange) * 10) / 10;

  // Average time(s) of day per chore/habit inside the selected range
  const samplesByQuest = new Map<number, QuestTimeLogSample[]>();
  for (const row of timeLogRows) {
    const ts = row.completed_at || row.logged_at;
    const ms = parseSqlUtcMs(ts);
    const dt = new Date(ms);
    const dk = getLocalDateKey(household.timezone, dt);
    const bk = toBucketKey(dk);
    if (!keySet.has(bk)) continue;
    const mins = getLocalMinutesOfDay(household.timezone, dt);
    const sample: QuestTimeLogSample = {
      groupKey: `${row.kid_id}:${row.period_key}`,
      minutes: mins,
    };
    const list = samplesByQuest.get(row.quest_id) ?? [];
    list.push(sample);
    samplesByQuest.set(row.quest_id, list);
  }

  const chore_avg_times: QuestAvgTimeStat[] = activeQuests
    .map((q) => {
      const sampleList = samplesByQuest.get(q.id) ?? [];
      if (sampleList.length === 0) {
        return {
          quest_id: q.id,
          quest_title: q.title,
          quest_icon: q.icon,
          category: q.category,
          credit_reward: q.credit_reward,
          max_per_period: q.max_per_period,
          sample_count: 0,
          avg_minutes_of_day: null,
          avg_time_hhmm: null,
          avg_time_label: null,
          earliest_minutes: null,
          earliest_time_label: null,
          latest_minutes: null,
          latest_time_label: null,
          time_slots: [],
        };
      }
      const timeSlots = computeQuestTimeSlots(sampleList, q.max_per_period);
      const first = timeSlots[0];
      const allMins = sampleList.map((s) => s.minutes);
      const earliest = Math.min(...allMins);
      const latest = Math.max(...allMins);
      const combinedLabel =
        timeSlots.length === 1
          ? first.avg_time_label
          : timeSlots.map((s) => s.avg_time_label).join(" & ");
      return {
        quest_id: q.id,
        quest_title: q.title,
        quest_icon: q.icon,
        category: q.category,
        credit_reward: q.credit_reward,
        max_per_period: q.max_per_period,
        sample_count: sampleList.length,
        avg_minutes_of_day: first.avg_minutes_of_day,
        avg_time_hhmm: first.avg_time_hhmm,
        avg_time_label: combinedLabel,
        earliest_minutes: earliest,
        earliest_time_label: formatMinutesAsClock12h(earliest),
        latest_minutes: latest,
        latest_time_label: formatMinutesAsClock12h(latest),
        time_slots: timeSlots,
      };
    })
    .sort((a, b) => {
      if (a.sample_count > 0 && b.sample_count === 0) return -1;
      if (a.sample_count === 0 && b.sample_count > 0) return 1;
      if (a.avg_minutes_of_day !== null && b.avg_minutes_of_day !== null) {
        return (
          a.avg_minutes_of_day - b.avg_minutes_of_day ||
          a.quest_title.localeCompare(b.quest_title)
        );
      }
      return a.quest_title.localeCompare(b.quest_title);
    });

  return {
    range,
    kid_id: kidId,
    currency_symbol: household.currency_symbol,
    days_in_range: daysInRange,
    total_credits: totalCredits,
    total_money_minor: creditsToMoneyMinor(
      totalCredits,
      household.rate_credits,
      household.rate_money_minor
    ),
    total_quests: totalQuests,
    total_spent_credits: totalSpentCredits,
    total_quest_credits: Math.max(0, totalQuestCredits),
    total_bonus_credits: Math.max(0, totalBonusCredits),
    total_streak_bonus_credits: totalStreakBonusCredits,
    total_investment_bonus_credits: totalInvestmentBonusCredits,
    total_round_up_credits: totalRoundUpCredits,
    current_balance_credits: safeCurrentBalance,
    current_balance_money_minor: creditsToMoneyMinor(
      safeCurrentBalance,
      household.rate_credits,
      household.rate_money_minor
    ),
    lifetime_earned_credits: safeLifetimeEarned,
    lifetime_earned_money_minor: creditsToMoneyMinor(
      safeLifetimeEarned,
      household.rate_credits,
      household.rate_money_minor
    ),
    lifetime_spent_credits: lifetimeSpentCredits,
    opening_balance_credits: Math.max(0, openingBalanceCredits),
    opening_earned_credits: Math.max(0, openingEarnedCredits),
    avg_daily_credits,
    avg_daily_money_minor,
    avg_daily_quests,
    chore_avg_times,
    buckets,
  };
}

function getMondayWeekStartKey(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dow = dt.getUTCDay(); // 0 = Sun .. 6 = Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return shiftDateKey(dayKey, diffToMonday);
}

function computeLongestHistoricalStreak(
  dailyCompletedKeys: string[],
  frozenKeys: Set<string>
): number {
  const completedSet = new Set(dailyCompletedKeys);
  if (completedSet.size === 0) return 0;

  const sortedCompleted = Array.from(completedSet).sort();
  const minKey = sortedCompleted[0];
  const maxKey = sortedCompleted[sortedCompleted.length - 1];

  let longest = 0;
  let run = 0;
  let cursor = minKey;
  let guard = 0;
  while (cursor <= maxKey && guard < 4000) {
    if (completedSet.has(cursor)) {
      run += 1;
      if (run > longest) longest = run;
    } else if (frozenKeys.has(cursor)) {
      // Frozen day preserves the streak without incrementing it.
    } else {
      run = 0;
    }
    cursor = shiftDateKey(cursor, 1);
    guard += 1;
  }
  return longest;
}

export async function getKidActivityInsights(
  db: DbExecutor,
  household: Household,
  kidId: number,
  requestedMonthKey?: string | null,
  now: Date = new Date()
): Promise<KidActivityInsights> {
  const kid = await getProfileById(db, household.id, kidId);
  if (!kid || kid.role !== "KID") {
    throw new EconomyError("Kid profile not found", 404);
  }

  const todayKey = getLocalDateKey(household.timezone, now);
  const monthKey =
    requestedMonthKey && /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonthKey.trim())
      ? requestedMonthKey.trim()
      : todayKey.slice(0, 7);

  const [yearNum, monthNum] = monthKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(yearNum, monthNum - 1, 1)).getUTCDay();

  const effectiveTsExpr = `substr(replace(
        CASE
          WHEN cl.reference_type = 'QUEST_LOG' AND ql.id IS NOT NULL
            THEN COALESCE(ql.completed_at, ql.logged_at, cl.created_at)
          WHEN cl.reference_type = 'BONUS_REQUEST' AND br.id IS NOT NULL
            THEN COALESCE(br.created_at, cl.created_at)
          ELSE cl.created_at
        END,
        'T',
        ' '
      ), 1, 19)`;

  const [ledgerRows, questLogRows, dailyRows, pauseRows, activeDailyQuests] =
    await Promise.all([
      db.all<{
        entry_type: string;
        available_delta: number;
        created_at: string;
      }>(
        `SELECT cl.entry_type, cl.available_delta,
                ${effectiveTsExpr} AS created_at
         FROM credit_ledger cl
         LEFT JOIN quest_logs ql
           ON cl.reference_type = 'QUEST_LOG'
          AND ql.id = cl.reference_id
          AND ql.household_id = cl.household_id
         LEFT JOIN bonus_requests br
           ON cl.reference_type = 'BONUS_REQUEST'
          AND br.id = cl.reference_id
          AND br.household_id = cl.household_id
         WHERE cl.household_id = ? AND cl.kid_id = ?`,
        household.id,
        kidId
      ),
      db.all<{
        quest_title: string;
        quest_icon: string;
        credits_awarded: number;
        completed_at: string | null;
        logged_at: string;
      }>(
        `SELECT q.title AS quest_title, q.icon AS quest_icon,
                ql.credits_awarded, ql.completed_at, ql.logged_at
         FROM quest_logs ql
         JOIN quests q ON q.id = ql.quest_id
         WHERE ql.household_id = ? AND ql.kid_id = ? AND ql.status = 'CREDITED'
         ORDER BY COALESCE(ql.completed_at, ql.logged_at) ASC, ql.id ASC`,
        household.id,
        kidId
      ),
      db.all<{ period_key: string }>(
        `SELECT DISTINCT ql.period_key
         FROM quest_logs ql
         JOIN quests q ON q.id = ql.quest_id
         WHERE ql.kid_id = ?
           AND ql.household_id = ?
           AND ql.status = 'CREDITED'
           AND q.cadence = 'DAILY'`,
        kidId,
        household.id
      ),
      db.all<{ start_day_key: string; end_day_key: string }>(
        `SELECT start_day_key, end_day_key
         FROM streak_pauses
         WHERE kid_id = ? AND household_id = ?`,
        kidId,
        household.id
      ),
      db.all<{ id: number; max_per_period: number }>(
        `SELECT id, max_per_period
         FROM quests
         WHERE household_id = ?
           AND is_active = 1
           AND cadence = 'DAILY'
           AND (assigned_kid_id IS NULL OR assigned_kid_id = ?)`,
        household.id,
        kidId
      ),
    ]);

  // Expand all pause ranges up through the end of the requested month (or today, whichever is later)
  const monthLastKey = `${monthKey}-${String(daysInMonth).padStart(2, "0")}`;
  const freezeHorizon = monthLastKey > todayKey ? monthLastKey : todayKey;
  const frozenKeys = expandDateRangesToKeys(pauseRows, freezeHorizon);
  const frozenKeySet = new Set(frozenKeys);

  // Credits earned per day (consistent with Goals & Analytics)
  const dayCredits = new Map<string, number>();
  const weekCredits = new Map<string, number>();
  for (const row of ledgerRows) {
    const isEarnLike =
      row.entry_type === "EARN" ||
      row.entry_type === "REVOKE" ||
      (row.entry_type === "MANUAL_ADJUST" && row.available_delta > 0);
    if (!isEarnLike) continue;
    const dKey = getLocalDateKey(
      household.timezone,
      new Date(parseSqlUtcMs(row.created_at))
    );
    dayCredits.set(dKey, (dayCredits.get(dKey) ?? 0) + row.available_delta);
    const wKey = getMondayWeekStartKey(dKey);
    weekCredits.set(wKey, (weekCredits.get(wKey) ?? 0) + row.available_delta);
  }

  // Quest completions per day
  const dayChores = new Map<string, HeatmapDayChore[]>();
  const dayChoreCount = new Map<string, number>();
  for (const row of questLogRows) {
    const ts = row.completed_at || row.logged_at;
    const dKey = getLocalDateKey(
      household.timezone,
      new Date(parseSqlUtcMs(ts))
    );
    const list = dayChores.get(dKey) ?? [];
    list.push({
      quest_title: row.quest_title,
      quest_icon: row.quest_icon,
      credits_awarded: row.credits_awarded,
      completed_at: ts,
    });
    dayChores.set(dKey, list);
    dayChoreCount.set(dKey, (dayChoreCount.get(dKey) ?? 0) + 1);
  }

  const dailyTargetCount = activeDailyQuests.reduce(
    (sum, q) => sum + Math.max(1, q.max_per_period),
    0
  );

  // Build calendar month cells
  const days: HeatmapDayCell[] = [];
  for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
    const dayKey = `${monthKey}-${String(dayNum).padStart(2, "0")}`;
    const credits = Math.max(0, dayCredits.get(dayKey) ?? 0);
    const chores = dayChores.get(dayKey) ?? [];
    const quests = chores.length;
    const isFrozen = frozenKeySet.has(dayKey);
    const isFuture = dayKey > todayKey;

    let level: 0 | 1 | 2 | 3 = 0;
    if (isFrozen && quests === 0) {
      level = 3;
    } else if (quests === 0 && credits === 0) {
      level = 0;
    } else if (
      (dailyTargetCount > 0 && quests >= dailyTargetCount) ||
      quests >= 3
    ) {
      level = 2;
    } else {
      level = 1;
    }

    days.push({
      day_key: dayKey,
      day_num: dayNum,
      credits,
      quests,
      is_frozen: isFrozen,
      is_future: isFuture,
      level,
      chores,
    });
  }

  // Personal Best Records
  let bestDayCredits = 0;
  let bestDayKey: string | null = null;
  for (const [k, v] of dayCredits.entries()) {
    const val = Math.max(0, v);
    if (val > bestDayCredits || (val === bestDayCredits && val > 0 && bestDayKey && k > bestDayKey)) {
      bestDayCredits = val;
      bestDayKey = k;
    }
  }

  let bestWeekCredits = 0;
  let bestWeekKey: string | null = null;
  for (const [k, v] of weekCredits.entries()) {
    const val = Math.max(0, v);
    if (val > bestWeekCredits || (val === bestWeekCredits && val > 0 && bestWeekKey && k > bestWeekKey)) {
      bestWeekCredits = val;
      bestWeekKey = k;
    }
  }

  let mostChoresDayCount = 0;
  let mostChoresDayKey: string | null = null;
  for (const [k, v] of dayChoreCount.entries()) {
    if (v > mostChoresDayCount || (v === mostChoresDayCount && v > 0 && mostChoresDayKey && k > mostChoresDayKey)) {
      mostChoresDayCount = v;
      mostChoresDayKey = k;
    }
  }

  const dailyPeriodKeys = dailyRows.map((r) => r.period_key);
  const currentStreakDays = computeStreak(dailyPeriodKeys, todayKey, frozenKeys);
  const longestStreakDays = Math.max(
    currentStreakDays,
    computeLongestHistoricalStreak(dailyPeriodKeys, frozenKeySet)
  );
  const thisWeekKey = getMondayWeekStartKey(todayKey);

  return {
    kid_id: kidId,
    month_key: monthKey,
    first_weekday: firstWeekday,
    days,
    records: {
      best_day_credits: bestDayCredits,
      best_day_key: bestDayKey,
      today_credits: Math.max(0, dayCredits.get(todayKey) ?? 0),
      best_week_credits: bestWeekCredits,
      best_week_key: bestWeekKey,
      this_week_credits: Math.max(0, weekCredits.get(thisWeekKey) ?? 0),
      longest_streak_days: longestStreakDays,
      current_streak_days: currentStreakDays,
      most_chores_day_count: mostChoresDayCount,
      most_chores_day_key: mostChoresDayKey,
      today_chores_count: dayChoreCount.get(todayKey) ?? 0,
    },
  };
}
