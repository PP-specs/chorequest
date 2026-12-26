import { creditsToMoneyMinor } from "@/lib/currency";

export type GrowthHorizon = "WEEK" | "MONTH" | "YEAR";

export interface GrowthSimulationInput {
  startingCredits: number;
  baselineDailyCredits: number;
  targetDailyCredits: number;
  horizon: GrowthHorizon;
  rateCredits: number;
  rateMoneyMinor: number;
  investmentEnabled: boolean;
  investmentBps: number;
  investmentIntervalDays: number;
  now?: Date;
}

export interface GrowthBucket {
  key: string;
  label: string;
  dayNumber: number;
  baselineCredits: number;
  baselineMoneyMinor: number;
  projectedCredits: number;
  projectedMoneyMinor: number;
  deltaCredits: number;
  deltaMoneyMinor: number;
  baselineInvestmentEarned: number;
  projectedInvestmentEarned: number;
}

export interface GrowthSimulationResult {
  horizon: GrowthHorizon;
  totalDays: number;
  startingCredits: number;
  startingMoneyMinor: number;
  baselineEndCredits: number;
  baselineEndMoneyMinor: number;
  projectedEndCredits: number;
  projectedEndMoneyMinor: number;
  deltaCredits: number;
  deltaMoneyMinor: number;
  deltaPct: number;
  totalChoresEarned: number;
  totalInvestmentEarned: number;
  baselineChoresEarned: number;
  baselineInvestmentEarned: number;
  buckets: GrowthBucket[];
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

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Pure client-safe copy of the rounded-up integer investment bonus formula
 * (`200 bps` = `2%`), matching `computeDailyInvestmentBonus` in `economy.ts`.
 */
export function computeProjectedInvestmentBonus(
  savedCredits: number,
  bps: number
): number {
  const safe = Math.trunc(savedCredits);
  const safeBps = Math.trunc(bps);
  if (!Number.isFinite(safe) || safe <= 0) return 0;
  if (!Number.isFinite(safeBps) || safeBps <= 0) return 0;
  return Math.floor((safe * safeBps + 9999) / 10000);
}

/**
 * Runs two parallel day-by-day compound savings simulations (`baseline` vs
 * stepped-up `target`) over Week (7d), Month (30d), or Year (365d).
 */
export function simulateSavingsGrowth(
  input: GrowthSimulationInput
): GrowthSimulationResult {
  const startingCredits = Math.max(0, Math.round(input.startingCredits || 0));
  const baselineDaily = Math.max(0, Number(input.baselineDailyCredits) || 0);
  const targetDaily = Math.max(0, Number(input.targetDailyCredits) || 0);
  const rateCredits = Math.max(1, input.rateCredits || 1);
  const rateMoneyMinor = Math.max(1, input.rateMoneyMinor || 1);
  const investActive =
    Boolean(input.investmentEnabled) && (input.investmentBps || 0) > 0;
  const bps = Math.max(0, Math.trunc(input.investmentBps || 0));
  const intervalDays = Math.max(1, Math.trunc(input.investmentIntervalDays || 1));

  const totalDays =
    input.horizon === "WEEK" ? 7 : input.horizon === "MONTH" ? 30 : 365;
  const baseDate = input.now ?? new Date();

  const toMoney = (credits: number) =>
    creditsToMoneyMinor(Math.max(0, Math.round(credits)), rateCredits, rateMoneyMinor);

  let baseBal = startingCredits;
  let projBal = startingCredits;
  let baseChoresSum = 0;
  let projChoresSum = 0;
  let baseInvestSum = 0;
  let projInvestSum = 0;

  // Track fractional carry cleanly so e.g. 0.5 cr/day adds 1 cr every 2 days accurately
  let baseCarry = 0;
  let projCarry = 0;

  const yearSampleDays = [
    30, 61, 91, 122, 152, 183, 213, 244, 274, 305, 335, 365,
  ];
  const yearSampleSet = new Set(yearSampleDays);

  const buckets: GrowthBucket[] = [];

  for (let d = 1; d <= totalDays; d++) {
    baseCarry += baselineDaily;
    const baseWhole = Math.floor(baseCarry + 1e-9);
    baseCarry -= baseWhole;
    baseBal += baseWhole;
    baseChoresSum += baseWhole;

    projCarry += targetDaily;
    const projWhole = Math.floor(projCarry + 1e-9);
    projCarry -= projWhole;
    projBal += projWhole;
    projChoresSum += projWhole;

    if (investActive && d % intervalDays === 0) {
      const bInv = computeProjectedInvestmentBonus(baseBal, bps);
      baseBal += bInv;
      baseInvestSum += bInv;

      const pInv = computeProjectedInvestmentBonus(projBal, bps);
      projBal += pInv;
      projInvestSum += pInv;
    }

    const shouldRecord =
      input.horizon === "YEAR" ? yearSampleSet.has(d) : true;
    if (shouldRecord) {
      const dt = new Date(baseDate.getTime() + d * 86_400_000);
      let label: string;
      let key: string;
      if (input.horizon === "WEEK") {
        label = WEEKDAY_SHORT[dt.getUTCDay()];
        key = `d-${d}`;
      } else if (input.horizon === "MONTH") {
        label = `${dt.getUTCDate()} ${MONTH_SHORT[dt.getUTCMonth()]}`;
        key = `d-${d}`;
      } else {
        const mIdx = yearSampleDays.indexOf(d);
        label = `${MONTH_SHORT[dt.getUTCMonth()]} '${String(
          dt.getUTCFullYear()
        ).slice(-2)}`;
        key = `m-${mIdx + 1}`;
      }

      const bCredits = Math.round(baseBal);
      const pCredits = Math.round(projBal);
      const bMoney = toMoney(bCredits);
      const pMoney = toMoney(pCredits);

      buckets.push({
        key,
        label,
        dayNumber: d,
        baselineCredits: bCredits,
        baselineMoneyMinor: bMoney,
        projectedCredits: pCredits,
        projectedMoneyMinor: pMoney,
        deltaCredits: pCredits - bCredits,
        deltaMoneyMinor: pMoney - bMoney,
        baselineInvestmentEarned: baseInvestSum,
        projectedInvestmentEarned: projInvestSum,
      });
    }
  }

  const baselineEndCredits = Math.round(baseBal);
  const projectedEndCredits = Math.round(projBal);
  const baselineEndMoneyMinor = toMoney(baselineEndCredits);
  const projectedEndMoneyMinor = toMoney(projectedEndCredits);
  const deltaCredits = projectedEndCredits - baselineEndCredits;
  const deltaMoneyMinor = projectedEndMoneyMinor - baselineEndMoneyMinor;
  const deltaPct =
    baselineEndCredits > 0
      ? Math.round((deltaCredits / baselineEndCredits) * 1000) / 10
      : 0;

  return {
    horizon: input.horizon,
    totalDays,
    startingCredits,
    startingMoneyMinor: toMoney(startingCredits),
    baselineEndCredits,
    baselineEndMoneyMinor,
    projectedEndCredits,
    projectedEndMoneyMinor,
    deltaCredits,
    deltaMoneyMinor,
    deltaPct,
    totalChoresEarned: projChoresSum,
    totalInvestmentEarned: projInvestSum,
    baselineChoresEarned: baseChoresSum,
    baselineInvestmentEarned: baseInvestSum,
    buckets,
  };
}
