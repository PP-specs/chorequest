import { NextResponse } from "next/server";
import { getDb } from "@/db";
import {
  getPrimaryDeviceProfileId,
} from "@/lib/auth";
import {
  handleApiError,
  requireAuth,
  sanitizeHousehold,
} from "@/lib/api-helpers";
import {
  awardDailyInvestmentBonusIfEligible,
  awardDailyStreakBonusIfEligible,
  ensureBalanceRoundedUp,
  getActiveStreakPauseForKid,
  getDashboardVersionStamp,
  getFamilyWeeklyDigest,
  getHouseholdReminders,
  getKidCreditGoalsWithProgress,
  getKidReminders,
  getKidWallet,
  getOverdueParentReviewSummary,
  getProfiles,
  getQuestsForKid,
  getUnreadMessageSummary,
  isKidBonusMuted,
  listStreakPausesForHousehold,
  pruneOldPhotos,
  rollExpiredRecurringReminders,
  toPhotoUrlReferences,
  toPublicProfile,
} from "@/lib/economy";
import { getLocalDateKey } from "@/lib/time";
import {
  dispatchDueRemindersForHousehold,
  dispatchOverdueParentReminders,
} from "@/lib/reminders";
import { getPasskeysForProfile } from "@/lib/webauthn";
import type {
  BonusRequest,
  LedgerEntry,
  Quest,
  QuestRequest,
  Redemption,
  Reward,
  RewardRequest,
} from "@/db/types";

