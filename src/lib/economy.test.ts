import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, generateFamilyCode, type DbClient } from "@/db";
import { hashPin } from "@/lib/auth";
import {
  adjustCreditsManually,
  awardDailyInvestmentBonusIfEligible,
  awardDailyStreakBonusIfEligible,
  claimDueRemindersForPush,
  claimOverdueParentReviewItems,
  computeDailyInvestmentBonus,
  createBonusRequest,
  createKidCreditGoal,
  createKidReminder,
  createQuestRequest,
  createRewardRequest,
  createScheduledKidReminder,
  createStreakPauses,
  deleteKidCreditGoal,
  deleteStreakPause,
  dismissKidReminder,
  EconomyError,
  ensureBalanceRoundedUp,
  getActiveStreakPauseForKid,
  getDashboardVersionStamp,
  getEarningsStats,
  getFamilyWeeklyDigest,
  getHousehold,
  getHouseholdByCode,
  getHouseholdReminders,
  getKidActivityInsights,
  getKidCreditGoalsWithProgress,
  getKidReminders,
  getKidWallet,
  getMessagesVersionStamp,
  getOverdueParentReviewSummary,
  getProfileById,
  getQuestsForKid,
  getSessionVersionStamp,
  getThreadMessages,
  getUnreadMessageSummary,
  isKidBonusMuted,
  listStreakPausesForHousehold,
  logQuestCompletion,
  markThreadAsRead,
  parseEarlyBirdConfig,
  pruneOldPhotos,
  purchaseReward,
  reviewBonusRequest,
  reviewQuestLog,
  reviewQuestRequest,
  reviewRewardRequest,
  rollExpiredRecurringReminders,
  sendFamilyMessage,
  setKidBonusMute,
  toggleMessageReaction,
  toPhotoUrlReferences,
  transitionRedemption,
  updateLockedSavings,
} from "@/lib/economy";
import {
  getOrCreateVapidKeys,
  removePushSubscription,
  upsertPushSubscription,
} from "@/lib/push";
import {
  computeCircularMeanMinutes,
  computeQuestTimeSlots,
  formatMinutesAsClock12h,
} from "@/lib/time";
import { seedStarterData } from "@/lib/seed";
import { computeRoundUpToWholeMajor } from "@/lib/currency";
import { computeStreak, expandDateRangesToKeys } from "@/lib/time";
import type { Household, Quest, Reward } from "@/db/types";

async function setupTestContext(): Promise<{
  db: DbClient;
  household: Household;
  parentId: number;
  kid1Id: number;
  kid2Id: number;
}> {
  const db = await createDatabase(":memory:");
  const hRes = await db.run(
    `INSERT INTO households (
      name, family_code, currency_code, currency_symbol, rate_credits, rate_money_minor, timezone, parent_pin_hash
    ) VALUES ('Test Family', ?, 'INR', '₹', 100, 5000, 'Asia/Kolkata', ?)`,
    generateFamilyCode(),
    hashPin("1234")
  );
  const householdId = hRes.lastInsertRowid;

  const parentId = (
    await db.run(
      `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme, pin_hash)
       VALUES (?, 'Mom', 'PARENT', '👑', 'slate', ?)`,
      householdId,
      hashPin("1234")
    )
  ).lastInsertRowid;

  const kid1Id = (
    await db.run(
      `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme)
       VALUES (?, 'Aarav', 'KID', '🦊', 'indigo')`,
      householdId
    )
  ).lastInsertRowid;

  const kid2Id = (
    await db.run(
      `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme)
       VALUES (?, 'Meera', 'KID', '🐼', 'emerald')`,
      householdId
    )
  ).lastInsertRowid;

  await seedStarterData(db, householdId);
  const household = (await getHousehold(db))!;
  return { db, household, parentId, kid1Id, kid2Id };
}

