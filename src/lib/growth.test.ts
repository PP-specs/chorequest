import { describe, expect, it } from "vitest";
import {
  computeProjectedInvestmentBonus,
  simulateSavingsGrowth,
} from "@/lib/growth";

describe("Savings Growth Projection Engine", () => {
  const fixedNow = new Date("2026-12-26T10:00:00.000Z");

  it("computes rounded-up investment bonus matching the live economy formula", () => {
    expect(computeProjectedInvestmentBonus(0, 200)).toBe(0);
    expect(computeProjectedInvestmentBonus(-50, 200)).toBe(0);
    expect(computeProjectedInvestmentBonus(25, 200)).toBe(1); // 0.5 -> 1
    expect(computeProjectedInvestmentBonus(100, 200)).toBe(2);
    expect(computeProjectedInvestmentBonus(1135, 200)).toBe(23); // 22.7 -> 23
    expect(computeProjectedInvestmentBonus(105, 500)).toBe(6); // 5.25 -> 6
  });

  it("returns 7 buckets for WEEK, 30 for MONTH, and 12 for YEAR", () => {
    const base = {
      startingCredits: 100,
      baselineDailyCredits: 10,
      targetDailyCredits: 10,
      rateCredits: 5,
      rateMoneyMinor: 100,
      investmentEnabled: false,
      investmentBps: 0,
      investmentIntervalDays: 1,
      now: fixedNow,
    };

    const w = simulateSavingsGrowth({ ...base, horizon: "WEEK" });
    expect(w.totalDays).toBe(7);
    expect(w.buckets).toHaveLength(7);
    expect(w.projectedEndCredits).toBe(170);
    expect(w.projectedEndMoneyMinor).toBe(3400);
    expect(w.deltaCredits).toBe(0);

    const m = simulateSavingsGrowth({ ...base, horizon: "MONTH" });
    expect(m.totalDays).toBe(30);
    expect(m.buckets).toHaveLength(30);
    expect(m.projectedEndCredits).toBe(400);

    const y = simulateSavingsGrowth({ ...base, horizon: "YEAR" });
    expect(y.totalDays).toBe(365);
    expect(y.buckets).toHaveLength(12);
    expect(y.projectedEndCredits).toBe(3750);
  });

  it("compounds daily and weekly investment bonuses and calculates step-up deltas accurately", () => {
    const daily = simulateSavingsGrowth({
      startingCredits: 100,
      baselineDailyCredits: 10,
      targetDailyCredits: 35, // +25 cr/day step-up!
      horizon: "WEEK",
      rateCredits: 5,
      rateMoneyMinor: 100,
      investmentEnabled: true,
      investmentBps: 200, // 2% daily
      investmentIntervalDays: 1,
      now: fixedNow,
    });

    expect(daily.baselineChoresEarned).toBe(70);
    expect(daily.totalChoresEarned).toBe(245);
    expect(daily.baselineInvestmentEarned).toBeGreaterThan(0);
    expect(daily.totalInvestmentEarned).toBeGreaterThan(
      daily.baselineInvestmentEarned
    );
    expect(daily.projectedEndCredits).toBe(
      100 + daily.totalChoresEarned + daily.totalInvestmentEarned
    );
    expect(daily.deltaCredits).toBe(
      daily.projectedEndCredits - daily.baselineEndCredits
    );
    expect(daily.deltaCredits).toBeGreaterThan(175); // chores diff (175) + compounding bonus diff!
    expect(daily.deltaMoneyMinor).toBeGreaterThan(0);
    expect(daily.deltaPct).toBeGreaterThan(0);

    // Weekly payout (every 7 days) pays exactly once on a 7-day horizon
    const weekly = simulateSavingsGrowth({
      startingCredits: 100,
      baselineDailyCredits: 0,
      targetDailyCredits: 0,
      horizon: "WEEK",
      rateCredits: 100,
      rateMoneyMinor: 5000,
      investmentEnabled: true,
      investmentBps: 500, // 5% weekly
      investmentIntervalDays: 7,
      now: fixedNow,
    });
    expect(weekly.totalInvestmentEarned).toBe(5);
    expect(weekly.projectedEndCredits).toBe(105);
  });

  it("handles fractional daily credit averages cleanly without rounding loss", () => {
    const sim = simulateSavingsGrowth({
      startingCredits: 0,
      baselineDailyCredits: 0.5,
      targetDailyCredits: 1.5,
      horizon: "MONTH",
      rateCredits: 5,
      rateMoneyMinor: 100,
      investmentEnabled: false,
      investmentBps: 0,
      investmentIntervalDays: 1,
      now: fixedNow,
    });
    expect(sim.baselineChoresEarned).toBe(15); // 0.5 * 30
    expect(sim.totalChoresEarned).toBe(45); // 1.5 * 30
    expect(sim.deltaCredits).toBe(30);
  });
});
