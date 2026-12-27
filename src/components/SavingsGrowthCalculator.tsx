"use client";

import React, { useMemo, useState } from "react";
import {
  BarChart3,
  Calendar,
  LineChart,
  RotateCcw,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import { formatMoney } from "@/lib/client-types";
import {
  niceChartMax,
  simulateSavingsGrowth,
  type GrowthBucket,
  type GrowthHorizon,
} from "@/lib/growth";
import { playSound } from "@/lib/sounds";

const HORIZON_OPTIONS: { value: GrowthHorizon; label: string }[] = [
  { value: "WEEK", label: "Week" },
  { value: "MONTH", label: "Month" },
  { value: "YEAR", label: "Year" },
  { value: "CUSTOM", label: "End Date" },
];

function dateKeyPlusDays(deltaDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + deltaDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function daysUntilDateKey(endDateKey: string): number {
  const parts = endDateKey.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return 30;
  const now = new Date();
  const startUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const endUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  return Math.min(1825, Math.max(1, Math.round((endUtc - startUtc) / 86_400_000)));
}

type ChartUnit = "CREDITS" | "MONEY";
type ChartType = "BAR" | "LINE";

interface SavingsGrowthCalculatorProps {
  currencySymbol: string;
  unit: ChartUnit;
  chartType: ChartType;
  setChartType: (next: ChartType) => void;
  rateCredits: number;
  rateMoneyMinor: number;
  startingCredits: number;
  baselineDailyCredits: number;
  investmentEnabled: boolean;
  investmentBps: number;
  investmentIntervalDays: number;
}

export default function SavingsGrowthCalculator({
  currencySymbol,
  unit,
  chartType,
  setChartType,
  rateCredits,
  rateMoneyMinor,
  startingCredits,
  baselineDailyCredits,
  investmentEnabled,
  investmentBps,
  investmentIntervalDays,
}: SavingsGrowthCalculatorProps) {
  const [horizon, setHorizon] = useState<GrowthHorizon>("MONTH");
  const [customEndDate, setCustomEndDate] = useState<string>(() =>
    dateKeyPlusDays(90)
  );
  const [customDailyRaw, setCustomDailyRaw] = useState<number | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewEnabled, setPreviewEnabled] = useState(false);
  const [previewPercent, setPreviewPercent] = useState(
    String(Math.max(0.5, Math.round(investmentBps || 200) / 100))
  );
  const [previewInterval, setPreviewInterval] = useState(
    String(Math.max(1, investmentIntervalDays || 1))
  );
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const safeBaseline = Math.max(0, Math.round(baselineDailyCredits * 10) / 10);
  const targetDaily = customDailyRaw !== null ? customDailyRaw : safeBaseline;
  const sliderMax = Math.max(
    100,
    Math.ceil(Math.max(safeBaseline * 3, targetDaily + 20) / 25) * 25
  );

  const effectiveInvestEnabled = previewEnabled ? true : investmentEnabled;
  const effectiveInvestBps = previewEnabled
    ? Math.max(0, Math.round(Number(previewPercent || 0) * 100))
    : investmentBps;
  const effectiveInvestInterval = previewEnabled
    ? Math.max(1, Math.trunc(Number(previewInterval || 1)))
    : Math.max(1, investmentIntervalDays || 1);

  const customDays = useMemo(
    () => daysUntilDateKey(customEndDate),
    [customEndDate]
  );

  const result = useMemo(
    () =>
      simulateSavingsGrowth({
        startingCredits,
        baselineDailyCredits: safeBaseline,
        targetDailyCredits: targetDaily,
        horizon,
        customDays,
        rateCredits,
        rateMoneyMinor,
        investmentEnabled: effectiveInvestEnabled,
        investmentBps: effectiveInvestBps,
        investmentIntervalDays: effectiveInvestInterval,
      }),
    [
      startingCredits,
      safeBaseline,
      targetDaily,
      horizon,
      customDays,
      rateCredits,
      rateMoneyMinor,
      effectiveInvestEnabled,
      effectiveInvestBps,
      effectiveInvestInterval,
    ]
  );

  const getProjVal = (b: GrowthBucket) =>
    unit === "MONEY" ? b.projectedMoneyMinor / 100 : b.projectedCredits;
  const getBaseVal = (b: GrowthBucket) =>
    unit === "MONEY" ? b.baselineMoneyMinor / 100 : b.baselineCredits;

  const maxRaw = Math.max(
    0,
    ...result.buckets.map((b) => Math.max(getProjVal(b), getBaseVal(b)))
  );
  const chartMax = maxRaw <= 0 ? 10 : niceChartMax(maxRaw);

  const formatVal = (val: number) => {
    if (unit === "MONEY") {
      return Number.isInteger(val)
        ? `${currencySymbol}${val}`
        : `${currencySymbol}${val.toFixed(2)}`;
    }
    return `${Math.round(val)} cr`;
  };

  const formatAxisTick = (val: number) => {
    if (unit === "MONEY") {
      return val >= 1000
        ? `${currencySymbol}${(val / 1000).toFixed(1)}k`
        : `${currencySymbol}${Number.isInteger(val) ? val : val.toFixed(1)}`;
    }
    return val >= 1000 ? `${(val / 1000).toFixed(1)}k` : `${Math.round(val)}`;
  };

  const activeBucket =
    activeIdx !== null && result.buckets[activeIdx]
      ? result.buckets[activeIdx]
      : null;

  const labelStride =
    result.buckets.length <= 7
      ? 1
      : result.buckets.length <= 12
        ? 2
        : Math.max(1, Math.ceil(result.buckets.length / 6));

  const isHigher = result.deltaCredits > 0;
  const isLower = result.deltaCredits < 0;

  return (
    <div className="space-y-3">
      {/* Horizon + End Date Picker + Status Badge */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Growth forecast horizon"
            className="inline-flex flex-wrap items-center gap-1 bg-slate-950/80 border border-white/10 rounded-xl p-0.5"
          >
            {HORIZON_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  playSound("tap");
                  setHorizon(opt.value);
                  setActiveIdx(null);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap inline-flex items-center gap-1 ${
                  horizon === opt.value
                    ? "bg-indigo-500 text-white shadow-xs"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {opt.value === "CUSTOM" && <Calendar className="w-3 h-3" />}
                {opt.label}
              </button>
            ))}
          </div>

          <span className="text-[11px] text-slate-400 inline-flex items-center gap-1.5 flex-wrap">
            {effectiveInvestEnabled && effectiveInvestBps > 0 ? (
              <span className="px-2 py-0.5 rounded-full bg-sky-500/15 border border-sky-400/30 text-sky-200 font-semibold tabular-nums">
                {previewEnabled ? "Preview: " : "Bonus: "}
                {Math.round(effectiveInvestBps) / 100}%{" "}
                {effectiveInvestInterval === 1
                  ? "daily"
                  : `every ${effectiveInvestInterval}d`}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-400 font-semibold">
                Investment bonus off
              </span>
            )}
          </span>
        </div>

        {horizon === "CUSTOM" && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/65 border border-indigo-400/25 px-3 py-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-300">
              <span>End date:</span>
              <input
                type="date"
                aria-label="Growth forecast end date"
                min={dateKeyPlusDays(1)}
                max={dateKeyPlusDays(1825)}
                value={customEndDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setCustomEndDate(e.target.value);
                    setActiveIdx(null);
                  }
                }}
                className="rounded-lg bg-slate-900 border border-white/15 px-2.5 py-1 text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
            <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/35 text-[11px] font-bold text-indigo-200 tabular-nums">
              {result.totalDays} day{result.totalDays === 1 ? "" : "s"}
            </span>
          </div>
        )}
      </div>

      {/* Step-Up Avg Cr/Day Control */}
      <div className="rounded-2xl bg-slate-950/65 border border-white/10 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              What-If Daily Pace (Avg Cr / Day)
            </div>
            <p className="text-[10.5px] text-slate-400 tabular-nums">
              Current pace: <strong className="text-slate-200">{safeBaseline} cr/day</strong>{" "}
              · Starting balance: <strong className="text-slate-200">{startingCredits} cr</strong>
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="number"
              min={0}
              max={10000}
              step="1"
              aria-label="Simulated average credits per day"
              value={targetDaily}
              onChange={(e) => {
                const n = Number(e.target.value);
                setCustomDailyRaw(Number.isFinite(n) ? Math.max(0, n) : 0);
              }}
              className="w-20 rounded-xl bg-slate-900 border border-white/15 px-2.5 py-1 text-xs font-extrabold text-amber-300 text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <span className="text-[11px] font-bold text-slate-400">cr/d</span>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={sliderMax}
          step={1}
          aria-label="Adjust average credits per day"
          value={Math.min(sliderMax, targetDaily)}
          onChange={(e) => setCustomDailyRaw(Number(e.target.value))}
          className="w-full accent-amber-400 cursor-pointer"
        />

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            {[
              { label: "Current", value: safeBaseline },
              { label: "+10/d", value: Math.round((safeBaseline + 10) * 10) / 10 },
              { label: "+25/d", value: Math.round((safeBaseline + 25) * 10) / 10 },
              { label: "+50/d", value: Math.round((safeBaseline + 50) * 10) / 10 },
              ...(safeBaseline > 0
                ? [{ label: "2× Pace", value: Math.round(safeBaseline * 2 * 10) / 10 }]
                : []),
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  playSound("tap");
                  setCustomDailyRaw(preset.value);
                }}
                className={`px-2 py-0.5 rounded-lg text-[10.5px] font-bold border transition tabular-nums ${
                  Math.abs(targetDaily - preset.value) < 0.05
                    ? "bg-amber-400 border-amber-300 text-slate-950"
                    : "bg-slate-900 border-white/10 text-slate-300 hover:bg-white/5"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setPreviewOpen((prev) => !prev);
            }}
            className="text-[10.5px] font-bold text-indigo-300 hover:text-indigo-200 underline underline-offset-2"
          >
            {previewOpen ? "Hide custom %" : "What-if custom %"}
          </button>
        </div>

        {previewOpen && (
          <div className="rounded-xl bg-slate-900/80 border border-indigo-400/25 p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold text-indigo-200">
                What-if preview only — does not change real settings
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={previewEnabled}
                onClick={() => {
                  playSound("tap");
                  setPreviewEnabled((prev) => !prev);
                }}
                className={`px-2.5 py-0.5 rounded-lg text-[10px] font-bold border transition ${
                  previewEnabled
                    ? "bg-sky-500/25 border-sky-400/45 text-sky-200"
                    : "bg-slate-800 border-white/15 text-slate-400"
                }`}
              >
                {previewEnabled ? "Preview Active" : "Use Real Setting"}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-slate-400 block">
                Bonus %
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  value={previewPercent}
                  onChange={(e) => {
                    setPreviewPercent(e.target.value);
                    setPreviewEnabled(true);
                  }}
                  className="mt-0.5 w-full rounded-lg bg-slate-950 border border-white/15 px-2 py-1 text-xs text-white font-bold tabular-nums focus:outline-none"
                />
              </label>
              <label className="text-[10px] text-slate-400 block">
                Every N Days
                <input
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  value={previewInterval}
                  onChange={(e) => {
                    setPreviewInterval(e.target.value);
                    setPreviewEnabled(true);
                  }}
                  className="mt-0.5 w-full rounded-lg bg-slate-950 border border-white/15 px-2 py-1 text-xs text-white font-bold tabular-nums focus:outline-none"
                />
              </label>
            </div>
            {previewEnabled && (
              <button
                type="button"
                onClick={() => {
                  playSound("tap");
                  setPreviewEnabled(false);
                }}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400 hover:text-white"
              >
                <RotateCcw className="w-3 h-3" /> Reset to real household setting
              </button>
            )}
          </div>
        )}
      </div>

      {/* Impact KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="rounded-xl bg-slate-950/65 border border-amber-400/25 px-3 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Projected ({result.totalDays}d)
          </div>
          <div className="text-base sm:text-lg font-extrabold text-amber-300 tabular-nums">
            {unit === "MONEY"
              ? formatMoney(result.projectedEndMoneyMinor, currencySymbol)
              : `${result.projectedEndCredits} cr`}
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            {unit === "MONEY"
              ? `${result.projectedEndCredits} cr`
              : formatMoney(result.projectedEndMoneyMinor, currencySymbol)}
          </div>
        </div>

        <div
          className={`rounded-xl bg-slate-950/65 border px-3 py-2 ${
            isHigher
              ? "border-emerald-400/35"
              : isLower
                ? "border-rose-400/35"
                : "border-white/10"
          }`}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Difference vs Now
          </div>
          <div
            className={`text-base sm:text-lg font-extrabold tabular-nums ${
              isHigher
                ? "text-emerald-300"
                : isLower
                  ? "text-rose-300"
                  : "text-slate-300"
            }`}
          >
            {isHigher ? "+" : ""}
            {unit === "MONEY"
              ? formatMoney(result.deltaMoneyMinor, currencySymbol)
              : `${result.deltaCredits} cr`}
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            {result.deltaCredits === 0
              ? "Same as current pace"
              : `${isHigher ? "+" : ""}${result.deltaPct}% vs ${
                  unit === "MONEY"
                    ? formatMoney(result.baselineEndMoneyMinor, currencySymbol)
                    : `${result.baselineEndCredits} cr`
                }`}
          </div>
        </div>

        <div className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Chores Earned
          </div>
          <div className="text-base sm:text-lg font-extrabold text-white tabular-nums">
            +{result.totalChoresEarned} cr
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            at {targetDaily} cr/day
          </div>
        </div>

        <div className="rounded-xl bg-slate-950/65 border border-sky-400/20 px-3 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Bonus Earned
          </div>
          <div className="text-base sm:text-lg font-extrabold text-sky-300 tabular-nums">
            {effectiveInvestEnabled && effectiveInvestBps > 0
              ? `+${result.totalInvestmentEarned} cr`
              : "Off"}
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            {effectiveInvestEnabled && effectiveInvestBps > 0
              ? "compounded growth"
              : "try custom % above"}
          </div>
        </div>
      </div>

      {/* Tooltip Bar + Legend + Bar / Line Switch */}
      <div className="min-h-[28px] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 px-1">
        <div className="min-w-0 flex-1">
          {activeBucket ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span className="font-bold text-white">{activeBucket.label}:</span>
              <span className="font-bold text-amber-300">
                {formatVal(getProjVal(activeBucket))}
              </span>
              <span className="text-slate-400">
                (now {formatVal(getBaseVal(activeBucket))}
                {activeBucket.deltaCredits !== 0 && (
                  <>
                    {" "}
                    ·{" "}
                    <span
                      className={
                        activeBucket.deltaCredits > 0
                          ? "text-emerald-300 font-bold"
                          : "text-rose-300 font-bold"
                      }
                    >
                      {activeBucket.deltaCredits > 0 ? "+" : ""}
                      {activeBucket.deltaCredits} cr
                    </span>
                  </>
                )}
                )
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span
                  className={`w-2.5 h-2 rounded-sm ${
                    unit === "MONEY" ? "bg-emerald-300" : "bg-amber-300"
                  }`}
                />
                Step-up plan
              </span>
              <span className="inline-flex items-center gap-1">
                {chartType === "BAR" ? (
                  <span
                    className={`w-2.5 h-2 rounded-sm ${
                      unit === "MONEY" ? "bg-emerald-700/80" : "bg-indigo-500/75"
                    }`}
                  />
                ) : (
                  <span className="w-2.5 h-0.5 border-t border-dashed border-slate-300" />
                )}
                Current pace
              </span>
            </div>
          )}
        </div>

        <div
          role="group"
          aria-label="Growth chart type"
          className="inline-flex items-center bg-slate-950/85 border border-white/10 rounded-xl p-0.5 shrink-0"
        >
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setChartType("BAR");
            }}
            aria-pressed={chartType === "BAR"}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              chartType === "BAR"
                ? "bg-indigo-500 text-white shadow-xs"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <BarChart3 className="w-3 h-3" />
            Bar
          </button>
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setChartType("LINE");
            }}
            aria-pressed={chartType === "LINE"}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              chartType === "LINE"
                ? "bg-indigo-500 text-white shadow-xs"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <LineChart className="w-3 h-3" />
            Line
          </button>
        </div>
      </div>

      {/* Responsive Dual-Series Chart */}
      <div className="relative rounded-2xl bg-slate-950/65 border border-white/10 p-3 pt-4">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 items-start">
          <div className="h-44 flex flex-col justify-between text-right text-[10px] leading-none font-semibold text-slate-400 tabular-nums pr-1 select-none">
            <span className="-translate-y-0.5">{formatAxisTick(chartMax)}</span>
            <span>{formatAxisTick(chartMax / 2)}</span>
            <span className="translate-y-0.5">{formatAxisTick(0)}</span>
          </div>

          <div className="space-y-1.5 min-w-0">
            {chartType === "BAR" ? (
              <div className="relative h-44 flex items-end gap-[2px] sm:gap-1.5">
                <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                  <div className="border-t border-white/10 border-dashed" />
                  <div className="border-t border-white/10 border-dashed" />
                  <div className="border-t border-white/15" />
                </div>

                {result.buckets.map((b, i) => {
                  const pVal = getProjVal(b);
                  const bVal = getBaseVal(b);
                  const basePct =
                    bVal > 0 ? Math.max(2, Math.min(100, (bVal / chartMax) * 100)) : 0;
                  const extraVal = Math.max(0, pVal - bVal);
                  const extraPct =
                    extraVal > 0 ? Math.max(1.5, Math.min(100 - basePct, (extraVal / chartMax) * 100)) : 0;
                  const projPct =
                    pVal > 0 ? Math.max(2, Math.min(100, (pVal / chartMax) * 100)) : 0;
                  const isActive = activeIdx === i;

                  return (
                    <button
                      key={b.key}
                      type="button"
                      onClick={() => setActiveIdx(isActive ? null : i)}
                      onMouseEnter={() => setActiveIdx(i)}
                      onMouseLeave={() => setActiveIdx(null)}
                      aria-label={`${b.label}: ${formatVal(pVal)}`}
                      className="relative z-10 flex-1 h-full flex items-end justify-center group focus:outline-none"
                    >
                      {pVal >= bVal ? (
                        <div
                          style={{ height: `${Math.min(100, basePct + extraPct)}%` }}
                          className={`w-full max-w-[34px] rounded-t-md overflow-hidden flex flex-col-reverse transition-all duration-300 ${
                            isActive ? "brightness-115 shadow-md" : ""
                          }`}
                        >
                          <div
                            style={{
                              height: `${
                                basePct + extraPct > 0
                                  ? (basePct / (basePct + extraPct)) * 100
                                  : 0
                              }%`,
                            }}
                            className={
                              unit === "MONEY"
                                ? "w-full bg-emerald-700/75"
                                : "w-full bg-indigo-500/65"
                            }
                          />
                          {extraPct > 0 && (
                            <div
                              style={{
                                height: `${(extraPct / (basePct + extraPct)) * 100}%`,
                              }}
                              className={
                                unit === "MONEY"
                                  ? "w-full bg-gradient-to-t from-emerald-400 to-teal-200"
                                  : "w-full bg-gradient-to-t from-amber-400 to-yellow-200"
                              }
                            />
                          )}
                        </div>
                      ) : (
                        <div
                          style={{ height: `${projPct}%` }}
                          className="w-full max-w-[34px] rounded-t-md bg-rose-400/80 transition-all duration-300"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <DualGrowthLinePlot
                buckets={result.buckets}
                getProjVal={getProjVal}
                getBaseVal={getBaseVal}
                chartMax={chartMax}
                unit={unit}
                activeIdx={activeIdx}
                setActiveIdx={setActiveIdx}
                formatVal={formatVal}
              />
            )}

            {/* X-axis labels */}
            {result.buckets.length > 12 ? (
              <div className="relative h-4 text-[9px] sm:text-[10px] text-slate-400 select-none">
                {[0, 1, 2, 3, 4].map((step) => {
                  const idx = Math.round((step * (result.buckets.length - 1)) / 4);
                  const b = result.buckets[idx];
                  if (!b) return null;
                  const isFirst = step === 0;
                  const isLast = step === 4;
                  const leftPct = ((idx + 0.5) / result.buckets.length) * 100;
                  return (
                    <span
                      key={b.key}
                      style={{ left: `${leftPct}%` }}
                      className={`absolute top-0 whitespace-nowrap tabular-nums ${
                        isFirst
                          ? "translate-x-0"
                          : isLast
                            ? "-translate-x-full"
                            : "-translate-x-1/2"
                      }`}
                    >
                      {b.label}
                    </span>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center gap-[2px] sm:gap-1.5 text-[9px] sm:text-[10px] text-slate-400 select-none">
                {result.buckets.map((b, i) => (
                  <div
                    key={b.key}
                    className="flex-1 text-center truncate tabular-nums"
                  >
                    {i % labelStride === 0 || i === result.buckets.length - 1 ? b.label : ""}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Quick encouragement line */}
      <div className="text-[11px] text-slate-400 flex items-center gap-1.5 px-1">
        <TrendingUp className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
        <span>
          {isHigher
            ? `Stepping up to ${targetDaily} cr/day adds ${
                unit === "MONEY"
                  ? formatMoney(result.deltaMoneyMinor, currencySymbol)
                  : `${result.deltaCredits} credits`
              } extra in ${result.totalDays} days!`
            : `Drag the slider above to see how boosting your daily credits grows your savings.`}
        </span>
      </div>
    </div>
  );
}

function DualGrowthLinePlot({
  buckets,
  getProjVal,
  getBaseVal,
  chartMax,
  unit,
  activeIdx,
  setActiveIdx,
  formatVal,
}: {
  buckets: GrowthBucket[];
  getProjVal: (b: GrowthBucket) => number;
  getBaseVal: (b: GrowthBucket) => number;
  chartMax: number;
  unit: ChartUnit;
  activeIdx: number | null;
  setActiveIdx: (idx: number | null) => void;
  formatVal: (val: number) => string;
}) {
  const n = buckets.length;
  const projPts = buckets.map((b, i) => ({
    xPct: ((i + 0.5) / Math.max(1, n)) * 100,
    yPct: 100 - Math.max(0, Math.min(100, (getProjVal(b) / chartMax) * 100)),
    value: getProjVal(b),
    label: b.label,
    key: b.key,
  }));
  const basePts = buckets.map((b, i) => ({
    xPct: ((i + 0.5) / Math.max(1, n)) * 100,
    yPct: 100 - Math.max(0, Math.min(100, (getBaseVal(b) / chartMax) * 100)),
  }));

  const toLine = (pts: { xPct: number; yPct: number }[]) =>
    pts
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.xPct.toFixed(3)} ${p.yPct.toFixed(3)}`)
      .join(" ");

  const projPath = toLine(projPts);
  const basePath = toLine(basePts);
  const areaPath =
    projPts.length > 0
      ? `${projPath} L ${projPts[projPts.length - 1].xPct.toFixed(3)} 100 L ${projPts[0].xPct.toFixed(3)} 100 Z`
      : "";

  const isMoney = unit === "MONEY";
  const strokeColor = isMoney ? "#6ee7b7" : "#fcd34d";
  const gradId = isMoney ? "cq-growth-grad-money" : "cq-growth-grad-credits";
  const activePt = activeIdx !== null ? projPts[activeIdx] : null;

  return (
    <div className="relative h-44 w-full">
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
        <div className="border-t border-white/10 border-dashed" />
        <div className="border-t border-white/10 border-dashed" />
        <div className="border-t border-white/15" />
      </div>

      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop
              offset="0%"
              stopColor={isMoney ? "#34d399" : "#fbbf24"}
              stopOpacity="0.34"
            />
            <stop
              offset="100%"
              stopColor={isMoney ? "#059669" : "#6366f1"}
              stopOpacity="0.02"
            />
          </linearGradient>
        </defs>
        {projPts.length > 1 && <path d={areaPath} fill={`url(#${gradId})`} />}
        {basePts.length > 1 && (
          <path
            d={basePath}
            fill="none"
            stroke="rgba(148,163,184,0.65)"
            strokeWidth="1.8"
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {projPts.length > 1 && (
          <path
            d={projPath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {activePt && (
        <div
          style={{ left: `${activePt.xPct}%` }}
          className="pointer-events-none absolute inset-y-0 -translate-x-1/2 border-l border-dashed border-white/25"
        />
      )}

      {projPts.map((p, i) => {
        const isActive = activeIdx === i;
        if (n > 14 && !isActive && i % 5 !== 0 && i !== n - 1) return null;
        return (
          <span
            key={p.key}
            style={{ left: `${p.xPct}%`, top: `${p.yPct}%` }}
            className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-150 ${
              isActive
                ? isMoney
                  ? "w-3 h-3 bg-emerald-200 ring-4 ring-emerald-400/35"
                  : "w-3 h-3 bg-amber-200 ring-4 ring-amber-400/35"
                : n > 14
                  ? isMoney
                    ? "w-1.5 h-1.5 bg-emerald-300"
                    : "w-1.5 h-1.5 bg-amber-300"
                  : isMoney
                    ? "w-2 h-2 bg-emerald-300 ring-2 ring-slate-950"
                    : "w-2 h-2 bg-amber-300 ring-2 ring-slate-950"
            }`}
          />
        );
      })}

      <div className="relative z-10 flex h-full w-full">
        {projPts.map((p, i) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setActiveIdx(activeIdx === i ? null : i)}
            onMouseEnter={() => setActiveIdx(i)}
            onMouseLeave={() => setActiveIdx(null)}
            aria-label={`${p.label}: ${formatVal(p.value)}`}
            className="flex-1 h-full focus:outline-none"
          />
        ))}
      </div>
    </div>
  );
}