const SAMPLE_PHOTO =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("ChoreQuest Economy & Escrow", () => {
  let db: DbClient;
  let household: Household;
  let parentId: number;
  let kid1Id: number;
  let kid2Id: number;

  beforeEach(async () => {
    const ctx = await setupTestContext();
    db = ctx.db;
    household = ctx.household;
    parentId = ctx.parentId;
    kid1Id = ctx.kid1Id;
    kid2Id = ctx.kid2Id;
  });

  afterEach(() => {
    db?.close();
  });

  it("enforces daily cap on AUTO_TRUST habits and resets on next local day", async () => {
    const brushQuest = (await db.get<Quest>(
      "SELECT * FROM quests WHERE title LIKE 'Brush Teeth%'"
    ))!;

    const day1Morning = new Date("2026-12-13T03:00:00Z"); // 08:30 IST
    const day1Night = new Date("2026-12-13T16:00:00Z"); // 21:30 IST
    const day1Third = new Date("2026-12-13T17:00:00Z"); // 22:30 IST
    const day2Morning = new Date("2026-12-14T02:30:00Z"); // 08:00 IST next day

    await logQuestCompletion(db, household, kid1Id, brushQuest.id, undefined, day1Morning);
    const second = await logQuestCompletion(db, household, kid1Id, brushQuest.id, undefined, day1Night);
    expect(second.wallet.available_credits).toBe(20);

    await expect(
      logQuestCompletion(db, household, kid1Id, brushQuest.id, undefined, day1Third)
    ).rejects.toThrowError(EconomyError);

    const nextDay = await logQuestCompletion(db, household, kid1Id, brushQuest.id, undefined, day2Morning);
    expect(nextDay.wallet.available_credits).toBe(30);
  });

  it("locks HOUSEHOLD_SHARED chores once claimed by a sibling", async () => {
    const waterPlants = (await db.get<Quest>(
      "SELECT * FROM quests WHERE title = 'Water the Plants'"
    ))!;

    const now = new Date("2026-12-13T10:00:00Z");
    await logQuestCompletion(db, household, kid1Id, waterPlants.id, undefined, now, [
      SAMPLE_PHOTO,
    ]);

    const kid2Quests = await getQuestsForKid(db, household, kid2Id, now);
    const sharedView = kid2Quests.find((q) => q.id === waterPlants.id)!;
    expect(sharedView.can_complete).toBe(false);
    expect(sharedView.shared_claimed_by_name).toBe("Aarav");

    await expect(
      logQuestCompletion(db, household, kid2Id, waterPlants.id, undefined, now, [
        SAMPLE_PHOTO,
      ])
    ).rejects.toThrow(/Already claimed by Aarav/);
  });

  it("handles PARENT_APPROVAL flow without awarding credits until approved", async () => {
    const waterPlants = (await db.get<Quest>(
      "SELECT * FROM quests WHERE title = 'Water the Plants'"
    ))!;

    const { log, wallet: before } = await logQuestCompletion(
      db,
      household,
      kid1Id,
      waterPlants.id,
      "Watered all balcony pots!",
      new Date(),
      [SAMPLE_PHOTO]
    );
    expect(log.status).toBe("PENDING_APPROVAL");
    expect(log.note).toBe("Watered all balcony pots!");
    expect(JSON.parse(log.photos_json)).toEqual([SAMPLE_PHOTO]);
    expect(before.available_credits).toBe(0);

    const approved = await reviewQuestLog(db, household, log.id, parentId, "APPROVE");
    expect(approved.status).toBe("CREDITED");

    const after = await getKidWallet(db, kid1Id, household);
    // 25 cr at 100 cr = ₹50 is ₹12.50 -> always rounds UP to ₹13 (26 cr)
    expect(after.available_credits).toBe(26);
    expect(after.available_money_minor).toBe(1300);
  });

  it("prevents double-spend via escrow and finalizes only on receipt confirmation", async () => {
    await adjustCreditsManually(db, household, kid1Id, parentId, 100, "Initial test");

    const screenTime = (await db.get<Reward>(
      "SELECT * FROM rewards WHERE credit_cost = 60"
    ))!;

    // Purchase 1 (60 credits): moves 60 from available -> escrow
    const buy1 = await purchaseReward(db, household, kid1Id, screenTime.id);
    expect(buy1.wallet.available_credits).toBe(40);
    expect(buy1.wallet.escrow_credits).toBe(60);

    // Purchase 2 (60 credits): blocked because only 40 available (even though not ticked received yet!)
    await expect(purchaseReward(db, household, kid1Id, screenTime.id)).rejects.toThrow(
      /Not enough available credits/
    );

    // Parent marks delivered
    const delivered = await transitionRedemption(
      db,
      household,
      buy1.redemption.id,
      { id: parentId, role: "PARENT" },
      "MARK_DELIVERED"
    );
    expect(delivered.status).toBe("PARENT_DELIVERED");

    // Kid cannot cancel after parent marked delivered
    await expect(
      transitionRedemption(
        db,
        household,
        buy1.redemption.id,
        { id: kid1Id, role: "KID" },
        "CANCEL"
      )
    ).rejects.toThrow(/Cannot cancel after parent/);

    // Kid ticks Received -> escrow settles to 0, available stays 40
    const settled = await transitionRedemption(
      db,
      household,
      buy1.redemption.id,
      { id: kid1Id, role: "KID" },
      "CONFIRM_RECEIVED"
    );
    expect(settled.status).toBe("RECEIVED_SETTLED");

    const finalWallet = await getKidWallet(db, kid1Id, household);
    expect(finalWallet.available_credits).toBe(40);
    expect(finalWallet.escrow_credits).toBe(0);
  });

  it("supports Parent Force-Settle fallback and Cancel/Refund with stock restoration", async () => {
    const limitedRes = await db.run(
      `INSERT INTO rewards (household_id, title, description, icon, type, credit_cost, stock)
       VALUES (?, 'Sticker Pack', '', '🏷️', 'ITEM_OR_PRIVILEGE', 50, 1)`,
      household.id
    );
    const limitedId = limitedRes.lastInsertRowid;

    await adjustCreditsManually(db, household, kid1Id, parentId, 100, "Bonus");

    const p1 = await purchaseReward(db, household, kid1Id, limitedId);
    const stockAfterBuy = (
      await db.get<{ stock: number }>("SELECT stock FROM rewards WHERE id = ?", limitedId)
    )!.stock;
    expect(stockAfterBuy).toBe(0);

    // Cancel refunds credits and restores stock
    await transitionRedemption(
      db,
      household,
      p1.redemption.id,
      { id: kid1Id, role: "KID" },
      "CANCEL"
    );
    expect((await getKidWallet(db, kid1Id, household)).available_credits).toBe(100);
    expect((await getKidWallet(db, kid1Id, household)).escrow_credits).toBe(0);
    const stockAfterCancel = (
      await db.get<{ stock: number }>("SELECT stock FROM rewards WHERE id = ?", limitedId)
    )!.stock;
    expect(stockAfterCancel).toBe(1);

    // Re-buy and force-settle by parent
    const p2 = await purchaseReward(db, household, kid1Id, limitedId);
    await transitionRedemption(
      db,
      household,
      p2.redemption.id,
      { id: parentId, role: "PARENT" },
      "FORCE_SETTLE"
    );
    expect((await getKidWallet(db, kid1Id, household)).available_credits).toBe(50);
    expect((await getKidWallet(db, kid1Id, household)).escrow_credits).toBe(0);
  });

  it("snapshots Cash Out value at purchase time and isolates from later rate changes", async () => {
    await adjustCreditsManually(db, household, kid1Id, parentId, 200, "Saved credits");
    const cashOut = (await db.get<Reward>(
      "SELECT * FROM rewards WHERE type = 'CASH_OUT'"
    ))!;

    // At 100 credits = ₹50 (5000 paise), 100 credits = 5000 paise
    const buy = await purchaseReward(db, household, kid1Id, cashOut.id, 100);
    expect(buy.redemption.cash_value_snapshot).toBe(5000);

    // Parent changes rate to 100 credits = ₹10
    await db.run(
      "UPDATE households SET rate_money_minor = 1000 WHERE id = ?",
      household.id
    );

    const saved = (await db.get<{ cash_value_snapshot: number }>(
      "SELECT * FROM redemptions WHERE id = ?",
      buy.redemption.id
    ))!;
    expect(saved.cash_value_snapshot).toBe(5000);
  });

  it("tracks negative credit debt if a spent AUTO_TRUST quest is revoked", async () => {
    const brushQuest = (await db.get<Quest>(
      "SELECT * FROM quests WHERE title LIKE 'Brush Teeth%'"
    ))!;
    const screenTime = (await db.get<Reward>(
      "SELECT * FROM rewards WHERE credit_cost = 60"
    ))!;

    await adjustCreditsManually(db, household, kid1Id, parentId, 50, "Starting");
    const { log } = await logQuestCompletion(db, household, kid1Id, brushQuest.id);
    expect((await getKidWallet(db, kid1Id, household)).lifetime_earned).toBe(60);
    // Kid now has 60 credits and immediately buys 60-credit reward
    await purchaseReward(db, household, kid1Id, screenTime.id);
    expect((await getKidWallet(db, kid1Id, household)).available_credits).toBe(0);

    // Parent revokes fraudulent Brush Teeth log -> kid goes into -10 debt and earned total drops
    await reviewQuestLog(db, household, log.id, parentId, "REVOKE");
    const afterRevoke = await getKidWallet(db, kid1Id, household);
    expect(afterRevoke.available_credits).toBe(-10);
    expect(afterRevoke.lifetime_earned).toBe(50);

    // Kid cannot buy another reward while in debt
    await adjustCreditsManually(db, household, kid1Id, parentId, 5, "Small bonus");
    expect((await getKidWallet(db, kid1Id, household)).available_credits).toBe(-5);
    await expect(purchaseReward(db, household, kid1Id, screenTime.id)).rejects.toThrow(
      /currently owe 5 credits/
    );
  });

  it("supports bonus credit requests with parent adjustment and 24h muting", async () => {
    const t0 = new Date("2026-12-13T10:00:00Z");
    const req = await createBonusRequest(
      db,
      household,
      kid1Id,
      "Helped organize bookshelf",
      50,
      "Did all 3 shelves",
      t0
    );
    expect(req.status).toBe("PENDING");

    // Parent approves 35 instead of 50
    const approved = await reviewBonusRequest(
      db,
      household,
      req.id,
      parentId,
      "APPROVE",
      35,
      "Great job!"
    );
    expect(approved.status).toBe("APPROVED");
    expect(approved.approved_credits).toBe(35);
    // 35 cr at 100 cr = ₹50 is ₹17.50 -> rounds UP to ₹18 (36 cr)
    expect((await getKidWallet(db, kid1Id, household)).available_credits).toBe(36);

    // Parent mutes kid for 24h
    const mutedKid = await setKidBonusMute(db, household, kid1Id, parentId, true, t0);
    expect(isKidBonusMuted(mutedKid, t0)).toBe(true);

    // Kid cannot request bonus 12 hours later
    const t12h = new Date("2026-12-13T22:00:00Z");
    await expect(
      createBonusRequest(db, household, kid1Id, "More credits?", 20, undefined, t12h)
    ).rejects.toThrow(/paused by your parent for 24 hours/);

    // Regular quests still work while bonus-muted
    const brushQuest = (await db.get<Quest>(
      "SELECT * FROM quests WHERE title LIKE 'Brush Teeth%'"
    ))!;
    const regular = await logQuestCompletion(db, household, kid1Id, brushQuest.id, undefined, t12h);
    // 36 (rounded up from 35) + 10 = 46 cr (₹23)
    expect(regular.wallet.available_credits).toBe(46);

    // After 24h + 1 min, mute expires automatically
    const t25h = new Date("2026-12-14T11:00:00Z");
    const reqAfter = await createBonusRequest(
      db,
      household,
      kid1Id,
      "Cleaned playroom",
      25,
      undefined,
      t25h
    );
    expect(reqAfter.status).toBe("PENDING");

    // Parent can also unmute immediately
    await setKidBonusMute(db, household, kid1Id, parentId, true, t25h);
    const unmuted = await setKidBonusMute(db, household, kid1Id, parentId, false, t25h);
    expect(isKidBonusMuted(unmuted, t25h)).toBe(false);
  });

  it("lets kids suggest new habits/chores and parents set the reward price", async () => {
    const suggestion = await createQuestRequest(db, household, kid1Id, {
      title: "Practice guitar 15 mins",
      description: "Play chords cleanly",
      icon: "🎸",
      category: "HABIT",
      suggested_cadence: "DAILY",
      suggested_scope: "PERSONAL",
    });
    expect(suggestion.status).toBe("PENDING");

    const { request, createdQuest } = await reviewQuestRequest(
      db,
      household,
      suggestion.id,
      parentId,
      "APPROVE",
      {
        credit_reward: 35,
        verification_mode: "PARENT_APPROVAL",
      }
    );
    expect(request.status).toBe("APPROVED");
    expect(createdQuest?.credit_reward).toBe(35);
    expect(createdQuest?.title).toBe("Practice guitar 15 mins");

    const quests = await getQuestsForKid(db, household, kid1Id);
    expect(quests.some((q) => q.id === createdQuest?.id)).toBe(true);
  });

  it("enforces Family Group and 1-on-1 DM messaging rules and privacy", async () => {
    const parent2Id = (
      await db.run(
        `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme)
         VALUES (?, 'Dad', 'PARENT', '👨', 'slate')`,
        household.id
      )
    ).lastInsertRowid;

    const mom = (await getProfileById(db, household.id, parentId))!;
    const dad = (await getProfileById(db, household.id, parent2Id))!;
    const aarav = (await getProfileById(db, household.id, kid1Id))!;
    const meera = (await getProfileById(db, household.id, kid2Id))!;

    // Group chat visible to everyone
    await sendFamilyMessage(db, household, aarav, "GROUP", "Can we update chores?");
    await sendFamilyMessage(db, household, mom, "GROUP", "Sure, let's check!");
    expect((await getThreadMessages(db, household, meera, "GROUP")).length).toBe(2);

    // Kid -> single Parent DM
    await sendFamilyMessage(db, household, aarav, "DIRECT", "Hi Dad, please check my plants!", dad.id);
    // Parent partner-to-partner DM
    await sendFamilyMessage(db, household, mom, "DIRECT", "Should we raise screen time price?", dad.id);

    // Aarav sees only his thread with Dad, never Mom<->Dad chat
    const aaravDadMsgs = await getThreadMessages(db, household, aarav, "DIRECT", dad.id);
    expect(aaravDadMsgs.length).toBe(1);
    expect(aaravDadMsgs[0].body).toContain("plants");

    const momDadMsgs = await getThreadMessages(db, household, mom, "DIRECT", dad.id);
    expect(momDadMsgs.length).toBe(1);
    expect(momDadMsgs[0].body).toContain("screen time");

    // Kids cannot DM siblings directly
    await expect(
      sendFamilyMessage(db, household, aarav, "DIRECT", "Hey Meera", meera.id)
    ).rejects.toThrow(/Family Group or any Parent/);
    await expect(
      getThreadMessages(db, household, aarav, "DIRECT", meera.id)
    ).rejects.toThrow(/only view direct messages with Parents/);
  });

  it("blocks recompleting a revoked chore for that day and caps Fill Water Bottles at 3x/day", async () => {
    const fillBottles = (await db.get<Quest>(
      "SELECT * FROM quests WHERE title = 'Fill Water Bottles'"
    ))!;
    expect(fillBottles.max_per_period).toBe(3);

    const day1 = new Date("2026-12-13T10:00:00Z");
    const day2 = new Date("2026-12-14T10:00:00Z");

    // 3 completions allowed per day, 4th blocked
    const l1 = await logQuestCompletion(db, household, kid1Id, fillBottles.id, undefined, day1);
    await logQuestCompletion(db, household, kid1Id, fillBottles.id, undefined, day1);
    await logQuestCompletion(db, household, kid1Id, fillBottles.id, undefined, day1);
    await expect(
      logQuestCompletion(db, household, kid1Id, fillBottles.id, undefined, day1)
    ).rejects.toThrow(/Completion limit/);

    // Parent revokes one of Kid 1's logs -> Kid 1 cannot recomplete that quest on day1
    await reviewQuestLog(db, household, l1.log.id, parentId, "REVOKE");
    const viewAfterRevoke = (
      await getQuestsForKid(db, household, kid1Id, day1)
    ).find((q) => q.id === fillBottles.id)!;
    expect(viewAfterRevoke.can_complete).toBe(false);
    expect(viewAfterRevoke.blocked_reason).toContain("Revoked");

    await expect(
      logQuestCompletion(db, household, kid1Id, fillBottles.id, undefined, day1)
    ).rejects.toThrow(/revoked by your parent/);

    // Next day resets cleanly
    const nextDay = await logQuestCompletion(db, household, kid1Id, fillBottles.id, undefined, day2);
    expect(nextDay.log.status).toBe("CREDITED");
  });

  it("assigns a unique family_code per household and looks it up cleanly", async () => {
    const found = await getHouseholdByCode(db, household.family_code);
    expect(found?.id).toBe(household.id);

    const c2 = generateFamilyCode();
    expect(c2).not.toBe(household.family_code);
    expect(c2).toMatch(/^CQ-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  });

  it("decreases lifetime_earned when a parent revokes credits and clamps at zero", async () => {
    const brushQuest = (await db.get<Quest>(
      "SELECT * FROM quests WHERE title LIKE 'Brush Teeth%'"
    ))!;

    const { log } = await logQuestCompletion(db, household, kid1Id, brushQuest.id);
    expect((await getKidWallet(db, kid1Id, household)).lifetime_earned).toBe(10);

    await reviewQuestLog(db, household, log.id, parentId, "REVOKE");
    const w = await getKidWallet(db, kid1Id, household);
    expect(w.available_credits).toBe(0);
    expect(w.lifetime_earned).toBe(0);
  });

  it("enforces default 100 minimum cash out credits and respects parent updates", async () => {
    expect(household.min_cashout_credits).toBe(100);
    await adjustCreditsManually(db, household, kid1Id, parentId, 300, "Allowance boost");
    const cashOut = (await db.get<Reward>(
      "SELECT * FROM rewards WHERE type = 'CASH_OUT'"
    ))!;

    await expect(purchaseReward(db, household, kid1Id, cashOut.id, 90)).rejects.toThrow(
      /at least 100 credits/
    );

    const ok100 = await purchaseReward(db, household, kid1Id, cashOut.id, 100);
    expect(ok100.redemption.credit_cost_snapshot).toBe(100);

    await db.run(
      "UPDATE households SET min_cashout_credits = 150 WHERE id = ?",
      household.id
    );
    const updatedHousehold = (await getHousehold(db))!;
    expect(updatedHousehold.min_cashout_credits).toBe(150);

    await expect(
      purchaseReward(db, updatedHousehold, kid1Id, cashOut.id, 100)
    ).rejects.toThrow(/at least 150 credits/);

    const ok150 = await purchaseReward(db, updatedHousehold, kid1Id, cashOut.id, 150);
    expect(ok150.redemption.credit_cost_snapshot).toBe(150);
  });

  it("requires photos for PARENT_APPROVAL check-ins and supports optional comments on both modes", async () => {
    const validPhoto =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const waterPlants = (await db.get<Quest>(
      "SELECT * FROM quests WHERE title = 'Water the Plants'"
    ))!;
    const brushTeeth = (await db.get<Quest>(
      "SELECT * FROM quests WHERE title LIKE 'Brush Teeth%'"
    ))!;

    // Compulsory photo enforcement on check-in tasks
    await expect(
      logQuestCompletion(db, household, kid1Id, waterPlants.id, "Did it!")
    ).rejects.toThrow(/At least one photo is required/);
    await expect(
      logQuestCompletion(db, household, kid1Id, waterPlants.id, "Did it!", new Date(), [])
    ).rejects.toThrow(/At least one photo is required/);

    // Invalid photo format and too many photos are rejected
    await expect(
      logQuestCompletion(db, household, kid1Id, waterPlants.id, undefined, new Date(), [
        "https://not-a-data-url.example/pic.jpg",
      ])
    ).rejects.toThrow(/Unsupported photo format/);
    await expect(
      logQuestCompletion(db, household, kid1Id, waterPlants.id, undefined, new Date(), [
        validPhoto,
        validPhoto,
        validPhoto,
        validPhoto,
      ])
    ).rejects.toThrow(/up to 3 photos/);

    // Valid photo check-in + optional comment succeeds
    const checkInRes = await logQuestCompletion(
      db,
      household,
      kid1Id,
      waterPlants.id,
      "Even wiped the tray!",
      new Date(),
      [validPhoto]
    );
    expect(checkInRes.log.status).toBe("PENDING_APPROVAL");
    expect(checkInRes.log.note).toBe("Even wiped the tray!");
    expect(JSON.parse(checkInRes.log.photos_json)).toEqual([validPhoto]);

    // Instant quest works WITHOUT photo while still saving optional comment
    const instantRes = await logQuestCompletion(
      db,
      household,
      kid1Id,
      brushTeeth.id,
      "Used mint toothpaste"
    );
    expect(instantRes.log.status).toBe("CREDITED");
    expect(instantRes.log.note).toBe("Used mint toothpaste");
    expect(JSON.parse(instantRes.log.photos_json)).toEqual([]);
  });

  it("lets kids request new rewards and lets parents price & add them to the catalog", async () => {
    const req1 = await createRewardRequest(db, household, kid1Id, {
      title: "Skateboard Stickers",
      description: "Holographic deck pack",
      icon: "🛹",
      suggested_credits: 120,
    });
    expect(req1.status).toBe("PENDING");
    expect(req1.suggested_credits).toBe(120);

    const approved = await reviewRewardRequest(
      db,
      household,
      req1.id,
      parentId,
      "APPROVE",
      {
        credit_cost: 150,
        stock: 2,
        parent_note: "Sounds fun!",
      }
    );
    expect(approved.request.status).toBe("APPROVED");
    expect(approved.createdReward?.title).toBe("Skateboard Stickers");
    expect(approved.createdReward?.credit_cost).toBe(150);
    expect(approved.createdReward?.stock).toBe(2);

    const activeRewards = await db.all<Reward>(
      "SELECT * FROM rewards WHERE household_id = ? AND is_active = 1",
      household.id
    );
    expect(activeRewards.some((r) => r.id === approved.createdReward?.id)).toBe(
      true
    );

    const req2 = await createRewardRequest(db, household, kid2Id, {
      title: "New Video Game Console",
    });
    const declined = await reviewRewardRequest(
      db,
      household,
      req2.id,
      parentId,
      "REJECT",
      { parent_note: "Too big right now" }
    );
    expect(declined.request.status).toBe("REJECTED");
    expect(declined.createdReward).toBeNull();
  });

  it("stores exact completed_at and logged_at ISO timestamps on quest logs", async () => {
    const quests = await db.all<Quest>(
      "SELECT * FROM quests WHERE household_id = ?",
      household.id
    );

    const autoQuest = quests.find((q) => q.verification_mode === "AUTO_TRUST");
    const checkInQuest = quests.find(
      (q) => q.verification_mode === "PARENT_APPROVAL"
    );
    expect(autoQuest).toBeTruthy();
    expect(checkInQuest).toBeTruthy();

    const instantTime = new Date("2026-12-13T10:15:32.456Z");
    const instantRes = await logQuestCompletion(
      db,
      household,
      kid1Id,
      autoQuest!.id,
      "All brushed",
      instantTime,
      []
    );
    expect(instantRes.log.completed_at).toBe("2026-12-13T10:15:32.456Z");
    expect(instantRes.log.logged_at).toBe("2026-12-13T10:15:32.456Z");
    expect(instantRes.log.reviewed_at).toBe("2026-12-13T10:15:32.456Z");

    const checkInTime = new Date("2026-12-13T14:27:09.123Z");
    const checkInRes = await logQuestCompletion(
      db,
      household,
      kid1Id,
      checkInQuest!.id,
      "Folded cleanly",
      checkInTime,
      [SAMPLE_PHOTO]
    );
    expect(checkInRes.log.status).toBe("PENDING_APPROVAL");
    expect(checkInRes.log.completed_at).toBe("2026-12-13T14:27:09.123Z");
    expect(checkInRes.log.logged_at).toBe("2026-12-13T14:27:09.123Z");
    expect(checkInRes.log.reviewed_at).toBeNull();
  });

  it("tracks unread message counts per profile and thread and marks read accurately", async () => {
    const mom = (await getProfileById(db, household.id, parentId))!;
    const aarav = (await getProfileById(db, household.id, kid1Id))!;
    const meera = (await getProfileById(db, household.id, kid2Id))!;

    await sendFamilyMessage(db, household, aarav, "GROUP", "Hi family!");
    await sendFamilyMessage(db, household, meera, "GROUP", "Ready for chores!");
    await sendFamilyMessage(db, household, aarav, "DIRECT", "Mom check my quest", mom.id);

    // Aarav shouldn't see his own GROUP or DM as unread, only Meera's GROUP message
    const aaravUnread = await getUnreadMessageSummary(db, household.id, aarav);
    expect(aaravUnread.group).toBe(1);
    expect(aaravUnread.total).toBe(1);

    // Mom sees both GROUP messages + Aarav's DM = 3 total
    const momUnread1 = await getUnreadMessageSummary(db, household.id, mom);
    expect(momUnread1.group).toBe(2);
    expect(momUnread1.directByPeerId[aarav.id]).toBe(1);
    expect(momUnread1.total).toBe(3);

    // Mom opens Group chat -> Group unread clears, DM unread remains 1
    await markThreadAsRead(db, household.id, mom, "GROUP");
    const momUnread2 = await getUnreadMessageSummary(db, household.id, mom);
    expect(momUnread2.group).toBe(0);
    expect(momUnread2.directByPeerId[aarav.id]).toBe(1);
    expect(momUnread2.total).toBe(1);

    // Mom opens Aarav's DM -> all unread clears to 0
    await markThreadAsRead(db, household.id, mom, "DIRECT", aarav.id);
    const momUnread3 = await getUnreadMessageSummary(db, household.id, mom);
    expect(momUnread3.total).toBe(0);
  });

  it("persists VAPID keys and upserts/reassigns mobile push subscriptions", async () => {
    const keys1 = await getOrCreateVapidKeys(db);
    const keys2 = await getOrCreateVapidKeys(db);
    expect(keys1.publicKey).toBeTruthy();
    expect(keys1.privateKey).toBeTruthy();
    expect(keys2.publicKey).toBe(keys1.publicKey);

    const endpoint = "https://fcm.googleapis.com/fcm/send/device-abc";
    await upsertPushSubscription(
      db,
      household.id,
      kid1Id,
      { endpoint, keys: { p256dh: "pk-1", auth: "auth-1" } },
      "Mobile Safari"
    );
    // Switching profile on the same phone updates endpoint ownership cleanly
    await upsertPushSubscription(
      db,
      household.id,
      parentId,
      { endpoint, keys: { p256dh: "pk-1", auth: "auth-1" } },
      "Mobile Safari"
    );

    const rows = await db.all<{ profile_id: number }>(
      "SELECT profile_id FROM push_subscriptions WHERE endpoint = ?",
      endpoint
    );
    expect(rows.length).toBe(1);
    expect(rows[0].profile_id).toBe(parentId);

    await removePushSubscription(db, parentId, endpoint);
    const afterRemove = await db.all(
      "SELECT * FROM push_subscriptions WHERE endpoint = ?",
      endpoint
    );
    expect(afterRemove.length).toBe(0);
  });

  it("supports chat photos, emoji reaction toggling, and kid nudge reminders", async () => {
    const validPhoto =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const mom = (await getProfileById(db, household.id, parentId))!;
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;
    const kid2 = (await getProfileById(db, household.id, kid2Id))!;

    const msg = await sendFamilyMessage(
      db,
      household,
      kid1,
      "DIRECT",
      "",
      mom.id,
      [validPhoto]
    );
    expect(JSON.parse(msg.photos_json)).toEqual([validPhoto]);

    // Sibling cannot react to Mom<->Kid1 DM
    await expect(
      toggleMessageReaction(db, household, kid2, msg.id, "❤️")
    ).rejects.toThrow(/Forbidden/i);

    const added = await toggleMessageReaction(db, household, mom, msg.id, "❤️");
    expect(added.added).toBe(true);
    const thread = await getThreadMessages(db, household, kid1, "DIRECT", mom.id);
    expect(thread[0].reactions).toEqual([
      {
        emoji: "❤️",
        count: 1,
        reactedByMe: false,
        reactorNames: ["Mom"],
      },
    ]);

    const removed = await toggleMessageReaction(db, household, mom, msg.id, "❤️");
    expect(removed.added).toBe(false);
    const threadAfter = await getThreadMessages(db, household, kid1, "DIRECT", mom.id);
    expect(threadAfter[0].reactions).toEqual([]);

    const { reminder, remainingTitles } = await createKidReminder(
      db,
      household,
      mom,
      kid1.id
    );
    expect(reminder.remaining_count).toBeGreaterThan(0);
    expect(remainingTitles.length).toBeGreaterThan(0);
    const reminders = await getKidReminders(db, household.id, kid1.id);
    expect(reminders.length).toBe(1);
    expect(reminders[0].parent_name).toBe("Mom");
  });

  it("strips base64 photo blobs into URL references and detects dashboard version changes", async () => {
    const refsJson = toPhotoUrlReferences(
      "quest-log",
      42,
      JSON.stringify([SAMPLE_PHOTO, SAMPLE_PHOTO])
    );
    expect(JSON.parse(refsJson)).toEqual([
      "/api/photos/quest-log/42?i=0",
      "/api/photos/quest-log/42?i=1",
    ]);

    const kid1 = (await getProfileById(db, household.id, kid1Id))!;
    const v1 = await getDashboardVersionStamp(db, household, kid1, null);
    const v2 = await getDashboardVersionStamp(db, household, kid1, null);
    expect(v1).toBe(v2);

    const quest = (await db.get<Quest>(
      "SELECT * FROM quests WHERE household_id = ? LIMIT 1",
      household.id
    ))!;
    await logQuestCompletion(db, household, kid1.id, quest.id, "Clean!", new Date(), [
      SAMPLE_PHOTO,
    ]);
    const v3 = await getDashboardVersionStamp(db, household, kid1, null);
    expect(v3).not.toBe(v1);

    const mv1 = await getMessagesVersionStamp(db, household.id, kid1.id, "GROUP", null);
    const msg = await sendFamilyMessage(db, household, kid1, "GROUP", "Hello");
    const mv2 = await getMessagesVersionStamp(db, household.id, kid1.id, "GROUP", null);
    expect(mv2).not.toBe(mv1);
    await toggleMessageReaction(db, household, kid1, msg.id, "👍");
    const mv3 = await getMessagesVersionStamp(db, household.id, kid1.id, "GROUP", null);
    expect(mv3).not.toBe(mv2);

    const sv1 = await getSessionVersionStamp(db, household, kid1.id, null);
    const sv2 = await getSessionVersionStamp(db, household, kid1.id, kid1.id);
    expect(sv2).not.toBe(sv1);
  });

  it("supports awarding partial credits on parent-reviewed quests and revokes exact partial amount", async () => {
    const checkInQuest = (await db.get<Quest>(
      "SELECT * FROM quests WHERE household_id = ? AND verification_mode = 'PARENT_APPROVAL' LIMIT 1",
      household.id
    ))!;
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;
    const startWallet = await getKidWallet(db, kid1.id, household);

    const { log } = await logQuestCompletion(
      db,
      household,
      kid1.id,
      checkInQuest.id,
      "Did half of it",
      new Date(),
      [SAMPLE_PHOTO]
    );
    expect(log.status).toBe("PENDING_APPROVAL");

    await expect(
      reviewQuestLog(db, household, log.id, parentId, "APPROVE", 0)
    ).rejects.toThrow(/between 1 and/i);
    await expect(
      reviewQuestLog(
        db,
        household,
        log.id,
        parentId,
        "APPROVE",
        checkInQuest.credit_reward + 5
      )
    ).rejects.toThrow(/between 1 and/i);

    const partialAward = Math.max(1, Math.floor(checkInQuest.credit_reward / 2));
    const reviewed = await reviewQuestLog(
      db,
      household,
      log.id,
      parentId,
      "APPROVE",
      partialAward
    );
    expect(reviewed.status).toBe("CREDITED");
    expect(reviewed.credits_awarded).toBe(partialAward);

    const afterPartial = await getKidWallet(db, kid1.id, household);
    expect(afterPartial.available_credits).toBe(
      startWallet.available_credits + partialAward
    );

    const revoked = await reviewQuestLog(db, household, log.id, parentId, "REVOKE");
    expect(revoked.status).toBe("REVOKED");
    const afterRevoke = await getKidWallet(db, kid1.id, household);
    expect(afterRevoke.available_credits).toBe(startWallet.available_credits);
  });

  it("lets parents and kids schedule timed reminders (e.g. 20 mins before class), claims pushes atomically, and enforces kid ownership", async () => {
    const parent = (await getProfileById(db, household.id, parentId))!;
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;
    const kid2 = (await getProfileById(db, household.id, kid2Id))!;

    const baseNow = new Date("2026-12-18T09:00:00.000Z");
    const classEvent = new Date("2026-12-18T10:30:00.000Z"); // alert at 10:10:00Z

    const vBefore = await getDashboardVersionStamp(db, household, kid1, null, baseNow);

    // Parent creates reminder 20 mins before class
    const { reminder: classRem } = await createScheduledKidReminder(
      db,
      household,
      parent,
      {
        kidId: kid1.id,
        title: "Math Class",
        eventAtIso: classEvent.toISOString(),
        leadMinutes: 20,
        note: "Pack geometry set and leave on time",
        now: baseNow,
      }
    );
    expect(classRem.title).toBe("Math Class");
    expect(classRem.lead_minutes).toBe(20);
    expect(classRem.remind_at).toBe("2026-12-18T10:10:00.000Z");
    expect(classRem.push_sent_at).toBeNull();
    expect(classRem.creator_role).toBe("PARENT");

    // Kid sets self-reminder 15 mins before practice
    const practiceEvent = new Date("2026-12-18T12:00:00.000Z");
    const { reminder: selfRem } = await createScheduledKidReminder(
      db,
      household,
      kid1,
      {
        kidId: kid1.id,
        title: "Piano Practice",
        eventAtIso: practiceEvent.toISOString(),
        leadMinutes: 15,
        now: baseNow,
      }
    );
    expect(selfRem.remind_at).toBe("2026-12-18T11:45:00.000Z");
    expect(selfRem.creator_role).toBe("KID");

    // Kid cannot set reminder for sibling
    await expect(
      createScheduledKidReminder(db, household, kid1, {
        kidId: kid2.id,
        title: "Forbidden",
        eventAtIso: practiceEvent.toISOString(),
        leadMinutes: 10,
        now: baseNow,
      })
    ).rejects.toThrow(/only set reminders for themselves/i);

    // Past reminder trigger is rejected
    await expect(
      createScheduledKidReminder(db, household, parent, {
        kidId: kid1.id,
        title: "Missed Bus",
        eventAtIso: new Date("2026-12-18T08:00:00.000Z").toISOString(),
        leadMinutes: 10,
        now: baseNow,
      })
    ).rejects.toThrow(/already in the past/i);

    const vAfterCreate = await getDashboardVersionStamp(db, household, kid1, null, baseNow);
    expect(vAfterCreate).not.toBe(vBefore);

    // Nothing due yet at 10:05
    const dueEarly = await claimDueRemindersForPush(
      db,
      household.id,
      new Date("2026-12-18T10:05:00.000Z")
    );
    expect(dueEarly).toHaveLength(0);

    // Version stamp flips at 10:10 before push claim
    const vDuePending = await getDashboardVersionStamp(
      db,
      household,
      kid1,
      null,
      new Date("2026-12-18T10:10:00.000Z")
    );
    expect(vDuePending).not.toBe(vAfterCreate);

    // Claimed once atomically at 10:10
    const dueFirst = await claimDueRemindersForPush(
      db,
      household.id,
      new Date("2026-12-18T10:10:00.000Z")
    );
    expect(dueFirst).toHaveLength(1);
    expect(dueFirst[0].id).toBe(classRem.id);

    const dueSecond = await claimDueRemindersForPush(
      db,
      household.id,
      new Date("2026-12-18T10:11:00.000Z")
    );
    expect(dueSecond).toHaveLength(0);

    // Both kid and household queries return both active reminders ordered soonest first
    const kidList = await getKidReminders(db, household.id, kid1.id);
    expect(kidList.map((r) => r.id)).toEqual([classRem.id, selfRem.id]);
    const houseList = await getHouseholdReminders(db, household.id);
    expect(houseList.map((r) => r.id)).toEqual([classRem.id, selfRem.id]);

    // Sibling cannot dismiss kid1's reminder
    await expect(
      dismissKidReminder(db, household.id, kid2, selfRem.id, baseNow)
    ).rejects.toThrow(/only dismiss their own/i);

    // Kid1 dismisses selfRem; parent dismisses classRem
    await dismissKidReminder(db, household.id, kid1, selfRem.id, baseNow);
    const afterOneDismiss = await getKidReminders(db, household.id, kid1.id);
    expect(afterOneDismiss.map((r) => r.id)).toEqual([classRem.id]);
    await dismissKidReminder(db, household.id, parent, classRem.id, baseNow);
    expect(await getHouseholdReminders(db, household.id)).toHaveLength(0);
  });

  it("cleanly migrates a pre-reminder-upgrade database without failing on missing columns", async () => {
    const fs = await import("node:fs");
    const { createClient } = await import("@libsql/client");
    const tmpPath = `/tmp/chorequest-legacy-mig-${Date.now()}.db`;
    try {
      const legacyClient = createClient({ url: `file:${tmpPath}` });
      await legacyClient.executeMultiple(`
        CREATE TABLE households (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          icon TEXT NOT NULL DEFAULT '🏆',
          family_code TEXT NOT NULL UNIQUE,
          currency_code TEXT NOT NULL DEFAULT 'INR',
          currency_symbol TEXT NOT NULL DEFAULT '₹',
          rate_credits INTEGER NOT NULL DEFAULT 100,
          rate_money_minor INTEGER NOT NULL DEFAULT 5000,
          min_cashout_credits INTEGER NOT NULL DEFAULT 100,
          timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE profiles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          household_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          role TEXT NOT NULL,
          pin_hash TEXT,
          avatar_emoji TEXT NOT NULL DEFAULT '⭐',
          color_theme TEXT,
          bonus_muted_until TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE kid_reminders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          household_id INTEGER NOT NULL,
          kid_id INTEGER NOT NULL,
          parent_id INTEGER NOT NULL,
          message TEXT NOT NULL,
          remaining_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO households (id, name, family_code) VALUES (1, 'Legacy Home', 'CQ-LEG1-TEST');
        INSERT INTO profiles (id, household_id, name, role) VALUES (1, 1, 'Mom', 'PARENT'), (2, 1, 'Kid', 'KID');
        INSERT INTO kid_reminders (id, household_id, kid_id, parent_id, message, remaining_count)
          VALUES (1, 1, 2, 1, 'Legacy 1-tap reminder', 2);
      `);
      legacyClient.close();

      const upgraded = await createDatabase(tmpPath);
      try {
        const legacyHousehold = (await getHousehold(upgraded))!;
        const legacyKid = (await getProfileById(upgraded, legacyHousehold.id, 2))!;
        const list = await getKidReminders(upgraded, legacyHousehold.id, legacyKid.id);
        expect(list).toHaveLength(1);
        expect(list[0].message).toBe("Legacy 1-tap reminder");
        expect(list[0].push_sent_at).not.toBeNull();
        expect(list[0].dismissed_at).toBeNull();
        // Ensure due claim skips legacy 1-tap reminders cleanly
        const due = await claimDueRemindersForPush(upgraded, legacyHousehold.id);
        expect(due).toHaveLength(0);
      } finally {
        upgraded.close();
      }
    } finally {
      for (const suffix of ["", "-wal", "-shm"]) {
        try {
          fs.unlinkSync(`${tmpPath}${suffix}`);
        } catch {
          // ignore
        }
      }
    }
  });

  it("automatically awards free daily streak credits (capped at 30/day) once per local day", async () => {
    const autoHabit = (await db.get<Quest>(
      "SELECT * FROM quests WHERE household_id = ? AND cadence = 'DAILY' AND verification_mode = 'AUTO_TRUST' LIMIT 1",
      household.id
    ))!;
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;

    // No streak yet -> null
    expect(
      await awardDailyStreakBonusIfEligible(db, household, kid1.id, new Date("2026-12-18T10:00:00Z"))
    ).toBeNull();

    // Complete 3 consecutive days (Dec 16, 17, 18) -> 3-day streak
    for (const day of ["2026-12-16", "2026-12-17", "2026-12-18"]) {
      await logQuestCompletion(db, household, kid1.id, autoHabit.id, undefined, new Date(`${day}T06:00:00Z`));
    }
    const beforeClaim = await getKidWallet(db, kid1.id, household, new Date("2026-12-18T10:00:00Z"));
    expect(beforeClaim.streak_days).toBe(3);

    const claim1 = await awardDailyStreakBonusIfEligible(
      db,
      household,
      kid1.id,
      new Date("2026-12-18T10:00:00Z")
    );
    expect(claim1).toEqual({ credits: 3, streakDays: 3, dayKey: "2026-12-18" });

    // Second check on same local day does not double-award
    const claim2 = await awardDailyStreakBonusIfEligible(
      db,
      household,
      kid1.id,
      new Date("2026-12-18T14:00:00Z")
    );
    expect(claim2).toBeNull();

    const afterClaim = await getKidWallet(db, kid1.id, household, new Date("2026-12-18T10:00:00Z"));
    // 30 + 3 = 33 cr (₹16.50) -> rounds UP to 34 cr (₹17)
    expect(afterClaim.available_credits).toBe(beforeClaim.available_credits + 4);
    expect(afterClaim.available_money_minor).toBe(1700);

    // Build a 35-day streak for kid2 -> capped at 30/day!
    const kid2 = (await getProfileById(db, household.id, kid2Id))!;
    for (let i = 0; i < 35; i++) {
      const d = new Date(Date.UTC(2026, 11, 18 - i, 6, 0, 0));
      const dk = d.toISOString().slice(0, 10);
      await db.run(
        `INSERT INTO quest_logs (household_id, quest_id, kid_id, period_key, status, credits_awarded)
         VALUES (?, ?, ?, ?, 'CREDITED', 10)`,
        household.id,
        autoHabit.id,
        kid2.id,
        dk
      );
    }
    const capped = await awardDailyStreakBonusIfEligible(
      db,
      household,
      kid2.id,
      new Date("2026-12-18T10:00:00Z")
    );
    expect(capped?.streakDays).toBe(35);
    expect(capped?.credits).toBe(30);
  });

  it("lets kids lock savings away from shop spending and unlock cleanly without inflating lifetime_earned", async () => {
    await adjustCreditsManually(db, household, kid1Id, parentId, 120, "Gift");
    const locked = await updateLockedSavings(db, household, kid1Id, "LOCK", 80);
    expect(locked.available_credits).toBe(40);
    expect(locked.locked_credits).toBe(80);
    expect(locked.saved_credits).toBe(120);
    expect(locked.lifetime_earned).toBe(120);

    // Cannot lock more than unlocked spendable balance
    await expect(
      updateLockedSavings(db, household, kid1Id, "LOCK", 50)
    ).rejects.toThrow(/only have 40/i);

    // Cannot spend locked credits in Reward Shop
    const rRes = await db.run(
      `INSERT INTO rewards (household_id, title, description, icon, type, credit_cost)
       VALUES (?, 'Board Game', 'Fun', '🎲', 'ITEM_OR_PRIVILEGE', 75)`,
      household.id
    );
    await expect(
      purchaseReward(db, household, kid1Id, rRes.lastInsertRowid)
    ).rejects.toThrow(/not enough/i);

    // Unlock restores full spendable balance without inflating lifetime_earned
    const unlocked = await updateLockedSavings(db, household, kid1Id, "UNLOCK");
    expect(unlocked.available_credits).toBe(120);
    expect(unlocked.locked_credits).toBe(0);
    expect(unlocked.saved_credits).toBe(120);
    expect(unlocked.lifetime_earned).toBe(120);
  });

  it("awards Early Bird bonus credits only before cutoff and supports recurring reminders + weekly digest", async () => {
    const parent = (await getProfileById(db, household.id, parentId))!;
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;

    const ebCfg = parseEarlyBirdConfig("09:00", 5);
    expect(ebCfg).toEqual({ early_bird_cutoff: "09:00", early_bird_bonus: 5 });

    const ebAuto = await db.run(
      `INSERT INTO quests (household_id, title, description, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period, early_bird_cutoff, early_bird_bonus)
       VALUES (?, 'Morning Stretch', '', '🌅', 'HABIT', 10, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 2, '09:00', 5)`,
      household.id
    );
    const ebCheckIn = await db.run(
      `INSERT INTO quests (household_id, title, description, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period, early_bird_cutoff, early_bird_bonus)
       VALUES (?, 'Pack School Bag', '', '🎒', 'CHORE', 20, 'PARENT_APPROVAL', 'PERSONAL', 'DAILY', 1, '09:00', 8)`,
      household.id
    );

    // 08:30 AM Asia/Kolkata = 03:00:00Z -> gets +5 Early Bird
    const morning = new Date("2026-12-18T03:00:00.000Z");
    const earlyRun = await logQuestCompletion(db, household, kid1.id, ebAuto.lastInsertRowid, undefined, morning);
    expect(earlyRun.log.credits_awarded).toBe(15);
    expect(earlyRun.log.early_bird_awarded).toBe(5);

    // 09:30 AM Asia/Kolkata = 04:00:00Z -> base 10 only
    const late = new Date("2026-12-18T04:00:00.000Z");
    const lateRun = await logQuestCompletion(db, household, kid1.id, ebAuto.lastInsertRowid, undefined, late);
    expect(lateRun.log.credits_awarded).toBe(10);
    expect(lateRun.log.early_bird_awarded).toBe(0);

    // Parent check-in submitted at 08:30 -> full approve awards 20 + 8 = 28
    const ciRun = await logQuestCompletion(db, household, kid1.id, ebCheckIn.lastInsertRowid, "Done early", morning, [SAMPLE_PHOTO]);
    expect(ciRun.log.early_bird_awarded).toBe(8);
    const approvedCi = await reviewQuestLog(db, household, ciRun.log.id, parent.id, "APPROVE");
    expect(approvedCi.credits_awarded).toBe(28);

    // Weekday recurring reminder on Friday -> "next" jumps to Monday preserving local clock
    // Friday Dec 18, 2026 16:00 Asia/Kolkata = 10:30:00Z
    const friEvent = new Date("2026-12-18T10:30:00.000Z");
    const { reminder: recRem } = await createScheduledKidReminder(db, household, parent, {
      kidId: kid1.id,
      title: "Coding Class",
      eventAtIso: friEvent.toISOString(),
      leadMinutes: 20,
      repeatRule: "WEEKDAYS",
      now: new Date("2026-12-18T09:00:00.000Z"),
    });
    expect(recRem.repeat_rule).toBe("WEEKDAYS");

    const rolled = await dismissKidReminder(
      db,
      household.id,
      kid1,
      recRem.id,
      new Date("2026-12-18T10:15:00.000Z"),
      "next",
      household.timezone
    );
    expect(rolled.rolledNext).toBe(true);
    const updatedList = await getKidReminders(db, household.id, kid1.id);
    expect(updatedList).toHaveLength(1);
    // Monday Dec 21, 2026 16:00 Asia/Kolkata = 10:30:00Z; remind_at = 10:10:00Z
    expect(updatedList[0].event_at).toBe("2026-12-21T10:30:00.000Z");
    expect(updatedList[0].remind_at).toBe("2026-12-21T10:10:00.000Z");

    // Auto-roll expired recurring reminders when event_at + 2h has elapsed
    const rolledAuto = await rollExpiredRecurringReminders(
      db,
      household,
      new Date("2026-12-21T13:00:00.000Z")
    );
    expect(rolledAuto).toBe(1);
    const afterAutoRoll = await getKidReminders(db, household.id, kid1.id);
    expect(afterAutoRoll[0].event_at).toBe("2026-12-22T10:30:00.000Z");

    // Weekly digest summarizes earned & early birds cleanly
    const kid2 = (await getProfileById(db, household.id, kid2Id))!;
    const digest = await getFamilyWeeklyDigest(db, household, [kid1, kid2], new Date("2026-12-18T11:00:00Z"));
    expect(digest.total_quests_7d).toBeGreaterThanOrEqual(3);
    expect(digest.total_early_birds_7d).toBe(2);
    expect(digest.kids[0].earned_7d).toBeGreaterThanOrEqual(15 + 10 + 28);
  });

  it("lets kids set personal daily, weekly, monthly, and custom credit goals without awarding bonus credits", async () => {
    const parent = (await getProfileById(db, household.id, parentId))!;
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;

    // Seed an adjustment on Dec 10 and another on Dec 18 (today in Asia/Kolkata)
    await db.run(
      `INSERT INTO credit_ledger (household_id, kid_id, entry_type, available_delta, escrow_delta, description, created_at)
       VALUES (?, ?, 'EARN', 35, 0, 'Dec 10 chore', '2026-12-10 08:00:00'),
              (?, ?, 'EARN', 60, 0, 'Dec 18 chore', '2026-12-18 08:00:00')`,
      household.id,
      kid1.id,
      household.id,
      kid1.id
    );

    const nowDec18 = new Date("2026-12-18T10:00:00.000Z");

    const dailyGoal = await createKidCreditGoal(db, household, kid1, {
      periodType: "DAILY",
      targetCredits: 50,
      now: nowDec18,
    });
    const weeklyGoal = await createKidCreditGoal(db, household, kid1, {
      title: "Week Push",
      periodType: "WEEKLY",
      targetCredits: 100,
      now: nowDec18,
    });
    const monthlyGoal = await createKidCreditGoal(db, household, kid1, {
      periodType: "MONTHLY",
      targetCredits: 95,
      now: nowDec18,
    });
    const customGoal = await createKidCreditGoal(db, household, kid1, {
      title: "Mid-Dec Sprint",
      periodType: "CUSTOM",
      targetCredits: 80,
      startDayKey: "2026-12-09",
      endDayKey: "2026-12-19",
      now: nowDec18,
    });

    // Parent cannot create a kid personal credit goal
    await expect(
      createKidCreditGoal(db, household, parent, {
        periodType: "DAILY",
        targetCredits: 20,
      })
    ).rejects.toThrow(/only kids/i);

    // Invalid custom date range rejected
    await expect(
      createKidCreditGoal(db, household, kid1, {
        periodType: "CUSTOM",
        targetCredits: 40,
        startDayKey: "2026-12-20",
        endDayKey: "2026-12-10",
      })
    ).rejects.toThrow(/cannot be after/i);

    const progress = await getKidCreditGoalsWithProgress(db, household, kid1.id, nowDec18);
    const byId = new Map(progress.map((g) => [g.id, g]));

    // Daily goal sees Dec 18 only (60 >= 50 -> completed!)
    expect(byId.get(dailyGoal.id)?.earned_credits).toBe(60);
    expect(byId.get(dailyGoal.id)?.is_completed).toBe(true);
    expect(byId.get(dailyGoal.id)?.progress_pct).toBe(100);

    // Weekly goal sees Dec 14..Dec 20 (60 / 100 = 60%)
    expect(byId.get(weeklyGoal.id)?.earned_credits).toBe(60);
    expect(byId.get(weeklyGoal.id)?.is_completed).toBe(false);
    expect(byId.get(weeklyGoal.id)?.progress_pct).toBe(60);

    // Monthly & custom goals see BOTH Dec 10 (35) + Dec 18 (60) = 95!
    expect(byId.get(monthlyGoal.id)?.earned_credits).toBe(95);
    expect(byId.get(monthlyGoal.id)?.is_completed).toBe(true);
    expect(byId.get(customGoal.id)?.earned_credits).toBe(95);
    expect(byId.get(customGoal.id)?.is_completed).toBe(true);

    // Reaching 3 completed goals gives ZERO extra bonus credits
    const walletAfterGoals = await getKidWallet(db, kid1.id, household, nowDec18);
    expect(walletAfterGoals.available_credits).toBe(95);

    await deleteKidCreditGoal(db, household.id, kid1, customGoal.id);
    const afterDel = await getKidCreditGoalsWithProgress(db, household, kid1.id, nowDec18);
    expect(afterDel).toHaveLength(3);
  });

  it("bridges streak across historical sick/vacation pauses and pauses daily streak bonus payout", async () => {
    const { db, household, parentId, kid1Id, kid2Id } = await setupTestContext();

    // Pure helper check: Mon completed, Tue-Wed frozen, Thu completed, Fri grace -> 2-day streak (NOT 4, NOT 1)
    const expanded = expandDateRangesToKeys(
      [{ start_day_key: "2026-12-15", end_day_key: "2026-12-18" }],
      "2026-12-16"
    );
    expect(expanded).toEqual(["2026-12-15", "2026-12-16"]);
    expect(
      computeStreak(["2026-12-14", "2026-12-17"], "2026-12-18", [
        "2026-12-15",
        "2026-12-16",
      ])
    ).toBe(2);

    // Without freeze, gap breaks the streak to 1
    expect(computeStreak(["2026-12-14", "2026-12-17"], "2026-12-18", [])).toBe(1);

    // Create a daily quest and seed completed logs on Dec 14 and Dec 17
    const qRes = await db.run(
      `INSERT INTO quests (
         household_id, title, description, icon, category, credit_reward,
         verification_mode, scope, cadence, max_per_period
       ) VALUES (?, 'Brush Teeth', '', '🦷', 'HABIT', 10, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 2)`,
      household.id
    );
    const questId = qRes.lastInsertRowid;
    await db.run(
      `INSERT INTO quest_logs (household_id, quest_id, kid_id, period_key, status, credits_awarded)
       VALUES (?, ?, ?, '2026-12-14', 'CREDITED', 10), (?, ?, ?, '2026-12-17', 'CREDITED', 10)`,
      household.id,
      questId,
      kid1Id,
      household.id,
      questId,
      kid1Id
    );

    // Pause validation rejects end < start and > 60 days
    await expect(
      createStreakPauses(db, household, parentId, {
        kidId: kid1Id,
        startDayKey: "2026-12-20",
        endDayKey: "2026-12-18",
        reason: "SICK",
      })
    ).rejects.toThrow(/after start date/i);
    await expect(
      createStreakPauses(db, household, parentId, {
        kidId: kid1Id,
        startDayKey: "2026-10-01",
        endDayKey: "2026-12-18",
        reason: "VACATION",
      })
    ).rejects.toThrow(/60 days/i);

    // Parent freezes Tue-Wed (Dec 15-16) for kid1 -> historical gap bridged permanently!
    const createdHistorical = await createStreakPauses(db, household, parentId, {
      kidId: kid1Id,
      startDayKey: "2026-12-15",
      endDayKey: "2026-12-16",
      reason: "SICK",
      note: "Fever rest days",
    });
    expect(createdHistorical).toHaveLength(1);

    const dec18 = new Date("2026-12-18T12:00:00+05:30");
    const walletDec18 = await getKidWallet(db, kid1Id, household, dec18);
    expect(walletDec18.streak_days).toBe(2);
    expect(walletDec18.is_streak_frozen).toBe(false);

    // Active vacation pause covering ALL kids on Dec 18..Dec 20
    const familyPauses = await createStreakPauses(db, household, parentId, {
      kidId: "ALL",
      startDayKey: "2026-12-18",
      endDayKey: "2026-12-20",
      reason: "VACATION",
      note: "Goa trip",
    });
    expect(familyPauses).toHaveLength(2);

    const active = await getActiveStreakPauseForKid(
      db,
      household.id,
      kid1Id,
      "2026-12-18"
    );
    expect(active?.reason).toBe("VACATION");

    const frozenWallet = await getKidWallet(db, kid1Id, household, dec18);
    expect(frozenWallet.is_streak_frozen).toBe(true);
    expect(frozenWallet.streak_days).toBe(2);

    // Daily free streak bonus payout is paused during active freeze!
    const payoutWhilePaused = await awardDailyStreakBonusIfEligible(
      db,
      household,
      kid1Id,
      dec18
    );
    expect(payoutWhilePaused).toBeNull();

    // Resume kid1 early -> no longer frozen, payout works immediately
    const kid1VacPause = familyPauses.find((p) => p.kid_id === kid1Id)!;
    await deleteStreakPause(db, household.id, kid1VacPause.id);
    const activeAfterResume = await getActiveStreakPauseForKid(
      db,
      household.id,
      kid1Id,
      "2026-12-18"
    );
    expect(activeAfterResume).toBeNull();

    const payoutAfterResume = await awardDailyStreakBonusIfEligible(
      db,
      household,
      kid1Id,
      dec18
    );
    expect(payoutAfterResume?.credits).toBe(2);

    // kid2's vacation pause is still listed
    const remaining = await listStreakPausesForHousehold(
      db,
      household.id,
      "2026-12-18"
    );
    expect(remaining.some((p) => p.kid_id === kid2Id)).toBe(true);
    expect(remaining.some((p) => p.kid_id === kid1Id)).toBe(false);
  });

  it("claims 5h+ overdue parent review items across check-ins, bonuses, quest ideas, and reward ideas exactly once", async () => {
    const { db, household, parentId, kid1Id } = await setupTestContext();
    const parent = (await getProfileById(db, household.id, parentId))!;
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;

    const qRes = await db.run(
      `INSERT INTO quests (
         household_id, title, description, icon, category, credit_reward,
         verification_mode, scope, cadence, max_per_period
       ) VALUES (?, 'Clean Room', '', '🧹', 'CHORE', 20, 'PARENT_APPROVAL', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );
    const questId = qRes.lastInsertRowid;

    const now = new Date("2026-12-20T12:00:00Z");
    const sixHoursAgoSql = "2026-12-20 06:00:00";
    const twoHoursAgoSql = "2026-12-20 10:00:00";

    // 1. Overdue pending quest check-in (6h old)
    const logRes = await db.run(
      `INSERT INTO quest_logs (
         household_id, quest_id, kid_id, period_key, status, credits_awarded, logged_at
       ) VALUES (?, ?, ?, '2026-12-20', 'PENDING_APPROVAL', 0, ?)`,
      household.id,
      questId,
      kid1.id,
      sixHoursAgoSql
    );
    const logId = logRes.lastInsertRowid;

    // 2. Overdue bonus request (6h old)
    const bRes = await db.run(
      `INSERT INTO bonus_requests (
         household_id, kid_id, title, reason, requested_credits, status, created_at
       ) VALUES (?, ?, 'Extra Folding', 'Helped fold laundry', 15, 'PENDING', ?)`,
      household.id,
      kid1.id,
      sixHoursAgoSql
    );
    const bonusId = bRes.lastInsertRowid;

    // 3. Overdue quest idea (6h old)
    const qrRes = await db.run(
      `INSERT INTO quest_requests (
         household_id, kid_id, title, category, suggested_cadence, suggested_scope, status, created_at
       ) VALUES (?, ?, 'Feed Dog', 'CHORE', 'DAILY', 'PERSONAL', 'PENDING', ?)`,
      household.id,
      kid1.id,
      sixHoursAgoSql
    );
    const qReqId = qrRes.lastInsertRowid;

    // 4. Overdue reward idea (6h old)
    const rrRes = await db.run(
      `INSERT INTO reward_requests (
         household_id, kid_id, title, suggested_credits, status, created_at
       ) VALUES (?, ?, 'Pizza Night', 120, 'PENDING', ?)`,
      household.id,
      kid1.id,
      sixHoursAgoSql
    );
    const rReqId = rrRes.lastInsertRowid;

    // 5. Recent bonus request (2h old -> must NOT be overdue)
    await db.run(
      `INSERT INTO bonus_requests (
         household_id, kid_id, title, reason, requested_credits, status, created_at
       ) VALUES (?, ?, 'Recent Bonus', '', 5, 'PENDING', ?)`,
      household.id,
      kid1.id,
      twoHoursAgoSql
    );

    const beforeClaim = await getDashboardVersionStamp(
      db,
      household,
      parent,
      null,
      new Date("2026-12-20T09:00:00Z")
    );
    const atSixHours = await getDashboardVersionStamp(
      db,
      household,
      parent,
      null,
      now
    );
    expect(atSixHours).not.toBe(beforeClaim);

    const claimed = await claimOverdueParentReviewItems(db, household.id, now);
    expect(claimed.total).toBe(4);
    expect(claimed.questCheckIns.map((i) => i.id)).toEqual([logId]);
    expect(claimed.bonusRequests.map((i) => i.id)).toEqual([bonusId]);
    expect(claimed.questIdeas.map((i) => i.id)).toEqual([qReqId]);
    expect(claimed.rewardIdeas.map((i) => i.id)).toEqual([rReqId]);
    expect(claimed.summaryText).toContain("Clean Room");
    expect(claimed.summaryText).toContain("Extra Folding");
    expect(claimed.summaryText).toContain("Feed Dog");
    expect(claimed.summaryText).toContain("Pizza Night");
    expect(claimed.summaryText).not.toContain("Recent Bonus");

    // Claiming again returns 0 (no duplicate push spam)
    const claimedAgain = await claimOverdueParentReviewItems(db, household.id, now);
    expect(claimedAgain.total).toBe(0);

    // Summary still reflects all 4 unreviewed overdue items for the UI
    const summaryBeforeReview = await getOverdueParentReviewSummary(
      db,
      household.id,
      now
    );
    expect(summaryBeforeReview.total).toBe(4);

    // Approving one drops it from the overdue summary
    await db.run(
      "UPDATE bonus_requests SET status = 'APPROVED' WHERE id = ?",
      bonusId
    );
    const summaryAfterReview = await getOverdueParentReviewSummary(
      db,
      household.id,
      now
    );
    expect(summaryAfterReview.total).toBe(3);
  });

  it("saves optional parent rejection explanation note without overwriting kid note", async () => {
    const { db, household, parentId, kid1Id } = await setupTestContext();

    const qRes = await db.run(
      `INSERT INTO quests (
         household_id, title, description, icon, category, credit_reward,
         verification_mode, scope, cadence, max_per_period
       ) VALUES (?, 'Fold Clothes', '', '🧺', 'CHORE', 20, 'PARENT_APPROVAL', 'PERSONAL', 'DAILY', 2)`,
      household.id
    );
    const questId = qRes.lastInsertRowid;

    const logWithKidNote = await db.run(
      `INSERT INTO quest_logs (
         household_id, quest_id, kid_id, period_key, status, credits_awarded, note
       ) VALUES (?, ?, ?, '2026-12-20', 'PENDING_APPROVAL', 0, 'Finished folding!')`,
      household.id,
      questId,
      kid1Id
    );
    const logWithoutParentNote = await db.run(
      `INSERT INTO quest_logs (
         household_id, quest_id, kid_id, period_key, status, credits_awarded, note
       ) VALUES (?, ?, ?, '2026-12-20', 'PENDING_APPROVAL', 0, 'Second try')`,
      household.id,
      questId,
      kid1Id
    );

    const rejectedWithReason = await reviewQuestLog(
      db,
      household,
      logWithKidNote.lastInsertRowid,
      parentId,
      "REJECT",
      undefined,
      "  Photo was blurry, please send a clearer one  "
    );
    expect(rejectedWithReason.status).toBe("REJECTED");
    expect(rejectedWithReason.note).toBe("Finished folding!");
    expect(rejectedWithReason.parent_note).toBe(
      "Photo was blurry, please send a clearer one"
    );

    const rejectedWithoutReason = await reviewQuestLog(
      db,
      household,
      logWithoutParentNote.lastInsertRowid,
      parentId,
      "REJECT"
    );
    expect(rejectedWithoutReason.status).toBe("REJECTED");
    expect(rejectedWithoutReason.note).toBe("Second try");
    expect(rejectedWithoutReason.parent_note).toBeNull();
  });

  it("always rounds total credits UP to whole rupees when converted amount has decimals", async () => {
    // User's example rate: 5 credits = ₹1 (100 minor units)
    expect(computeRoundUpToWholeMajor(50, 5, 100)).toEqual({
      bonusCredits: 0,
      roundedCredits: 50,
      targetMajor: 10,
      targetMinor: 1000,
    });
    expect(computeRoundUpToWholeMajor(51, 5, 100)).toEqual({
      bonusCredits: 4,
      roundedCredits: 55,
      targetMajor: 11,
      targetMinor: 1100,
    });
    expect(computeRoundUpToWholeMajor(52, 5, 100)).toEqual({
      bonusCredits: 3,
      roundedCredits: 55,
      targetMajor: 11,
      targetMinor: 1100,
    });
    // Zero and negative debt never round up
    expect(computeRoundUpToWholeMajor(0, 5, 100).bonusCredits).toBe(0);
    expect(computeRoundUpToWholeMajor(-12, 5, 100).bonusCredits).toBe(0);

    // End-to-end across additions using 5 credits = ₹1
    const { db, household, parentId, kid1Id } = await setupTestContext();
    await db.run(
      "UPDATE households SET rate_credits = 5, rate_money_minor = 100 WHERE id = ?",
      household.id
    );
    const updatedHousehold = (await getHousehold(db))!;

    // Start with exact 50 credits (₹10) -> stays 50
    await adjustCreditsManually(db, updatedHousehold, kid1Id, parentId, 50, "Start");
    expect((await getKidWallet(db, kid1Id, updatedHousehold)).available_credits).toBe(50);

    // Add +2 -> total 52 (₹10.40) -> rounds UP to 55 (₹11) with +3 ROUND_UP entry
    await adjustCreditsManually(db, updatedHousehold, kid1Id, parentId, 2, "Small bonus");
    const afterManual = await getKidWallet(db, kid1Id, updatedHousehold);
    expect(afterManual.available_credits).toBe(55);
    expect(afterManual.available_money_minor).toBe(1100);

    // Complete AUTO_TRUST quest (+2) -> total 57 (₹11.40) -> rounds UP to 60 (₹12)
    const qRes = await db.run(
      `INSERT INTO quests (
         household_id, title, description, icon, category, credit_reward,
         verification_mode, scope, cadence, max_per_period
       ) VALUES (?, 'Mini Task', '', '⭐', 'HABIT', 2, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 2)`,
      updatedHousehold.id
    );
    const { wallet: afterQuest } = await logQuestCompletion(
      db,
      updatedHousehold,
      kid1Id,
      qRes.lastInsertRowid
    );
    expect(afterQuest.available_credits).toBe(60);
    expect(afterQuest.available_money_minor).toBe(1200);

    // Verify transparent ROUND_UP ledger entries exist
    const roundUpEntries = await db.all<{ available_delta: number; description: string }>(
      `SELECT available_delta, description FROM credit_ledger
       WHERE kid_id = ? AND reference_type = 'ROUND_UP' ORDER BY id ASC`,
      kid1Id
    );
    expect(roundUpEntries).toHaveLength(2);
    expect(roundUpEntries[0].available_delta).toBe(3);
    expect(roundUpEntries[0].description).toContain("₹11");
    expect(roundUpEntries[1].available_delta).toBe(3);
    expect(roundUpEntries[1].description).toContain("₹12");
  });

  it("immediately rounds pre-existing decimal balances like 1133 cr (₹226.60) on startup without looping", async () => {
    const { db, household, kid1Id, kid2Id } = await setupTestContext();
    await db.run(
      "UPDATE households SET rate_credits = 5, rate_money_minor = 100 WHERE id = ?",
      household.id
    );
    const updatedHousehold = (await getHousehold(db))!;

    // Simulate pre-existing legacy balance of 1133 credits (₹226.60) inserted before round-up existed
    await db.run(
      `INSERT INTO credit_ledger (
         household_id, kid_id, entry_type, available_delta, escrow_delta, reference_type, description
       ) VALUES (?, ?, 'EARN', 1133, 0, 'QUEST_LOG', 'Legacy balance')`,
      updatedHousehold.id,
      kid1Id
    );

    const addedFirst = await ensureBalanceRoundedUp(db, updatedHousehold, kid1Id);
    expect(addedFirst).toBe(2);
    const walletAfter = await getKidWallet(db, kid1Id, updatedHousehold);
    expect(walletAfter.available_credits).toBe(1135);
    expect(walletAfter.available_money_minor).toBe(22700);

    // Subsequent loads are clean no-ops
    const addedSecond = await ensureBalanceRoundedUp(db, updatedHousehold, kid1Id);
    expect(addedSecond).toBe(0);

    // Indivisible rate (10 cr = ₹3): rounds once, never infinite-loops on repeated loads
    await db.run(
      "UPDATE households SET rate_credits = 10, rate_money_minor = 300 WHERE id = ?",
      household.id
    );
    const oddHousehold = (await getHousehold(db))!;
    await db.run(
      `INSERT INTO credit_ledger (
         household_id, kid_id, entry_type, available_delta, escrow_delta, reference_type, description
       ) VALUES (?, ?, 'EARN', 1, 0, 'QUEST_LOG', 'Odd rate legacy')`,
      oddHousehold.id,
      kid2Id
    );
    const oddFirst = await ensureBalanceRoundedUp(db, oddHousehold, kid2Id);
    expect(oddFirst).toBe(3); // 1 -> 4 cr (₹1.20)
    const oddSecond = await ensureBalanceRoundedUp(db, oddHousehold, kid2Id);
    expect(oddSecond).toBe(0); // stops cleanly because last entry is ROUND_UP
  });

  it("computes Week, Month, Year, and All-Time earnings stats for family and individual kid", async () => {
    const { db, household, kid1Id, kid2Id } = await setupTestContext();
    await db.run(
      `INSERT INTO credit_ledger (
         household_id, kid_id, entry_type, available_delta, escrow_delta, reference_type, description, created_at
       ) VALUES
         (?, ?, 'EARN', 50, 0, 'QUEST_LOG', 'Today kid1', '2026-12-21 06:00:00'),
         (?, ?, 'EARN', 30, 0, 'QUEST_LOG', 'Last week kid1', '2026-12-10 06:00:00'),
         (?, ?, 'EARN', 100, 0, 'QUEST_LOG', 'Last year kid2', '2026-02-10 06:00:00')`,
      household.id,
      kid1Id,
      household.id,
      kid1Id,
      household.id,
      kid2Id
    );

    const now = new Date("2026-12-21T12:00:00Z");
    const weekKid1 = await getEarningsStats(
      db,
      household,
      { range: "WEEK", kidId: kid1Id },
      now
    );
    expect(weekKid1.buckets).toHaveLength(7);
    expect(weekKid1.total_credits).toBe(50);
    expect(weekKid1.total_money_minor).toBe(2500);

    const monthKid1 = await getEarningsStats(
      db,
      household,
      { range: "MONTH", kidId: kid1Id },
      now
    );
    expect(monthKid1.buckets).toHaveLength(30);
    expect(monthKid1.total_credits).toBe(80);

    const yearAll = await getEarningsStats(
      db,
      household,
      { range: "YEAR", kidId: "ALL" },
      now
    );
    expect(yearAll.buckets).toHaveLength(12);
    expect(yearAll.total_credits).toBe(180);

    const allTimeKid2 = await getEarningsStats(
      db,
      household,
      { range: "ALL_TIME", kidId: kid2Id },
      now
    );
    expect(allTimeKid2.total_credits).toBe(100);
    expect(allTimeKid2.total_money_minor).toBe(5000);
  });

  it("counts pending quests and bonus requests approved on a later day toward the original submission day's goal only", async () => {
    const { db, household, parentId, kid1Id } = await setupTestContext();
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;

    // Seed a PARENT_APPROVAL quest (25 cr — odd rupee value to trigger ROUND_UP on approval!)
    const qPendingRes = await db.run(
      `INSERT INTO quests (
         household_id, title, description, icon, category, credit_reward,
         verification_mode, scope, cadence, max_per_period
       ) VALUES (?, 'Wash Car', '', '🚗', 'CHORE', 25, 'PARENT_APPROVAL', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );
    const qTodayRes = await db.run(
      `INSERT INTO quests (
         household_id, title, description, icon, category, credit_reward,
         verification_mode, scope, cadence, max_per_period
       ) VALUES (?, 'Make Bed', '', '🛏️', 'HABIT', 10, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );

    // Kid submitted quest + bonus request on Dec 20 (IST midday)
    const dec20 = new Date("2026-12-20T08:00:00Z"); // 1:30 PM IST
    const dec21 = new Date("2026-12-21T08:00:00Z"); // 1:30 PM IST

    const pendingLog = await db.run(
      `INSERT INTO quest_logs (
         household_id, quest_id, kid_id, period_key, status, credits_awarded, logged_at, completed_at
       ) VALUES (?, ?, ?, '2026-12-20', 'PENDING_APPROVAL', 0, '2026-12-20 08:00:00', ?)`,
      household.id,
      qPendingRes.lastInsertRowid,
      kid1Id,
      dec20.toISOString()
    );
    const pendingBonus = await db.run(
      `INSERT INTO bonus_requests (
         household_id, kid_id, title, reason, requested_credits, status, created_at
       ) VALUES (?, ?, 'Extra Help', 'Carried bags', 15, 'PENDING', '2026-12-20 09:00:00')`,
      household.id,
      kid1Id
    );

    // Parent approves both on Dec 21
    await reviewQuestLog(db, household, pendingLog.lastInsertRowid, parentId, "APPROVE");
    await reviewBonusRequest(db, household, pendingBonus.lastInsertRowid, parentId, "APPROVE", 15);
    // Stamp base QUEST_LOG/BONUS_REQUEST ledger rows to Dec 21 to simulate approval day,
    // verifying both base credits and their auto-stamped ROUND_UP credits still belong to Dec 20!
    await db.run(
      "UPDATE credit_ledger SET created_at = '2026-12-21 08:00:00' WHERE kid_id = ? AND reference_type IN ('QUEST_LOG', 'BONUS_REQUEST')",
      kid1Id
    );

    // Kid creates a Daily Goal on Dec 21 and a Custom Goal for Dec 20
    const todayGoal = await createKidCreditGoal(db, household, kid1, {
      title: "Today Goal",
      periodType: "DAILY",
      targetCredits: 30,
      now: dec21,
    });
    const dec20Goal = await createKidCreditGoal(db, household, kid1, {
      title: "Yesterday Goal",
      periodType: "CUSTOM",
      targetCredits: 40,
      startDayKey: "2026-12-20",
      endDayKey: "2026-12-20",
      now: dec21,
    });

    const goalsBeforeTodayQuest = await getKidCreditGoalsWithProgress(
      db,
      household,
      kid1Id,
      dec21
    );
    const map1 = new Map(goalsBeforeTodayQuest.map((g) => [g.id, g]));
    // Dec 21 daily goal MUST be 0 (not 25, 40, or ROUND_UP credits from Dec 20!)
    expect(map1.get(todayGoal.id)?.earned_credits).toBe(0);
    // Dec 20 goal MUST receive the full 25 + 15 + ROUND_UP (26 + 16 = 42 cr)!
    expect(map1.get(dec20Goal.id)?.earned_credits).toBe(42);
    expect(map1.get(dec20Goal.id)?.is_completed).toBe(true);

    // Now kid completes a 10 cr quest on Dec 21 -> Today Goal shows strictly 10
    await logQuestCompletion(
      db,
      household,
      kid1Id,
      qTodayRes.lastInsertRowid,
      undefined,
      dec21
    );
    await db.run(
      "UPDATE quest_logs SET logged_at = '2026-12-21 08:30:00', completed_at = ? WHERE quest_id = ?",
      dec21.toISOString(),
      qTodayRes.lastInsertRowid
    );

    const goalsAfterTodayQuest = await getKidCreditGoalsWithProgress(
      db,
      household,
      kid1Id,
      dec21
    );
    const map2 = new Map(goalsAfterTodayQuest.map((g) => [g.id, g]));
    expect(map2.get(todayGoal.id)?.earned_credits).toBe(10);
    expect(map2.get(dec20Goal.id)?.earned_credits).toBe(42);
  });

  it("includes daily streak bonuses and round-up credits in goals and computes cumulative total analytics", async () => {
    // Configure 5 cr = ₹1 so 12 cr = ₹2.40 -> rounds UP to 15 cr (₹3, +3 ROUND_UP)
    await db.run(
      "UPDATE households SET rate_credits = 5, rate_money_minor = 100 WHERE id = ?",
      household.id
    );
    const ruHousehold = (await getHousehold(db))!;
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;
    await db.run("UPDATE quests SET is_active = 0 WHERE household_id = ?", household.id);

    const qDaily = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Read Book', '📚', 'HABIT', 10, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );

    // Seed prior day (Dec 23) + Dec 10 opening balance for cumulative stats
    await db.run(
      `INSERT INTO credit_ledger (household_id, kid_id, entry_type, available_delta, escrow_delta, reference_type, description, created_at)
       VALUES
         (?, ?, 'EARN', 100, 0, 'MANUAL_SEED', 'Opening earned', '2026-12-10 06:00:00'),
         (?, ?, 'ESCROW_SETTLE', -30, 0, 'REDEMPTION', 'Old spend', '2026-12-12 06:00:00')`,
      household.id,
      kid1.id,
      household.id,
      kid1.id
    );
    await db.run(
      `INSERT INTO quest_logs (household_id, quest_id, kid_id, period_key, status, credits_awarded, logged_at, completed_at)
       VALUES (?, ?, ?, '2026-12-23', 'CREDITED', 10, '2026-12-23 06:00:00', '2026-12-23T06:00:00.000Z')`,
      household.id,
      qDaily.lastInsertRowid,
      kid1.id
    );
    await db.run(
      `INSERT INTO credit_ledger (household_id, kid_id, entry_type, available_delta, escrow_delta, reference_type, reference_id, description, created_at)
       VALUES (?, ?, 'EARN', 10, 0, 'QUEST_LOG', 1, 'Dec 23 quest', '2026-12-23 06:00:00')`,
      household.id,
      kid1.id
    );

    const dec24 = new Date("2026-12-24T10:00:00.000Z");
    // Daily goal of 20 cr on Dec 24
    const goal = await createKidCreditGoal(db, ruHousehold, kid1, {
      title: "Daily 20",
      periodType: "DAILY",
      targetCredits: 20,
      now: dec24,
    });

    // Kid earns 1-day streak bonus (+1 cr) -> total 81 cr (₹16.20) -> ROUND_UP (+4 cr) -> 85 cr (₹17)!
    const streak = await awardDailyStreakBonusIfEligible(db, ruHousehold, kid1.id, dec24);
    expect(streak?.credits).toBe(1);

    // Goal MUST include BOTH +1 streak bonus AND +4 round-up = 5 cr!
    const goalsAfterStreak = await getKidCreditGoalsWithProgress(db, ruHousehold, kid1.id, dec24);
    const g1 = goalsAfterStreak.find((g) => g.id === goal.id)!;
    expect(g1.earned_credits).toBe(5);
    expect(g1.remaining_credits).toBe(15);

    // Kid completes 10 cr quest on Dec 24 -> total 95 cr (₹19 exact) -> goal = 15 cr (5 remaining)
    await logQuestCompletion(db, ruHousehold, kid1.id, qDaily.lastInsertRowid, undefined, dec24);
    const goalsAfterQuest = await getKidCreditGoalsWithProgress(db, ruHousehold, kid1.id, dec24);
    const g2 = goalsAfterQuest.find((g) => g.id === goal.id)!;
    expect(g2.earned_credits).toBe(15);
    expect(g2.remaining_credits).toBe(5);

    // Verify Total Credits cumulative stats over WEEK (Dec 18..Dec 24)
    const stats = await getEarningsStats(db, ruHousehold, { range: "WEEK", kidId: kid1.id }, dec24);
    expect(stats.opening_balance_credits).toBe(70); // 100 - 30 before Dec 18
    expect(stats.opening_earned_credits).toBe(100);
    expect(stats.total_quest_credits).toBe(20); // 10 Dec 23 + 10 Dec 24
    expect(stats.total_streak_bonus_credits).toBe(1);
    expect(stats.total_round_up_credits).toBe(4);
    expect(stats.total_credits).toBe(25);
    expect(stats.current_balance_credits).toBe(95); // 70 + 25
    expect(stats.lifetime_earned_credits).toBe(125); // 100 + 25
    expect(stats.lifetime_spent_credits).toBe(30);
    expect(stats.buckets[0].cumulative_credits).toBe(70);
    expect(stats.buckets[stats.buckets.length - 1].cumulative_credits).toBe(95);
    expect(stats.buckets[stats.buckets.length - 1].cumulative_earned_credits).toBe(125);
  });

  it("computes daily streak activity flags, goal expected completion times, and chore avg times analytics", async () => {
    // 1) Circular mean wraps cleanly across midnight and formats 12h clock
    expect(computeCircularMeanMinutes([23 * 60 + 50, 10])).toBe(0);
    expect(formatMinutesAsClock12h(0)).toBe("12:00 AM");
    expect(computeCircularMeanMinutes([8 * 60, 8 * 60 + 30])).toBe(8 * 60 + 15);
    expect(formatMinutesAsClock12h(8 * 60 + 15)).toBe("8:15 AM");

    // Use IST (+05:30) household
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;
    const now = new Date("2026-12-24T10:00:00.000Z"); // 3:30 PM IST

    // Clear existing seeded quests so daily-all-done check is deterministic
    await db.run("UPDATE quests SET is_active = 0 WHERE household_id = ?", household.id);

    const qBrush = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Brush Teeth', '🦷', 'HABIT', 10, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );
    const qRoom = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Tidy Room', '🧹', 'CHORE', 20, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );
    const qNever = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Wash Car', '🚗', 'CHORE', 40, 'AUTO_TRUST', 'HOUSEHOLD_SHARED', 'WEEKLY', 1)`,
      household.id
    );

    // Before any chore today -> grey state (0 completed, 0 pending)
    const walletBefore = await getKidWallet(db, kid1.id, household, now);
    expect(walletBefore.today_completed_count).toBe(0);
    expect(walletBefore.today_pending_count).toBe(0);
    expect(walletBefore.today_daily_all_done).toBe(false);

    // Create a goal before any earnings -> NO_DATA ETA
    const noDataGoal = await createKidCreditGoal(db, household, kid1, {
      title: "Big Target",
      periodType: "WEEKLY",
      targetCredits: 100,
      now,
    });
    expect(noDataGoal.remaining_credits).toBe(100);
    expect(noDataGoal.eta_status).toBe("NO_DATA");
    expect(noDataGoal.eta_days).toBeNull();

    // Seed Brush Teeth completions at 8:00 AM IST (02:30 UTC) on Dec 22 and 8:30 AM IST (03:00 UTC) on Dec 23
    await db.run(
      `INSERT INTO quest_logs (household_id, quest_id, kid_id, period_key, status, credits_awarded, logged_at, completed_at)
       VALUES
         (?, ?, ?, '2026-12-22', 'CREDITED', 10, '2026-12-22 02:30:00', '2026-12-22T02:30:00.000Z'),
         (?, ?, ?, '2026-12-23', 'CREDITED', 10, '2026-12-23 03:00:00', '2026-12-23T03:00:00.000Z')`,
      household.id,
      qBrush.lastInsertRowid,
      kid1.id,
      household.id,
      qBrush.lastInsertRowid,
      kid1.id
    );
    await db.run(
      `INSERT INTO credit_ledger (household_id, kid_id, entry_type, available_delta, escrow_delta, reference_type, description, created_at)
       VALUES
         (?, ?, 'EARN', 10, 0, 'MANUAL_SEED', 'Dec 22', '2026-12-22 02:30:00'),
         (?, ?, 'EARN', 10, 0, 'MANUAL_SEED', 'Dec 23', '2026-12-23 03:00:00')`,
      household.id,
      kid1.id,
      household.id,
      kid1.id
    );

    // Kid completes Brush Teeth today (2026-12-24 03:30 UTC = 9:00 AM IST) -> yellow/partial
    await logQuestCompletion(
      db,
      household,
      kid1.id,
      qBrush.lastInsertRowid,
      undefined,
      new Date("2026-12-24T03:30:00.000Z")
    );
    const walletPartial = await getKidWallet(db, kid1.id, household, now);
    expect(walletPartial.today_completed_count).toBe(1);
    expect(walletPartial.today_daily_all_done).toBe(false);

    // Kid completes Tidy Room today (2026-12-24 12:00 UTC = 5:30 PM IST) -> red/all daily done
    await logQuestCompletion(
      db,
      household,
      kid1.id,
      qRoom.lastInsertRowid,
      undefined,
      new Date("2026-12-24T12:00:00.000Z")
    );
    const walletAllDone = await getKidWallet(db, kid1.id, household, now);
    expect(walletAllDone.today_completed_count).toBe(2);
    expect(walletAllDone.today_daily_all_done).toBe(true);

    // Create a bigger goal too so we verify BEHIND status (> Sun Dec 27 end of week)
    const stretchGoal = await createKidCreditGoal(db, household, kid1, {
      title: "Stretch Target",
      periodType: "WEEKLY",
      targetCredits: 150,
      now,
    });

    // Verify Goal ETA uses real pace (Dec 22..24 = 3 days, earned 10+10+10+20 = 50 -> ~16.7 cr/day, 50 remaining -> ~3 days = Sun Dec 27)
    const goalsAfter = await getKidCreditGoalsWithProgress(db, household, kid1.id, now);
    const targetGoal = goalsAfter.find((g) => g.id === noDataGoal.id)!;
    expect(targetGoal.remaining_credits).toBe(50);
    expect(targetGoal.avg_daily_credits).toBeCloseTo(16.7, 1);
    expect(targetGoal.eta_days).not.toBeNull();
    expect(targetGoal.eta_days!).toBeGreaterThan(2);
    expect(targetGoal.eta_date_key).toBe("2026-12-27");
    expect(targetGoal.eta_status).toBe("ON_TRACK"); // lands right on Sun Dec 27 end of week

    const stretch = goalsAfter.find((g) => g.id === stretchGoal.id)!;
    expect(stretch.remaining_credits).toBe(100);
    expect(stretch.eta_status).toBe("BEHIND"); // 2026-12-24 + ~6d passes Sun Dec 27

    // Verify Stats averages + avg chore times (includes ALL active chores, including 0-log Wash Car)
    const stats = await getEarningsStats(
      db,
      household,
      { range: "WEEK", kidId: kid1.id },
      now
    );
    expect(stats.days_in_range).toBe(7);
    expect(stats.total_quests).toBe(4);
    expect(stats.avg_daily_quests).toBeCloseTo(0.6, 1);
    expect(stats.avg_daily_credits).toBeGreaterThan(0);
    expect(stats.avg_daily_money_minor).toBeGreaterThan(0);

    const brushAvg = stats.chore_avg_times.find((c) => c.quest_id === qBrush.lastInsertRowid)!;
    expect(brushAvg.sample_count).toBe(3);
    // 8:00 AM, 8:30 AM, 9:00 AM IST -> average 8:30 AM IST
    expect(brushAvg.avg_time_label).toBe("8:30 AM");

    const washAvg = stats.chore_avg_times.find((c) => c.quest_id === qNever.lastInsertRowid)!;
    expect(washAvg.sample_count).toBe(0);
    expect(washAvg.avg_time_label).toBeNull();
  });

  it("keeps investment bonus inactive until parent approves and respects custom percent and time period", async () => {
    expect(computeDailyInvestmentBonus(0)).toBe(0);
    expect(computeDailyInvestmentBonus(-20)).toBe(0);
    expect(computeDailyInvestmentBonus(25)).toBe(1); // 2% of 25 = 0.5 -> rounded up to 1
    expect(computeDailyInvestmentBonus(100)).toBe(2); // exact 2
    expect(computeDailyInvestmentBonus(1135)).toBe(23); // 22.7 -> rounded up to 23
    expect(computeDailyInvestmentBonus(100, 50)).toBe(1); // 0.5% of 100 = 0.5 -> 1
    expect(computeDailyInvestmentBonus(105, 500)).toBe(6); // 5% of 105 = 5.25 -> 6

    const kid1 = (await getProfileById(db, household.id, kid1Id))!;
    const day1 = new Date("2026-12-25T10:00:00.000Z");
    const day3 = new Date("2026-12-27T10:00:00.000Z");
    const day8 = new Date("2027-01-01T10:00:00.000Z");

    // Seed 100 cr total savings (60 spendable + 40 locked -> total savings = 100)
    await db.run(
      `INSERT INTO credit_ledger (household_id, kid_id, entry_type, available_delta, escrow_delta, reference_type, description, created_at)
       VALUES (?, ?, 'EARN', 100, 0, 'MANUAL_SEED', 'Seed savings', '2026-12-24 08:00:00')`,
      household.id,
      kid1.id
    );
    await db.run(
      "UPDATE profiles SET locked_credits = 40 WHERE id = ?",
      kid1.id
    );

    // By default, investment bonus is OFF (requires parent approval!)
    expect(household.investment_bonus_enabled).toBe(0);
    expect(
      await awardDailyInvestmentBonusIfEligible(db, household, kid1.id, day1)
    ).toBeNull();

    // Parent approves and configures 5% every 7 days
    await db.run(
      `UPDATE households
       SET investment_bonus_enabled = 1,
           investment_bonus_bps = 500,
           investment_bonus_interval_days = 7
       WHERE id = ?`,
      household.id
    );
    const approvedHousehold = (await getHousehold(db))!;

    const goal = await createKidCreditGoal(db, approvedHousehold, kid1, {
      title: "Day 1 Goal",
      periodType: "DAILY",
      targetCredits: 10,
      now: day1,
    });

    // Day 1: 5% of 100 cr = +5 cr
    const first = await awardDailyInvestmentBonusIfEligible(
      db,
      approvedHousehold,
      kid1.id,
      day1
    );
    expect(first).toEqual({
      credits: 5,
      baseSavings: 100,
      dayKey: "2026-12-25",
      percent: 5,
      intervalDays: 7,
    });

    // Duplicate call same day MUST be ignored
    expect(
      await awardDailyInvestmentBonusIfEligible(
        db,
        approvedHousehold,
        kid1.id,
        new Date("2026-12-25T12:00:00.000Z")
      )
    ).toBeNull();

    // Only 2 days elapsed (< 7d interval) -> MUST NOT pay yet
    expect(
      await awardDailyInvestmentBonusIfEligible(
        db,
        approvedHousehold,
        kid1.id,
        day3
      )
    ).toBeNull();

    // Daily goal includes the +5 investment bonus AND the +1 whole-rupee round-up (105 cr = ₹52.50 -> 106 cr = ₹53)
    const goalsDay1 = await getKidCreditGoalsWithProgress(
      db,
      approvedHousehold,
      kid1.id,
      day1
    );
    const g1 = goalsDay1.find((g) => g.id === goal.id)!;
    expect(g1.earned_credits).toBe(6);

    // 7 days later (2027-01-01): compounds on 106 cr -> ceil(5.30) = +6 cr
    const second = await awardDailyInvestmentBonusIfEligible(
      db,
      approvedHousehold,
      kid1.id,
      day8
    );
    expect(second).toEqual({
      credits: 6,
      baseSavings: 106,
      dayKey: "2027-01-01",
      percent: 5,
      intervalDays: 7,
    });

    const stats = await getEarningsStats(
      db,
      approvedHousehold,
      { range: "MONTH", kidId: kid1.id },
      day8
    );
    expect(stats.total_investment_bonus_credits).toBe(11);
  });

  it("includes particle_theme in public profiles and busts version stamps on theme/particle change", async () => {
    const parent = (await getProfileById(db, household.id, parentId))!;
    const kid1 = (await getProfileById(db, household.id, kid1Id))!;

    const v0 = await getDashboardVersionStamp(db, household, kid1, null);
    const s0 = await getSessionVersionStamp(db, household, kid1.id, null);

    await db.run(
      "UPDATE profiles SET color_theme = 'cyber', particle_theme = 'emerald' WHERE id = ?",
      kid1.id
    );
    const updatedKid = (await getProfileById(db, household.id, kid1.id))!;
    expect(updatedKid.color_theme).toBe("cyber");
    expect(updatedKid.particle_theme).toBe("emerald");

    const v1 = await getDashboardVersionStamp(db, household, updatedKid, null);
    const s1 = await getSessionVersionStamp(db, household, updatedKid.id, null);
    expect(v1).not.toBe(v0);
    expect(s1).not.toBe(s0);

    // Ensure parent profile unaffected
    const parentAfter = (await getProfileById(db, household.id, parent.id))!;
    expect(parentAfter.color_theme).not.toBe("cyber");
  });

  it("supports 0.1% investment bonus math, prunes photos older than 5 days, and attaches avg completion time to quests", async () => {
    // 0.1% = 10 bps
    expect(computeDailyInvestmentBonus(1000, 10)).toBe(1);
    expect(computeDailyInvestmentBonus(500, 10)).toBe(1); // 0.5 -> rounded up to 1
    expect(computeDailyInvestmentBonus(1001, 10)).toBe(2); // 1.001 -> rounded up to 2

    const now = new Date("2026-12-26T12:30:00.000Z"); // 6:00 PM IST
    const oldTs = "2026-12-20T12:30:00.000Z"; // 6 days ago (should be pruned)
    const oldSql = "2026-12-20 12:30:00";
    const freshTs = "2026-12-24T12:30:00.000Z"; // 2 days ago (should be kept)
    const freshSql = "2026-12-24 12:30:00";
    const samplePhoto = JSON.stringify(["data:image/jpeg;base64,/9j/4AAQSkZJRg=="]);

    const qTimed = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Evening Walk', '🚶', 'HABIT', 15, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );
    const qUntimed = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Water Plants', '🪴', 'HABIT', 10, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );

    const oldLog = await db.run(
      `INSERT INTO quest_logs (household_id, quest_id, kid_id, period_key, status, credits_awarded, note, photos_json, logged_at, completed_at)
       VALUES (?, ?, ?, '2026-12-20', 'CREDITED', 15, 'Old walk note', ?, ?, ?)`,
      household.id,
      qTimed.lastInsertRowid,
      kid1Id,
      samplePhoto,
      oldSql,
      oldTs
    );
    const freshLog = await db.run(
      `INSERT INTO quest_logs (household_id, quest_id, kid_id, period_key, status, credits_awarded, note, photos_json, logged_at, completed_at)
       VALUES (?, ?, ?, '2026-12-24', 'CREDITED', 15, 'Fresh walk note', ?, ?, ?)`,
      household.id,
      qTimed.lastInsertRowid,
      kid1Id,
      samplePhoto,
      freshSql,
      freshTs
    );

    const oldMsg = await db.run(
      `INSERT INTO messages (household_id, channel_type, sender_id, recipient_id, body, photos_json, created_at)
       VALUES (?, 'GROUP', ?, NULL, 'Old chat photo', ?, ?)`,
      household.id,
      kid1Id,
      samplePhoto,
      oldSql
    );
    const freshMsg = await db.run(
      `INSERT INTO messages (household_id, channel_type, sender_id, recipient_id, body, photos_json, created_at)
       VALUES (?, 'GROUP', ?, NULL, 'Fresh chat photo', ?, ?)`,
      household.id,
      kid1Id,
      samplePhoto,
      freshSql
    );

    const pruned = await pruneOldPhotos(db, household.id, now, 5);
    expect(pruned.prunedQuestLogs).toBe(1);
    expect(pruned.prunedMessages).toBe(1);

    const oldLogAfter = await db.get<{ photos_json: string; note: string; credits_awarded: number }>(
      "SELECT photos_json, note, credits_awarded FROM quest_logs WHERE id = ?",
      oldLog.lastInsertRowid
    );
    expect(oldLogAfter?.photos_json).toBe("[]");
    expect(oldLogAfter?.note).toBe("Old walk note");
    expect(oldLogAfter?.credits_awarded).toBe(15);

    const freshLogAfter = await db.get<{ photos_json: string }>(
      "SELECT photos_json FROM quest_logs WHERE id = ?",
      freshLog.lastInsertRowid
    );
    expect(freshLogAfter?.photos_json).toBe(samplePhoto);

    const oldMsgAfter = await db.get<{ photos_json: string; body: string }>(
      "SELECT photos_json, body FROM messages WHERE id = ?",
      oldMsg.lastInsertRowid
    );
    expect(oldMsgAfter?.photos_json).toBe("[]");
    expect(oldMsgAfter?.body).toBe("Old chat photo");

    const freshMsgAfter = await db.get<{ photos_json: string }>(
      "SELECT photos_json FROM messages WHERE id = ?",
      freshMsg.lastInsertRowid
    );
    expect(freshMsgAfter?.photos_json).toBe(samplePhoto);

    // Check avg completion time attached by getQuestsForKid
    const quests = await getQuestsForKid(db, household, kid1Id, now);
    const timed = quests.find((q) => q.id === Number(qTimed.lastInsertRowid))!;
    const untimed = quests.find((q) => q.id === Number(qUntimed.lastInsertRowid))!;
    expect(timed.avg_minutes_of_day).toBe(18 * 60); // 6:00 PM IST
    expect(timed.avg_time_label).toBe("6:00 PM");
    expect(untimed.avg_minutes_of_day).toBeNull();
    expect(untimed.avg_time_label).toBeNull();
  });

  it("computes separate 1st and 2nd average times for twice-daily quests like Brush Teeth", async () => {
    // Pure helper: multi-log days + a partial single-log evening day
    const slots = computeQuestTimeSlots(
      [
        { groupKey: "1:2026-12-24", minutes: 8 * 60 }, // 8:00 AM
        { groupKey: "1:2026-12-24", minutes: 21 * 60 + 30 }, // 9:30 PM
        { groupKey: "1:2026-12-25", minutes: 8 * 60 + 20 }, // 8:20 AM
        { groupKey: "1:2026-12-25", minutes: 21 * 60 + 50 }, // 9:50 PM
        { groupKey: "1:2026-12-26", minutes: 21 * 60 + 40 }, // 9:40 PM only
      ],
      2
    );
    expect(slots).toHaveLength(2);
    expect(slots[0].avg_time_label).toBe("8:10 AM");
    expect(slots[0].sample_count).toBe(2);
    expect(slots[1].avg_time_label).toBe("9:40 PM");
    expect(slots[1].sample_count).toBe(3);

    // Pure helper: only single-log days at opposite times of day still split cleanly
    const splitSingle = computeQuestTimeSlots(
      [
        { groupKey: "1:2026-12-24", minutes: 8 * 60 }, // 8:00 AM
        { groupKey: "1:2026-12-25", minutes: 21 * 60 + 30 }, // 9:30 PM
      ],
      2
    );
    expect(splitSingle).toHaveLength(2);
    expect(splitSingle[0].avg_time_label).toBe("8:00 AM");
    expect(splitSingle[1].avg_time_label).toBe("9:30 PM");

    // End-to-end via getQuestsForKid & getEarningsStats (IST = UTC+05:30)
    await db.run("UPDATE quests SET is_active = 0 WHERE household_id = ?", household.id);
    const qBrush = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Brush Teeth', '🦷', 'HABIT', 10, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 2)`,
      household.id
    );
    // 8:00 AM IST = 02:30 UTC, 9:30 PM IST = 16:00 UTC
    // 8:20 AM IST = 02:50 UTC, 9:50 PM IST = 16:20 UTC
    await db.run(
      `INSERT INTO quest_logs (household_id, quest_id, kid_id, period_key, status, credits_awarded, logged_at, completed_at)
       VALUES
         (?, ?, ?, '2026-12-25', 'CREDITED', 10, '2026-12-25 02:30:00', '2026-12-25T02:30:00.000Z'),
         (?, ?, ?, '2026-12-25', 'CREDITED', 10, '2026-12-25 16:00:00', '2026-12-25T16:00:00.000Z'),
         (?, ?, ?, '2026-12-26', 'CREDITED', 10, '2026-12-26 02:50:00', '2026-12-26T02:50:00.000Z'),
         (?, ?, ?, '2026-12-26', 'CREDITED', 10, '2026-12-26 16:20:00', '2026-12-26T16:20:00.000Z')`,
      household.id,
      qBrush.lastInsertRowid,
      kid1Id,
      household.id,
      qBrush.lastInsertRowid,
      kid1Id,
      household.id,
      qBrush.lastInsertRowid,
      kid1Id,
      household.id,
      qBrush.lastInsertRowid,
      kid1Id
    );

    const now = new Date("2026-12-27T04:00:00.000Z");
    const quests = await getQuestsForKid(db, household, kid1Id, now);
    const brush = quests.find((q) => q.id === Number(qBrush.lastInsertRowid))!;
    expect(brush.avg_time_slots).toHaveLength(2);
    expect(brush.avg_time_slots?.[0].avg_time_label).toBe("8:10 AM");
    expect(brush.avg_time_slots?.[1].avg_time_label).toBe("9:40 PM");
    expect(brush.avg_time_label).toBe("8:10 AM & 9:40 PM");

    const stats = await getEarningsStats(
      db,
      household,
      { range: "WEEK", kidId: kid1Id },
      now
    );
    const brushStat = stats.chore_avg_times.find(
      (c) => c.quest_id === Number(qBrush.lastInsertRowid)
    )!;
    expect(brushStat.time_slots).toHaveLength(2);
    expect(brushStat.time_slots?.[0].avg_time_label).toBe("8:10 AM");
    expect(brushStat.time_slots?.[1].avg_time_label).toBe("9:40 PM");
    expect(brushStat.avg_time_label).toBe("8:10 AM & 9:40 PM");
  });

  it("full safe lock locks current balance, auto-locks future earnings, and unlocks cleanly", async () => {
    await adjustCreditsManually(db, household, kid1Id, parentId, 120, "Starting balance");
    const locked = await updateLockedSavings(db, household, kid1Id, "LOCK_FULL");
    expect(locked.full_safe_locked).toBe(true);
    expect(locked.saved_credits).toBe(120);
    expect(locked.locked_credits).toBe(120);
    expect(locked.available_credits).toBe(0);

    // Partial LOCK should be rejected while Full Safe Lock is active
    await expect(
      updateLockedSavings(db, household, kid1Id, "LOCK", 10)
    ).rejects.toThrow(/full safe lock/i);

    // New earnings (including any round-up credit!) automatically stay locked
    await adjustCreditsManually(db, household, kid1Id, parentId, 55, "New quest bonus");
    const afterEarn = await getKidWallet(db, kid1Id, household);
    expect(afterEarn.full_safe_locked).toBe(true);
    expect(afterEarn.saved_credits).toBeGreaterThanOrEqual(175);
    expect(afterEarn.locked_credits).toBe(afterEarn.saved_credits);
    expect(afterEarn.available_credits).toBe(0);

    // Unlocking clears both flags so everything becomes spendable
    const unlocked = await updateLockedSavings(db, household, kid1Id, "UNLOCK");
    expect(unlocked.full_safe_locked).toBe(false);
    expect(unlocked.locked_credits).toBe(0);
    expect(unlocked.available_credits).toBe(afterEarn.saved_credits);
  });

  it("computes streak heatmap levels, frozen days, day chores, and personal best records", async () => {
    const q1 = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Make Bed', '🛏️', 'HABIT', 20, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );
    const q2 = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Tidy Desk', '🧹', 'CHORE', 30, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );

    const q3 = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Read Book', '📚', 'HABIT', 15, 'AUTO_TRUST', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );

    // Days:
    // Dec 20: 1 chore (partial -> level 1)
    // Dec 21: 3 chores (strong day -> level 2)
    // Dec 22: frozen day (0 chores -> level 3)
    // Dec 23: 2 chores (daily quest streak bridged across Dec 22 -> 3 days!)
    // Dec 24: no chores (gap -> level 0)
    // Dec 26: 1 chore today
    await db.run(
      `INSERT INTO streak_pauses (household_id, kid_id, start_day_key, end_day_key, reason, note)
       VALUES (?, ?, '2026-12-22', '2026-12-22', 'SICK', 'Rest day')`,
      household.id,
      kid1Id
    );
    await db.run(
      `INSERT INTO quest_logs (household_id, quest_id, kid_id, period_key, status, credits_awarded, logged_at, completed_at)
       VALUES
         (?, ?, ?, '2026-12-20', 'CREDITED', 20, '2026-12-20 04:00:00', '2026-12-20T04:00:00.000Z'),
         (?, ?, ?, '2026-12-21', 'CREDITED', 20, '2026-12-21 04:00:00', '2026-12-21T04:00:00.000Z'),
         (?, ?, ?, '2026-12-21', 'CREDITED', 30, '2026-12-21 05:00:00', '2026-12-21T05:00:00.000Z'),
         (?, ?, ?, '2026-12-21', 'CREDITED', 15, '2026-12-21 06:00:00', '2026-12-21T06:00:00.000Z'),
         (?, ?, ?, '2026-12-23', 'CREDITED', 20, '2026-12-23 04:00:00', '2026-12-23T04:00:00.000Z'),
         (?, ?, ?, '2026-12-23', 'CREDITED', 30, '2026-12-23 06:00:00', '2026-12-23T06:00:00.000Z'),
         (?, ?, ?, '2026-12-26', 'CREDITED', 20, '2026-12-26 04:00:00', '2026-12-26T04:00:00.000Z')`,
      household.id, q1.lastInsertRowid, kid1Id,
      household.id, q1.lastInsertRowid, kid1Id,
      household.id, q2.lastInsertRowid, kid1Id,
      household.id, q3.lastInsertRowid, kid1Id,
      household.id, q1.lastInsertRowid, kid1Id,
      household.id, q2.lastInsertRowid, kid1Id,
      household.id, q1.lastInsertRowid, kid1Id
    );
    await db.run(
      `INSERT INTO credit_ledger (household_id, kid_id, entry_type, available_delta, escrow_delta, reference_type, description, created_at)
       VALUES
         (?, ?, 'EARN', 20, 0, 'QUEST', 'Make Bed', '2026-12-20 04:00:00'),
         (?, ?, 'EARN', 50, 0, 'QUEST', 'Day 21 total', '2026-12-21 05:00:00'),
         (?, ?, 'EARN', 75, 0, 'QUEST', 'Day 23 total', '2026-12-23 06:00:00'),
         (?, ?, 'EARN', 20, 0, 'QUEST', 'Day 26', '2026-12-26 04:00:00')`,
      household.id, kid1Id,
      household.id, kid1Id,
      household.id, kid1Id,
      household.id, kid1Id
    );

    const insights = await getKidActivityInsights(
      db,
      household,
      kid1Id,
      "2026-12",
      new Date("2026-12-26T08:00:00.000Z")
    );

    expect(insights.month_key).toBe("2026-12");
    expect(insights.days).toHaveLength(31);
    const day = (n: number) => insights.days.find((d) => d.day_num === n)!;

    expect(day(20).level).toBe(1);
    expect(day(21).level).toBe(2);
    expect(day(21).chores.map((c) => c.quest_title)).toEqual([
      "Make Bed",
      "Tidy Desk",
      "Read Book",
    ]);
    expect(day(22).is_frozen).toBe(true);
    expect(day(22).level).toBe(3);
    expect(day(23).level).toBe(1);
    expect(day(24).level).toBe(0);
    expect(day(27).is_future).toBe(true);

    expect(insights.records.best_day_credits).toBe(75);
    expect(insights.records.best_day_key).toBe("2026-12-23");
    expect(insights.records.today_credits).toBe(20);
    expect(insights.records.best_week_credits).toBe(145); // Mon Dec 21 (50) + Wed Dec 23 (75) + Sat Dec 26 (20)
    expect(insights.records.best_week_key).toBe("2026-12-21");
    expect(insights.records.longest_streak_days).toBe(3); // Dec 20, 21, (22 frozen), 23
    expect(insights.records.current_streak_days).toBe(1); // Dec 26
    expect(insights.records.most_chores_day_count).toBe(3);
    expect(insights.records.today_chores_count).toBe(1);
  });

  it("attributes alternate-day approved quests and bonuses to the day done across stats, heatmap, records, and digest", async () => {
    const q = await db.run(
      `INSERT INTO quests (household_id, title, icon, category, credit_reward, verification_mode, scope, cadence, max_per_period)
       VALUES (?, 'Clean Room', '🧹', 'CHORE', 40, 'PARENT_APPROVAL', 'PERSONAL', 'DAILY', 1)`,
      household.id
    );
    const questId = Number(q.lastInsertRowid);

    // Kid completes quest on Dec 20 (Day 1) and Dec 21 (Day 2)
    const day1Done = new Date("2026-12-20T05:00:00.000Z"); // 10:30 AM IST on Dec 20
    const day2Done = new Date("2026-12-21T05:00:00.000Z"); // 10:30 AM IST on Dec 21
    const testPhoto = ["data:image/png;base64,iVBORw0KGgo="];
    const log1 = await logQuestCompletion(db, household, kid1Id, questId, "Done day 1", day1Done, testPhoto);
    const log2 = await logQuestCompletion(db, household, kid1Id, questId, "Done day 2", day2Done, testPhoto);

    // Kid also requests a bonus on Dec 20
    const bonusReq = await createBonusRequest(
      db,
      household,
      kid1Id,
      "Helped carry groceries",
      20,
      "Heavy bags",
      new Date("2026-12-20T06:00:00.000Z")
    );

    // Parent approves ALL of them on Dec 21 (or later!)
    await reviewQuestLog(db, household, log1.log.id, parentId, "APPROVE");
    await reviewQuestLog(db, household, log2.log.id, parentId, "APPROVE");
    await reviewBonusRequest(db, household, bonusReq.id, parentId, "APPROVE");

    // Verify credit_ledger.created_at was stamped with completion/request date, NOT today
    const l1Row = await db.get<{ created_at: string }>(
      "SELECT created_at FROM credit_ledger WHERE reference_type = 'QUEST_LOG' AND reference_id = ?",
      log1.log.id
    );
    expect(l1Row?.created_at.slice(0, 10)).toBe("2026-12-20");
    const bRow = await db.get<{ created_at: string }>(
      "SELECT created_at FROM credit_ledger WHERE reference_type = 'BONUS_REQUEST' AND reference_id = ?",
      bonusReq.id
    );
    expect(bRow?.created_at.slice(0, 10)).toBe("2026-12-20");

    // Simulate a legacy already-approved ledger row whose created_at was mistakenly stamped to Dec 21
    await db.run(
      "UPDATE credit_ledger SET created_at = '2026-12-21 15:00:00' WHERE reference_type = 'QUEST_LOG' AND reference_id = ?",
      log1.log.id
    );
    await db.run(
      "UPDATE credit_ledger SET created_at = '2026-12-21 15:00:00' WHERE reference_type = 'BONUS_REQUEST' AND reference_id = ?",
      bonusReq.id
    );

    const now = new Date("2026-12-21T16:00:00.000Z");

    // 1) Earnings Stats MUST attribute Dec 20 quest (40) + Dec 20 bonus (20) to Dec 20, and Dec 21 quest (40) to Dec 21
    const stats = await getEarningsStats(
      db,
      household,
      { range: "WEEK", kidId: kid1Id },
      now
    );
    const dec20Bucket = stats.buckets.find((b) => b.key === "2026-12-20")!;
    const dec21Bucket = stats.buckets.find((b) => b.key === "2026-12-21")!;
    expect(dec20Bucket.credits).toBe(60);
    expect(dec21Bucket.credits).toBe(40);

    // 2) Streak Heatmap & Personal Best Records MUST also show Dec 20 = 60 and Dec 21 = 40
    const insights = await getKidActivityInsights(db, household, kid1Id, "2026-12", now);
    const day20 = insights.days.find((d) => d.day_num === 20)!;
    const day21 = insights.days.find((d) => d.day_num === 21)!;
    expect(day20.credits).toBe(60);
    expect(day21.credits).toBe(40);
    expect(insights.records.best_day_key).toBe("2026-12-20");
    expect(insights.records.best_day_credits).toBe(60);

    // 3) Weekly digest window starting Dec 21 (if evaluated on Dec 27) MUST exclude Dec 20's quest/bonus!
    const dec27 = new Date("2026-12-27T10:00:00.000Z");
    const kidProfile = (await getProfileById(db, household.id, kid1Id))!;
    const digest = await getFamilyWeeklyDigest(db, household, [kidProfile], dec27);
    expect(digest.kids[0].earned_7d).toBe(40);
  });
});
