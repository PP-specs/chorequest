import { NextResponse } from "next/server";
import { generateFamilyCode, getDb, withTransaction } from "@/db";
import { hashPin, isValidPin } from "@/lib/auth";
import {
  attachHouseholdCookie,
  attachSessionCookie,
  handleApiError,
  sanitizeHousehold,
} from "@/lib/api-helpers";
import { EconomyError, toPublicProfile } from "@/lib/economy";
import { seedStarterData } from "@/lib/seed";
import type { Household, Profile } from "@/db/types";

interface SetupParentInput {
  name: string;
  avatar_emoji?: string;
}

interface SetupKidInput {
  name: string;
  avatar_emoji?: string;
  color_theme?: string;
}

export async function POST(req: Request) {
  try {
    const db = await getDb();

    const body = await req.json();
    const householdName = String(body.householdName || "").trim();
    const householdIcon = String(body.householdIcon || "🏆").trim() || "🏆";
    const familyPin = String(body.familyPin ?? body.parentPin ?? "").trim();
    const currencyCode = String(body.currencyCode || "INR").trim().toUpperCase();
    const currencySymbol = String(body.currencySymbol || "₹").trim();
    const rateCredits = Number(body.rateCredits ?? 100);
    const rateMoneyMinor = Number(body.rateMoneyMinor ?? 5000);
    const minCashoutCredits = Number(body.minCashoutCredits ?? 100);
    const timezone = String(body.timezone || "Asia/Kolkata").trim();
    const seedStarter = body.seedStarter !== false;

    const parentsInput: SetupParentInput[] =
      Array.isArray(body.parents) && body.parents.length > 0
        ? body.parents
        : [
            {
              name: String(body.parentName || "Parent").trim(),
              avatar_emoji: String(body.parentAvatar || "👑"),
            },
          ];

    const kidsInput: SetupKidInput[] = Array.isArray(body.kids) ? body.kids : [];

    if (!householdName) {
      throw new EconomyError("Household name is required", 400);
    }
    if (!isValidPin(familyPin)) {
      throw new EconomyError("Family PIN must be exactly 4 digits", 400);
    }
    if (parentsInput.length === 0) {
      throw new EconomyError("At least one parent is required", 400);
    }
    for (const p of parentsInput) {
      if (!String(p.name || "").trim()) {
        throw new EconomyError("Each parent must have a name", 400);
      }
    }
    if (!Number.isInteger(rateCredits) || rateCredits <= 0) {
      throw new EconomyError("Rate credits must be a positive integer", 400);
    }
    if (!Number.isInteger(rateMoneyMinor) || rateMoneyMinor <= 0) {
      throw new EconomyError("Money value must be positive", 400);
    }
    if (!Number.isInteger(minCashoutCredits) || minCashoutCredits <= 0) {
      throw new EconomyError(
        "Minimum cash out credits must be a positive integer",
        400
      );
    }
    if (kidsInput.length === 0) {
      throw new EconomyError("Please add at least one kid profile", 400);
    }
    for (const k of kidsInput) {
      if (!String(k.name || "").trim()) {
        throw new EconomyError("Each kid must have a name", 400);
      }
    }

    const result = await withTransaction(db, async (tx) => {
      let familyCode = generateFamilyCode();
      while (
        await tx.get("SELECT 1 FROM households WHERE family_code = ?", familyCode)
      ) {
        familyCode = generateFamilyCode();
      }

      const familyPinHash = hashPin(familyPin);
      const hRes = await tx.run(
        `INSERT INTO households (
          name, icon, family_code, currency_code, currency_symbol, rate_credits, rate_money_minor, min_cashout_credits, timezone, parent_pin_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        householdName,
        householdIcon,
        familyCode,
        currencyCode,
        currencySymbol,
        rateCredits,
        rateMoneyMinor,
        minCashoutCredits,
        timezone,
        familyPinHash
      );
      const householdId = hRes.lastInsertRowid;

      const parentSql = `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme, pin_hash)
         VALUES (?, ?, 'PARENT', ?, 'slate', NULL)`;

      let firstParentId = 0;
      for (let idx = 0; idx < parentsInput.length; idx++) {
        const p = parentsInput[idx];
        const res = await tx.run(
          parentSql,
          householdId,
          String(p.name).trim(),
          p.avatar_emoji || "👑"
        );
        if (idx === 0) firstParentId = res.lastInsertRowid;
      }

      const kidSql = `INSERT INTO profiles (household_id, name, role, avatar_emoji, color_theme, pin_hash)
         VALUES (?, ?, 'KID', ?, ?, NULL)`;

      for (const k of kidsInput) {
        await tx.run(
          kidSql,
          householdId,
          String(k.name).trim(),
          k.avatar_emoji || "🦊",
          k.color_theme || "indigo"
        );
      }

      if (seedStarter) {
        await seedStarterData(tx, householdId);
      }

      const household = (await tx.get<Household>(
        "SELECT * FROM households WHERE id = ?",
        householdId
      ))!;
      const parent = (await tx.get<Profile>(
        "SELECT * FROM profiles WHERE id = ?",
        firstParentId
      ))!;

      return { household, parent };
    });

    const res = NextResponse.json(
      {
        household: sanitizeHousehold(result.household),
        profile: toPublicProfile(result.parent),
      },
      { status: 201 }
    );
    attachHouseholdCookie(res, result.household.id);
    return attachSessionCookie(res, {
      householdId: result.household.id,
      profileId: result.parent.id,
      role: "PARENT",
    });
  } catch (err) {
    return handleApiError(err);
  }
}
