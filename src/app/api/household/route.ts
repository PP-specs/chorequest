import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { hashPin, isValidPin } from "@/lib/auth";
import {
  handleApiError,
  requireAuth,
  requireParent,
  sanitizeHousehold,
} from "@/lib/api-helpers";
import {
  EconomyError,
  ensureBalanceRoundedUp,
  getHouseholdById,
  getProfiles,
} from "@/lib/economy";

export async function GET() {
  try {
    const ctx = await requireAuth();
    return NextResponse.json({ household: sanitizeHousehold(ctx.household) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const ctx = await requireParent();
    const db = await getDb();
    const body = await req.json();

    const name =
      body.name !== undefined ? String(body.name).trim() : ctx.household.name;
    const icon =
      body.icon !== undefined
        ? String(body.icon).trim()
        : ctx.household.icon || "🏆";
    const currencyCode =
      body.currencyCode !== undefined
        ? String(body.currencyCode).trim().toUpperCase()
        : ctx.household.currency_code;
    const currencySymbol =
      body.currencySymbol !== undefined
        ? String(body.currencySymbol).trim()
        : ctx.household.currency_symbol;
    const rateCredits =
      body.rateCredits !== undefined
        ? Number(body.rateCredits)
        : ctx.household.rate_credits;
    const rateMoneyMinor =
      body.rateMoneyMinor !== undefined
        ? Number(body.rateMoneyMinor)
        : ctx.household.rate_money_minor;
    const minCashoutCredits =
      body.minCashoutCredits !== undefined
        ? Number(body.minCashoutCredits)
        : ctx.household.min_cashout_credits ?? 100;
    const investmentBonusEnabled =
      body.investmentBonusEnabled !== undefined
        ? body.investmentBonusEnabled
          ? 1
          : 0
        : ctx.household.investment_bonus_enabled
          ? 1
          : 0;
    const investmentBonusBps =
      body.investmentBonusPercent !== undefined
        ? Math.round(Number(body.investmentBonusPercent) * 100)
        : body.investmentBonusBps !== undefined
          ? Math.round(Number(body.investmentBonusBps))
          : ctx.household.investment_bonus_bps ?? 200;
    const investmentBonusIntervalDays =
      body.investmentBonusIntervalDays !== undefined
        ? Number(body.investmentBonusIntervalDays)
        : ctx.household.investment_bonus_interval_days ?? 1;
    const timezone =
      body.timezone !== undefined
        ? String(body.timezone).trim()
        : ctx.household.timezone;

    if (!name) throw new EconomyError("Family name cannot be empty", 400);
    if (!icon) throw new EconomyError("Family icon cannot be empty", 400);
    if (!currencySymbol) throw new EconomyError("Currency symbol required", 400);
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
    if (
      !Number.isInteger(investmentBonusBps) ||
      investmentBonusBps < 10 ||
      investmentBonusBps > 10_000
    ) {
      throw new EconomyError(
        "Investment bonus percent must be between 0.1% and 100%",
        400
      );
    }
    if (
      !Number.isInteger(investmentBonusIntervalDays) ||
      investmentBonusIntervalDays < 1 ||
      investmentBonusIntervalDays > 365
    ) {
      throw new EconomyError(
        "Investment bonus time period must be between 1 and 365 days",
        400
      );
    }

    let nextPinHash = ctx.household.parent_pin_hash;
    const rawNewPin = body.newFamilyPin ?? body.newParentPin;
    if (rawNewPin !== undefined && String(rawNewPin).trim() !== "") {
      const pin = String(rawNewPin).trim();
      if (!isValidPin(pin)) {
        throw new EconomyError("Family PIN must be 4 digits", 400);
      }
      nextPinHash = hashPin(pin);
    }

    await db.run(
      `UPDATE households
       SET name = ?, icon = ?, currency_code = ?, currency_symbol = ?,
           rate_credits = ?, rate_money_minor = ?, min_cashout_credits = ?,
           investment_bonus_enabled = ?, investment_bonus_bps = ?, investment_bonus_interval_days = ?,
           timezone = ?, parent_pin_hash = ?
       WHERE id = ?`,
      name,
      icon,
      currencyCode,
      currencySymbol,
      rateCredits,
      rateMoneyMinor,
      minCashoutCredits,
      investmentBonusEnabled,
      investmentBonusBps,
      investmentBonusIntervalDays,
      timezone,
      nextPinHash,
      ctx.household.id
    );

    const updated = (await getHouseholdById(db, ctx.household.id))!;
    const rateChanged =
      updated.rate_credits !== ctx.household.rate_credits ||
      updated.rate_money_minor !== ctx.household.rate_money_minor;
    const profiles = await getProfiles(db, updated.id);
    for (const p of profiles) {
      if (p.role === "KID") {
        await ensureBalanceRoundedUp(db, updated, p.id, {
          force: rateChanged,
        });
      }
    }
    return NextResponse.json({ household: sanitizeHousehold(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}
