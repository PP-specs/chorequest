import { creditsToMoneyMinor } from "@/lib/currency";

/**
 * Returns a clean, rounded chart ceiling where both `max` and `max / 2` land
 * on readable numbers (e.g. `295 -> 300`, giving ticks `0, 150, 300`).
 */
export function niceChartMax(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 10;
  if (raw <= 10) return Math.ceil(raw / 2) * 2;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const normalized = raw / magnitude;
  let niceFactor: number;
  if (normalized <= 1) niceFactor = 1;
  else if (normalized <= 1.2) niceFactor = 1.2;
  else if (normalized <= 1.5) niceFactor = 1.5;
  else if (normalized <= 2) niceFactor = 2;
  else if (normalized <= 2.5) niceFactor = 2.5;
  else if (normalized <= 3) niceFactor = 3;
  else if (normalized <= 4) niceFactor = 4;
  else if (normalized <= 5) niceFactor = 5;
  else if (normalized <= 6) niceFactor = 6;
  else if (normalized <= 8) niceFactor = 8;
  else niceFactor = 10;
  return niceFactor * magnitude;
}

export type GrowthHorizon = "WEEK" | "MONTH" | "YEAR" | "CUSTOM";

export interface GrowthSimulationInput {
  startingCredits: number;
  baselineDailyCredits: number;
  targetDailyCredits: number;
  horizon: GrowthHorizon;
  customDays?: number;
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
    input.horizon === "WEEK"
      ? 7
      : input.horizon === "MONTH"
        ? 30
        : input.horizon === "YEAR"
          ? 365
          : Math.min(1825, Math.max(1, Math.trunc(input.customDays || 30)));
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
  const sampleDays: number[] =
    input.horizon === "YEAR"
      ? yearSampleDays
      : input.horizon === "CUSTOM" && totalDays > 35
        ? Array.from({ length: 12 }, (_, i) =>
            Math.max(1, Math.round(((i + 1) * totalDays) / 12))
          ).filter((v, idx, arr) => idx === 0 || v > arr[idx - 1])
        : [];
  const sampleSet = new Set(sampleDays);
  if (sampleDays.length > 0 && !sampleSet.has(totalDays)) {
    sampleDays.push(totalDays);
    sampleSet.add(totalDays);
  }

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

    const shouldRecord = sampleSet.size > 0 ? sampleSet.has(d) : true;
    if (shouldRecord) {
      const dt = new Date(baseDate.getTime() + d * 86_400_000);
      let label: string;
      let key: string;
      if (input.horizon === "WEEK" || (input.horizon === "CUSTOM" && totalDays <= 7)) {
        label = WEEKDAY_SHORT[dt.getUTCDay()];
        key = `d-${d}`;
      } else if (
        input.horizon === "MONTH" ||
        (input.horizon === "CUSTOM" && totalDays <= 90)
      ) {
        label = `${dt.getUTCDate()} ${MONTH_SHORT[dt.getUTCMonth()]}`;
        key = `d-${d}`;
      } else {
        label = `${MONTH_SHORT[dt.getUTCMonth()]} '${String(
          dt.getUTCFullYear()
        ).slice(-2)}`;
        key = `d-${d}`;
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

export interface GoalPaceEstimate {
  etaDays: number | null;
  etaLabel: string;
  etaStatus: "COMPLETED" | "ON_TRACK" | "BEHIND" | "NO_DATA";
  daysSaved: number | null;
}

/**
 * Computes live expected completion time for a goal at an interactive pace
 * slider value (`paceCreditsPerDay`), plus how many days quicker it finishes
 * compared to the kid's real baseline `baselineEtaDays`.
 */
export function estimateGoalEtaAtPace(input: {
  remainingCredits: number;
  paceCreditsPerDay: number;
  baselineEtaDays: number | null;
  periodType: "DAILY" | "WEEKLY" | "MONTHLY" | "CUSTOM";
  windowEndDay: string;
  daysRemaining: number;
  now?: Date;
}): GoalPaceEstimate {
  const remaining = Math.max(0, input.remainingCredits);
  if (remaining === 0) {
    return {
      etaDays: 0,
      etaLabel: "Reached!",
      etaStatus: "COMPLETED",
      daysSaved: null,
    };
  }
  const pace = Math.max(0, Number(input.paceCreditsPerDay) || 0);
  if (pace <= 0) {
    return {
      etaDays: null,
      etaLabel: "Slide above 0 cr/day to estimate",
      etaStatus: "NO_DATA",
      daysSaved: null,
    };
  }

  const exactDays = remaining / pace;
  const roundedDays = Math.round(exactDays * 10) / 10;
  const now = input.now ?? new Date();
  const dayOffset =
    input.periodType === "DAILY" && exactDays < 1
      ? 0
      : Math.max(0, Math.ceil(exactDays) - 1);

  const etaDate = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayOffset)
  );
  const etaKey = `${etaDate.getUTCFullYear()}-${String(
    etaDate.getUTCMonth() + 1
  ).padStart(2, "0")}-${String(etaDate.getUTCDate()).padStart(2, "0")}`;
  const shortDate = `${etaDate.getUTCDate()} ${MONTH_SHORT[etaDate.getUTCMonth()]}`;

  let etaLabel: string;
  if (dayOffset === 0 && exactDays < 1) {
    const approxHours = Math.max(1, Math.min(12, Math.round(exactDays * 12)));
    etaLabel = `Today (~${approxHours}h)`;
  } else if (dayOffset === 0) {
    etaLabel = "Today";
  } else if (dayOffset === 1) {
    etaLabel = `~1 day (${shortDate})`;
  } else if (dayOffset <= 365) {
    etaLabel = `~${dayOffset} days (${shortDate})`;
  } else {
    etaLabel = "> 1 year at this pace";
  }

  const etaStatus: GoalPaceEstimate["etaStatus"] =
    input.daysRemaining <= 0
      ? "BEHIND"
      : etaKey <= input.windowEndDay
        ? "ON_TRACK"
        : "BEHIND";

  const daysSaved =
    input.baselineEtaDays !== null
      ? Math.round((input.baselineEtaDays - roundedDays) * 10) / 10
      : null;

  return { etaDays: roundedDays, etaLabel, etaStatus, daysSaved };
}