export async function GET(req: Request) {
  try {
    const ctx = await requireAuth();
    const db = await getDb();
    const { household, profile } = ctx;
    const reqVersion = new URL(req.url).searchParams.get("v");

    const primaryProfileId = await getPrimaryDeviceProfileId(household.id);
    const version = await getDashboardVersionStamp(
      db,
      household,
      profile,
      primaryProfileId
    );
    if (reqVersion && reqVersion === version) {
      return new NextResponse(null, { status: 204 });
    }

    const [rewards, allProfiles, unreadMessages] = await Promise.all([
      db.all<Reward>(
        `SELECT * FROM rewards
         WHERE household_id = ? AND is_active = 1
         ORDER BY type ASC, credit_cost ASC, id ASC`,
        household.id
      ),
      getProfiles(db, household.id),
      getUnreadMessageSummary(db, household.id, profile),
    ]);

    const kidProfiles = allProfiles.filter((p) => p.role === "KID");
    const rolledCount = await rollExpiredRecurringReminders(db, household);
    const [dispatched, overdueDispatched] = await Promise.all([
      dispatchDueRemindersForHousehold(db, household.id),
      dispatchOverdueParentReminders(db, household.id),
      pruneOldPhotos(db, household.id),
    ]);

    let dailyStreakBonus: {
      credits: number;
      streakDays: number;
      dayKey: string;
    } | null = null;
    let dailyInvestmentBonus: {
      credits: number;
      baseSavings: number;
      dayKey: string;
      percent: number;
      intervalDays: number;
    } | null = null;
    let anyStreakAwarded = false;
    let anyInvestmentAwarded = false;
    let anyRoundedUp = false;
    if (profile.role === "KID") {
      dailyStreakBonus = await awardDailyStreakBonusIfEligible(
        db,
        household,
        profile.id
      );
      anyStreakAwarded = Boolean(dailyStreakBonus);
      dailyInvestmentBonus = await awardDailyInvestmentBonusIfEligible(
        db,
        household,
        profile.id
      );
      anyInvestmentAwarded = Boolean(dailyInvestmentBonus);
      const rounded = await ensureBalanceRoundedUp(db, household, profile.id);
      if (rounded > 0) anyRoundedUp = true;
    } else {
      for (const k of kidProfiles) {
        const awarded = await awardDailyStreakBonusIfEligible(db, household, k.id);
        if (awarded) anyStreakAwarded = true;
        const invested = await awardDailyInvestmentBonusIfEligible(
          db,
          household,
          k.id
        );
        if (invested) anyInvestmentAwarded = true;
        const rounded = await ensureBalanceRoundedUp(db, household, k.id);
        if (rounded > 0) anyRoundedUp = true;
      }
    }

    const effectiveVersion =
      rolledCount > 0 ||
      dispatched.length > 0 ||
      overdueDispatched.total > 0 ||
      anyStreakAwarded ||
      anyInvestmentAwarded ||
      anyRoundedUp
        ? await getDashboardVersionStamp(
            db,
            household,
            profile,
            primaryProfileId
          )
        : version;

    const primaryRaw =
      primaryProfileId !== null
        ? allProfiles.find((p) => p.id === primaryProfileId) ?? null
        : null;
    const primaryProfile = primaryRaw ? toPublicProfile(primaryRaw) : null;

    const messagePeers = allProfiles
      .filter((p) => {
        if (p.id === profile.id) return false;
        if (profile.role === "KID") return p.role === "PARENT";
        return true;
      })
      .map(toPublicProfile);

    const todayKey = getLocalDateKey(household.timezone);

    if (profile.role === "KID") {
      const [
        wallet,
        quests,
        redemptions,
        recentLogs,
        bonusRequests,
        questRequests,
        rewardRequests,
        ledger,
        reminders,
        creditGoals,
        activePause,
      ] = await Promise.all([
        getKidWallet(db, profile.id, household),
        getQuestsForKid(db, household, profile.id),
        db.all<Redemption>(
          `SELECT * FROM redemptions
           WHERE household_id = ? AND kid_id = ?
           ORDER BY CASE status WHEN 'PARENT_DELIVERED' THEN 0 WHEN 'REQUESTED' THEN 1 ELSE 2 END, id DESC
           LIMIT 20`,
          household.id,
          profile.id
        ),
        db.all<{ id: number; photos_json: string } & Record<string, unknown>>(
          `SELECT ql.*, q.title AS quest_title, q.icon AS quest_icon, q.credit_reward AS quest_credit_reward
           FROM quest_logs ql
           JOIN quests q ON q.id = ql.quest_id
           WHERE ql.household_id = ? AND ql.kid_id = ?
           ORDER BY ql.id DESC
           LIMIT 15`,
          household.id,
          profile.id
        ),
        db.all<BonusRequest>(
          `SELECT * FROM bonus_requests
           WHERE household_id = ? AND kid_id = ?
           ORDER BY CASE status WHEN 'PENDING' THEN 0 ELSE 1 END, id DESC
           LIMIT 15`,
          household.id,
          profile.id
        ),
        db.all<QuestRequest>(
          `SELECT * FROM quest_requests
           WHERE household_id = ? AND kid_id = ?
           ORDER BY CASE status WHEN 'PENDING' THEN 0 ELSE 1 END, id DESC
           LIMIT 15`,
          household.id,
          profile.id
        ),
        db.all<RewardRequest>(
          `SELECT * FROM reward_requests
           WHERE household_id = ? AND kid_id = ?
           ORDER BY CASE status WHEN 'PENDING' THEN 0 ELSE 1 END, id DESC
           LIMIT 15`,
          household.id,
          profile.id
        ),
        db.all<LedgerEntry>(
          `SELECT * FROM credit_ledger
           WHERE household_id = ? AND kid_id = ?
           ORDER BY id DESC
           LIMIT 15`,
          household.id,
          profile.id
        ),
        getKidReminders(db, household.id, profile.id),
        getKidCreditGoalsWithProgress(db, household, profile.id),
        getActiveStreakPauseForKid(db, household.id, profile.id, todayKey),
      ]);
      const weeklyDigest = (
        await getFamilyWeeklyDigest(db, household, [profile])
      ).kids[0];

      return NextResponse.json({
        role: "KID",
        version: effectiveVersion,
        household: sanitizeHousehold(household),
        profile: toPublicProfile(profile),
        primaryProfile,
        isBonusMuted: isKidBonusMuted(profile),
        dailyStreakBonus,
        dailyInvestmentBonus,
        weeklyDigest,
        creditGoals,
        activePause,
        wallet,
        quests,
        rewards,
        redemptions,
        bonusRequests,
        questRequests,
        rewardRequests,
        messagePeers,
        unreadMessages,
        reminders,
        recentLogs: recentLogs.map((row) => ({
          ...row,
          photos_json: toPhotoUrlReferences("quest-log", row.id, row.photos_json),
        })),
        ledger,
      });
    }

    // PARENT dashboard payload
    const parents = allProfiles
      .filter((p) => p.role === "PARENT")
      .map(toPublicProfile);

    const [
      kids,
      quests,
      pendingLogs,
      bonusRequests,
      questRequests,
      rewardRequests,
      recentLogs,
      redemptions,
      ledger,
      reminders,
      passkeys,
      streakPauses,
      overdueReviews,
    ] = await Promise.all([
      Promise.all(
        kidProfiles.map(async (k) => ({
          ...toPublicProfile(k),
          is_bonus_muted: isKidBonusMuted(k),
          activePause: await getActiveStreakPauseForKid(
            db,
            household.id,
            k.id,
            todayKey
          ),
          wallet: await getKidWallet(db, k.id, household),
        }))
      ),
      db.all<Quest & { assigned_kid_name: string | null }>(
        `SELECT q.*, p.name AS assigned_kid_name
         FROM quests q
         LEFT JOIN profiles p ON p.id = q.assigned_kid_id
         WHERE q.household_id = ? AND q.is_active = 1
         ORDER BY q.category ASC, q.id ASC`,
        household.id
      ),
      db.all<{ id: number; photos_json: string } & Record<string, unknown>>(
        `SELECT ql.*, q.title AS quest_title, q.icon AS quest_icon, q.credit_reward AS quest_credit_reward,
                p.name AS kid_name, p.avatar_emoji AS kid_avatar
         FROM quest_logs ql
         JOIN quests q ON q.id = ql.quest_id
         JOIN profiles p ON p.id = ql.kid_id
         WHERE ql.household_id = ? AND ql.status = 'PENDING_APPROVAL'
         ORDER BY ql.id ASC`,
        household.id
      ),
      db.all(
        `SELECT br.*, p.name AS kid_name, p.avatar_emoji AS kid_avatar, p.bonus_muted_until AS kid_muted_until
         FROM bonus_requests br
         JOIN profiles p ON p.id = br.kid_id
         WHERE br.household_id = ?
         ORDER BY CASE br.status WHEN 'PENDING' THEN 0 ELSE 1 END, br.id DESC
         LIMIT 15`,
        household.id
      ),
      db.all(
        `SELECT qr.*, p.name AS kid_name, p.avatar_emoji AS kid_avatar
         FROM quest_requests qr
         JOIN profiles p ON p.id = qr.kid_id
         WHERE qr.household_id = ?
         ORDER BY CASE qr.status WHEN 'PENDING' THEN 0 ELSE 1 END, qr.id DESC
         LIMIT 15`,
        household.id
      ),
      db.all(
        `SELECT rr.*, p.name AS kid_name, p.avatar_emoji AS kid_avatar
         FROM reward_requests rr
         JOIN profiles p ON p.id = rr.kid_id
         WHERE rr.household_id = ?
         ORDER BY CASE rr.status WHEN 'PENDING' THEN 0 ELSE 1 END, rr.id DESC
         LIMIT 15`,
        household.id
      ),
      db.all<{ id: number; photos_json: string } & Record<string, unknown>>(
        `SELECT ql.*, q.title AS quest_title, q.icon AS quest_icon, q.credit_reward AS quest_credit_reward,
                p.name AS kid_name, p.avatar_emoji AS kid_avatar
         FROM quest_logs ql
         JOIN quests q ON q.id = ql.quest_id
         JOIN profiles p ON p.id = ql.kid_id
         WHERE ql.household_id = ?
         ORDER BY ql.id DESC
         LIMIT 15`,
        household.id
      ),
      db.all(
        `SELECT r.*, p.name AS kid_name, p.avatar_emoji AS kid_avatar
         FROM redemptions r
         JOIN profiles p ON p.id = r.kid_id
         WHERE r.household_id = ?
         ORDER BY CASE r.status WHEN 'REQUESTED' THEN 0 WHEN 'PARENT_DELIVERED' THEN 1 ELSE 2 END, r.id DESC
         LIMIT 20`,
        household.id
      ),
      db.all(
        `SELECT l.*, p.name AS kid_name, p.avatar_emoji AS kid_avatar
         FROM credit_ledger l
         JOIN profiles p ON p.id = l.kid_id
         WHERE l.household_id = ?
         ORDER BY l.id DESC
         LIMIT 15`,
        household.id
      ),
      getHouseholdReminders(db, household.id),
      getPasskeysForProfile(db, household.id, profile.id),
      listStreakPausesForHousehold(db, household.id, todayKey),
      getOverdueParentReviewSummary(db, household.id),
    ]);
    const weeklyDigest = await getFamilyWeeklyDigest(
      db,
      household,
      kidProfiles
    );

    return NextResponse.json({
      role: "PARENT",
      version: effectiveVersion,
      household: sanitizeHousehold(household),
      profile: toPublicProfile(profile),
      primaryProfile,
      parents,
      kids,
      quests,
      pendingLogs: pendingLogs.map((row) => ({
        ...row,
        photos_json: toPhotoUrlReferences("quest-log", row.id, row.photos_json),
      })),
      bonusRequests,
      questRequests,
      rewardRequests,
      messagePeers,
      unreadMessages,
      reminders,
      weeklyDigest,
      passkeys,
      streakPauses,
      overdueReviews,
      recentLogs: recentLogs.map((row) => ({
        ...row,
        photos_json: toPhotoUrlReferences("quest-log", row.id, row.photos_json),
      })),
      rewards,
      redemptions,
      ledger,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
