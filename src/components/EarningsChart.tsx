"use client";

import React, { useEffect, useState } from "react";
import {
  BarChart3,
  Clock,
  Coins,
  Images,
  LineChart,
  Rocket,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import QuestPhotoGallery from "@/components/QuestPhotoGallery";
import SavingsGrowthCalculator from "@/components/SavingsGrowthCalculator";
import type {
  EarningsStatsResponse,
  PublicProfile,
  QuestAvgTimeStat,
  StatsRange,
} from "@/db/types";
import { formatMoney } from "@/lib/client-types";
import { niceChartMax } from "@/lib/growth";
import { playSound } from "@/lib/sounds";

const RANGE_OPTIONS: { value: StatsRange; label: string }[] = [
  { value: "WEEK", label: "Week" },
  { value: "MONTH", label: "Month" },
  { value: "YEAR", label: "Year" },
  { value: "ALL_TIME", label: "All Time" },
];

type ChartUnit = "CREDITS" | "MONEY";
type ChartType = "BAR" | "LINE";
type AnalyticsSubTab =
  | "OVERVIEW"
  | "TOTALS"
  | "CHORE_TIMES"
  | "GROWTH"
  | "GALLERY";
type TotalSeriesMode = "BALANCE" | "EARNED";
type ChoreTimeFilter = "ALL" | "CHORE" | "HABIT";

const CHART_TYPE_STORAGE_KEY = "chorequest_chart_type";

interface EarningsChartProps {
  currencySymbol: string;
  /** Optional list of kids to enable parent filtering (`All Kids` + each kid). */
  kids?: PublicProfile[];
  /** Lock to a specific kid ID (used on KidDashboard or per-kid view). */
  fixedKidId?: number;
  /** Optional compact title override. */
  title?: string;
  rateCredits?: number;
  rateMoneyMinor?: number;
  investmentEnabled?: boolean;
  investmentBps?: number;
  investmentIntervalDays?: number;
  timezone?: string;
}

export default function EarningsChart({
  currencySymbol,
  kids,
  fixedKidId,
  title = "Analytics & Earnings",
  rateCredits = 100,
  rateMoneyMinor = 5000,
  investmentEnabled = false,
  investmentBps = 200,
  investmentIntervalDays = 1,
  timezone,
}: EarningsChartProps) {
  const [range, setRange] = useState<StatsRange>("WEEK");
  const [unit, setUnit] = useState<ChartUnit>("CREDITS");
  const [chartType, setChartType] = useState<ChartType>("BAR");
  const [subTab, setSubTab] = useState<AnalyticsSubTab>("OVERVIEW");
  const [totalMode, setTotalMode] = useState<TotalSeriesMode>("BALANCE");
  const [choreFilter, setChoreFilter] = useState<ChoreTimeFilter>("ALL");
  const [selectedKidId, setSelectedKidId] = useState<number | "ALL">(
    fixedKidId ?? "ALL"
  );
  const [stats, setStats] = useState<EarningsStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    try {
      const saved = window.localStorage.getItem(CHART_TYPE_STORAGE_KEY);
      if (saved === "BAR" || saved === "LINE") {
        queueMicrotask(() => {
          if (active) setChartType(saved);
        });
      }
    } catch {
      // ignore storage errors
    }
    return () => {
      active = false;
    };
  }, []);

  const handleSetChartType = (next: ChartType) => {
    playSound("tap");
    setChartType(next);
    try {
      window.localStorage.setItem(CHART_TYPE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const effectiveKidId = fixedKidId ?? selectedKidId;

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const qs = new URLSearchParams({
      range,
      kidId: effectiveKidId === "ALL" ? "ALL" : String(effectiveKidId),
    });
    fetch(`/api/stats?${qs.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: EarningsStatsResponse | null) => {
        if (!cancelled && json) {
          setStats(json);
          setActiveIdx(null);
        }
      })
      .catch(() => {
        // ignore abort
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [range, effectiveKidId]);

  const buckets = stats?.buckets ?? [];
  const getVal = (b: EarningsStatsResponse["buckets"][number]) => {
    if (subTab === "TOTALS") {
      if (totalMode === "EARNED") {
        return unit === "MONEY"
          ? b.cumulative_earned_money_minor / 100
          : b.cumulative_earned_credits;
      }
      return unit === "MONEY"
        ? b.cumulative_money_minor / 100
        : b.cumulative_credits;
    }
    return unit === "MONEY" ? b.money_minor / 100 : b.credits;
  };

  const maxRaw = Math.max(0, ...buckets.map(getVal));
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
    activeIdx !== null && buckets[activeIdx] ? buckets[activeIdx] : null;

  // Pick evenly spaced X-axis labels so 30-day Month chart stays readable on mobile
  const labelStride =
    buckets.length <= 7
      ? 1
      : buckets.length <= 12
        ? 2
        : Math.max(1, Math.ceil(buckets.length / 6));

  return (
    <section className="rounded-3xl border border-indigo-400/20 bg-slate-900/80 p-4 sm:p-5 space-y-3.5 shadow-lg">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <TrendingUp className="w-4 h-4 text-amber-300 shrink-0" />
          <h3 className="text-sm sm:text-base font-bold text-white truncate">
            {title}
          </h3>
        </div>

      {/* Unit toggle: Credits vs Currency (hidden on Photo Gallery) */}
      {subTab !== "GALLERY" && (
        <div
          role="group"
          aria-label="Chart scale unit"
          className="inline-flex items-center bg-slate-950/80 border border-white/10 rounded-xl p-0.5"
        >
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setUnit("CREDITS");
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              unit === "CREDITS"
                ? "bg-amber-400 text-slate-950 shadow-xs"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <Coins className="w-3 h-3" />
            Credits
          </button>
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setUnit("MONEY");
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
              unit === "MONEY"
                ? "bg-emerald-400 text-slate-950 shadow-xs"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <span>{currencySymbol}</span>
            <span>{currencySymbol === "₹" ? "Rupees" : "Cash"}</span>
          </button>
        </div>
      )}
      </div>

      {/* Range Selector + Optional Kid Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {subTab !== "GROWTH" && subTab !== "GALLERY" && (
          <div
            role="group"
            aria-label="Chart time range"
            className="inline-flex flex-wrap items-center gap-1 bg-slate-950/70 p-1 rounded-xl border border-white/10"
          >
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  playSound("tap");
                  setLoading(true);
                  setRange(opt.value);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap ${
                  range === opt.value
                    ? "bg-indigo-500 text-white shadow-xs"
                    : "text-slate-300 hover:bg-white/5"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        {kids && kids.length > 0 && fixedKidId === undefined && (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => {
                playSound("tap");
                setLoading(true);
                setSelectedKidId("ALL");
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                selectedKidId === "ALL"
                  ? "bg-white/15 border-white/30 text-white"
                  : "bg-slate-950/60 border-white/10 text-slate-400 hover:text-white"
              }`}
            >
              All Kids
            </button>
            {kids.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => {
                  playSound("tap");
                  setLoading(true);
                  setSelectedKidId(k.id);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition inline-flex items-center gap-1 ${
                  selectedKidId === k.id
                    ? "bg-indigo-500/30 border-indigo-300/50 text-indigo-100"
                    : "bg-slate-950/60 border-white/10 text-slate-400 hover:text-white"
                }`}
              >
                <span>{k.avatar_emoji}</span>
                <span>{k.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Compact KPI Strip (historical analytics sub-tabs) */}
      {stats && subTab !== "GROWTH" && subTab !== "GALLERY" && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          <div className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Earned ({stats.days_in_range}d)
            </div>
            <div className="text-base sm:text-lg font-extrabold text-amber-300 tabular-nums">
              {unit === "MONEY"
                ? formatMoney(stats.total_money_minor, currencySymbol)
                : `${stats.total_credits} cr`}
            </div>
            <div className="text-[10px] text-slate-400 tabular-nums">
              {unit === "MONEY"
                ? `${stats.total_credits} cr total`
                : formatMoney(stats.total_money_minor, currencySymbol)}
            </div>
          </div>

          <div className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 truncate">
              Avg {unit === "MONEY" ? (currencySymbol === "₹" ? "₹" : currencySymbol) : "Cr"} / Day
            </div>
            <div className="text-base sm:text-lg font-extrabold text-emerald-300 tabular-nums">
              {unit === "MONEY"
                ? `${formatMoney(stats.avg_daily_money_minor, currencySymbol)}/d`
                : `${stats.avg_daily_credits} cr/d`}
            </div>
            <div className="text-[10px] text-slate-400 tabular-nums">
              {unit === "MONEY"
                ? `${stats.avg_daily_credits} cr/d`
                : `${formatMoney(stats.avg_daily_money_minor, currencySymbol)}/d`}
            </div>
          </div>

          <div className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Avg Chores / Day
            </div>
            <div className="text-base sm:text-lg font-extrabold text-sky-300 tabular-nums">
              {stats.avg_daily_quests}/d
            </div>
            <div className="text-[10px] text-slate-400 tabular-nums">
              {stats.total_quests} done in {stats.days_in_range}d
            </div>
          </div>

          <div className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Quests / Spent
            </div>
            <div className="text-base sm:text-lg font-extrabold text-white tabular-nums">
              {stats.total_quests}
            </div>
            <div className="text-[10px] text-indigo-200/80 tabular-nums">
              Spent {stats.total_spent_credits} cr
            </div>
          </div>
        </div>
      )}

      {/* Analytics Sub-Tab Switcher: Overview Chart vs Total Credits vs Avg Chore Times */}
      <div
        role="tablist"
        aria-label="Analytics sections"
        className="flex flex-wrap items-center gap-1 bg-slate-950/80 border border-white/10 rounded-xl p-1 w-fit max-w-full"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "OVERVIEW"}
          onClick={() => {
            playSound("tap");
            setSubTab("OVERVIEW");
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition whitespace-nowrap ${
            subTab === "OVERVIEW"
              ? "bg-indigo-500 text-white shadow-xs"
              : "text-slate-300 hover:bg-white/5"
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Per Day
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "TOTALS"}
          onClick={() => {
            playSound("tap");
            setSubTab("TOTALS");
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition whitespace-nowrap ${
            subTab === "TOTALS"
              ? "bg-indigo-500 text-white shadow-xs"
              : "text-slate-300 hover:bg-white/5"
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          Total Credits
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "CHORE_TIMES"}
          onClick={() => {
            playSound("tap");
            setSubTab("CHORE_TIMES");
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition whitespace-nowrap ${
            subTab === "CHORE_TIMES"
              ? "bg-indigo-500 text-white shadow-xs"
              : "text-slate-300 hover:bg-white/5"
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          Avg Times
          {stats && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/15 tabular-nums">
              {stats.chore_avg_times.length}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "GROWTH"}
          onClick={() => {
            playSound("tap");
            setSubTab("GROWTH");
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition whitespace-nowrap ${
            subTab === "GROWTH"
              ? "bg-indigo-500 text-white shadow-xs"
              : "text-slate-300 hover:bg-white/5"
          }`}
        >
          <Rocket className="w-3.5 h-3.5" />
          Growth
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "GALLERY"}
          onClick={() => {
            playSound("tap");
            setSubTab("GALLERY");
          }}
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition whitespace-nowrap ${
            subTab === "GALLERY"
              ? "bg-indigo-500 text-white shadow-xs"
              : "text-slate-300 hover:bg-white/5"
          }`}
        >
          <Images className="w-3.5 h-3.5" />
          Photos
        </button>
      </div>

      {subTab === "GROWTH" ? (
        <SavingsGrowthCalculator
          key={String(effectiveKidId)}
          currencySymbol={currencySymbol}
          unit={unit}
          chartType={chartType}
          setChartType={handleSetChartType}
          rateCredits={rateCredits}
          rateMoneyMinor={rateMoneyMinor}
          startingCredits={stats?.current_balance_credits ?? 0}
          baselineDailyCredits={stats?.avg_daily_credits ?? 0}
          investmentEnabled={investmentEnabled}
          investmentBps={investmentBps}
          investmentIntervalDays={investmentIntervalDays}
        />
      ) : subTab === "GALLERY" ? (
        <QuestPhotoGallery
          kidFilter={effectiveKidId}
          showKidNames={fixedKidId === undefined && effectiveKidId === "ALL"}
          timezone={timezone}
        />
      ) : subTab === "CHORE_TIMES" ? (
        <ChoreAvgTimesPanel
          items={stats?.chore_avg_times ?? []}
          loading={loading && !stats}
          filter={choreFilter}
          setFilter={setChoreFilter}
        />
      ) : (
        <>
          {subTab === "TOTALS" && stats && (
            <TotalCreditsSummary
              stats={stats}
              unit={unit}
              currencySymbol={currencySymbol}
              totalMode={totalMode}
              setTotalMode={setTotalMode}
            />
          )}
          {/* Selected / Hovered Tooltip Bar + Bar / Line Toggle */}
      <div className="min-h-[28px] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 px-1">
        <div className="min-w-0 flex-1">
          {activeBucket ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span className="font-bold text-white">{activeBucket.label}:</span>
              <span className="font-bold text-amber-300">
                {formatVal(getVal(activeBucket))}
              </span>
              <span className="text-slate-400">
                {subTab === "TOTALS" ? (
                  <>
                    (delta +{activeBucket.credits} cr ·{" "}
                    {formatMoney(activeBucket.money_minor, currencySymbol)} ·{" "}
                    {activeBucket.quests} quest{activeBucket.quests === 1 ? "" : "s"})
                  </>
                ) : (
                  <>
                    ({activeBucket.credits} cr ·{" "}
                    {formatMoney(activeBucket.money_minor, currencySymbol)} ·{" "}
                    {activeBucket.quests} quest{activeBucket.quests === 1 ? "" : "s"})
                  </>
                )}
              </span>
            </div>
          ) : (
            <span className="text-slate-500 inline-flex items-center gap-1">
              {chartType === "LINE" ? (
                <LineChart className="w-3 h-3" />
              ) : (
                <BarChart3 className="w-3 h-3" />
              )}
              <span>
                Tap or hover a {chartType === "LINE" ? "point" : "bar"} to inspect
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {stats && stats.total_streak_bonus_credits > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 text-orange-300/90 font-semibold tabular-nums">
              <Sparkles className="w-3 h-3" />+{stats.total_streak_bonus_credits} streak
            </span>
          )}
          <div
            role="group"
            aria-label="Chart type"
            className="inline-flex items-center bg-slate-950/85 border border-white/10 rounded-xl p-0.5"
          >
            <button
              type="button"
              onClick={() => handleSetChartType("BAR")}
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
              onClick={() => handleSetChartType("LINE")}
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
      </div>

      {/* Responsive Bar / Line Chart */}
      <div className="relative rounded-2xl bg-slate-950/65 border border-white/10 p-3 pt-4">
        {loading && !stats ? (
          <div className="h-44 flex items-center justify-center text-xs text-slate-400">
            Loading chart...
          </div>
        ) : buckets.length === 0 ? (
          <div className="h-44 flex items-center justify-center text-xs text-slate-400">
            No earnings recorded in this period yet.
          </div>
        ) : (
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 items-start">
            {/* Y-axis scale ticks aligned cleanly to gridlines */}
            <div className="h-40 flex flex-col justify-between text-right text-[10px] leading-none font-semibold text-slate-400 tabular-nums pr-1 select-none">
              <span className="-translate-y-0.5">{formatAxisTick(chartMax)}</span>
              <span>{formatAxisTick(chartMax / 2)}</span>
              <span className="translate-y-0.5">{formatAxisTick(0)}</span>
            </div>

            {/* Chart Plot + Gridlines */}
            <div className="space-y-1.5 min-w-0">
              {chartType === "BAR" ? (
                <div className="relative h-40 flex items-end gap-[2px] sm:gap-1.5">
                  {/* Horizontal gridlines */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                    <div className="border-t border-white/10 border-dashed" />
                    <div className="border-t border-white/10 border-dashed" />
                    <div className="border-t border-white/15" />
                  </div>

                  {buckets.map((b, i) => {
                    const v = getVal(b);
                    const pct = v > 0 ? Math.max(4, Math.min(100, (v / chartMax) * 100)) : 0;
                    const isActive = activeIdx === i;
                    return (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => setActiveIdx(isActive ? null : i)}
                        onMouseEnter={() => setActiveIdx(i)}
                        onMouseLeave={() => setActiveIdx(null)}
                        aria-label={`${b.label}: ${formatVal(v)}`}
                        className="relative z-10 flex-1 h-full flex items-end justify-center group focus:outline-none"
                      >
                        <div
                          style={{ height: `${pct}%` }}
                          className={`w-full max-w-[34px] rounded-t-md transition-all duration-300 ${
                            v === 0
                              ? "bg-white/5 min-h-[2px]"
                              : unit === "MONEY"
                                ? isActive
                                  ? "bg-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.45)]"
                                  : "bg-gradient-to-t from-emerald-600/80 to-emerald-300 group-hover:from-emerald-500 group-hover:to-emerald-200"
                                : isActive
                                  ? "bg-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.45)]"
                                  : "bg-gradient-to-t from-indigo-500/85 via-amber-400/90 to-yellow-300 group-hover:brightness-110"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <LineChartPlot
                  buckets={buckets}
                  getVal={getVal}
                  chartMax={chartMax}
                  unit={unit}
                  activeIdx={activeIdx}
                  setActiveIdx={setActiveIdx}
                  formatVal={formatVal}
                />
              )}

              {/* X-axis labels */}
              {buckets.length > 12 ? (
                <div className="relative h-4 text-[9px] sm:text-[10px] text-slate-400 select-none">
                  {[0, 1, 2, 3, 4].map((step) => {
                    const idx = Math.round((step * (buckets.length - 1)) / 4);
                    const b = buckets[idx];
                    if (!b) return null;
                    const isFirst = step === 0;
                    const isLast = step === 4;
                    const leftPct = ((idx + 0.5) / buckets.length) * 100;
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
                  {buckets.map((b, i) => (
                    <div
                      key={b.key}
                      className="flex-1 text-center truncate tabular-nums"
                    >
                      {i % labelStride === 0 || i === buckets.length - 1 ? b.label : ""}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
        </>
      )}
    </section>
  );
}

function TotalCreditsSummary({
  stats,
  unit,
  currencySymbol,
  totalMode,
  setTotalMode,
}: {
  stats: EarningsStatsResponse;
  unit: ChartUnit;
  currencySymbol: string;
  totalMode: TotalSeriesMode;
  setTotalMode: (m: TotalSeriesMode) => void;
}) {
  const sources = [
    {
      key: "quests",
      label: "Quests & Chores",
      credits: stats.total_quest_credits,
      barClass: "bg-amber-400",
      dotClass: "bg-amber-400",
    },
    {
      key: "streak",
      label: "Daily Streak",
      credits: stats.total_streak_bonus_credits,
      barClass: "bg-orange-400",
      dotClass: "bg-orange-400",
    },
    {
      key: "investment",
      label: "Investment",
      credits: stats.total_investment_bonus_credits,
      barClass: "bg-sky-400",
      dotClass: "bg-sky-400",
    },
    {
      key: "roundup",
      label: "Round-Ups",
      credits: stats.total_round_up_credits,
      barClass: "bg-emerald-400",
      dotClass: "bg-emerald-400",
    },
    {
      key: "bonus",
      label: "Bonuses / Other",
      credits: stats.total_bonus_credits,
      barClass: "bg-indigo-400",
      dotClass: "bg-indigo-400",
    },
  ];
  const sourceSum = Math.max(
    1,
    sources.reduce((s, item) => s + Math.max(0, item.credits), 0)
  );
  const hasAnySource = sources.some((s) => s.credits > 0);

  return (
    <div className="rounded-2xl bg-slate-950/65 border border-white/10 p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-white flex items-center gap-1.5">
          <Wallet className="w-3.5 h-3.5 text-amber-300" />
          Cumulative Total Credits
        </div>
        <div
          role="group"
          aria-label="Total series mode"
          className="inline-flex items-center bg-slate-900 border border-white/10 rounded-lg p-0.5"
        >
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setTotalMode("BALANCE");
            }}
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition ${
              totalMode === "BALANCE"
                ? "bg-amber-400 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Total Balance
          </button>
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setTotalMode("EARNED");
            }}
            className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition ${
              totalMode === "EARNED"
                ? "bg-indigo-500 text-white"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Total Earned
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
        <div className="rounded-xl bg-slate-900/75 border border-amber-400/20 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Current Balance
          </div>
          <div className="text-base font-extrabold text-amber-300 tabular-nums">
            {unit === "MONEY"
              ? formatMoney(stats.current_balance_money_minor, currencySymbol)
              : `${stats.current_balance_credits} cr`}
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            {unit === "MONEY"
              ? `${stats.current_balance_credits} cr`
              : formatMoney(stats.current_balance_money_minor, currencySymbol)}
          </div>
        </div>

        <div className="rounded-xl bg-slate-900/75 border border-emerald-400/20 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Lifetime Earned
          </div>
          <div className="text-base font-extrabold text-emerald-300 tabular-nums">
            {unit === "MONEY"
              ? formatMoney(stats.lifetime_earned_money_minor, currencySymbol)
              : `${stats.lifetime_earned_credits} cr`}
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            All time gross
          </div>
        </div>

        <div className="rounded-xl bg-slate-900/75 border border-white/10 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Lifetime Spent
          </div>
          <div className="text-base font-extrabold text-indigo-200 tabular-nums">
            {stats.lifetime_spent_credits} cr
          </div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            In range: {stats.total_spent_credits} cr
          </div>
        </div>

        <div className="rounded-xl bg-slate-900/75 border border-white/10 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Opening ({stats.days_in_range}d ago)
          </div>
          <div className="text-base font-extrabold text-white tabular-nums">
            {totalMode === "EARNED"
              ? `${stats.opening_earned_credits} cr`
              : `${stats.opening_balance_credits} cr`}
          </div>
          <div className="text-[10px] text-emerald-300/90 tabular-nums">
            +{stats.total_credits} cr earned in range
          </div>
        </div>
      </div>

      {/* Breakdown of where earned credits in this range came from */}
      {hasAnySource && (
        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
            <span>Credits Breakdown ({stats.days_in_range}d)</span>
            <span className="tabular-nums text-slate-300">{stats.total_credits} cr total</span>
          </div>
          <div className="flex h-2 w-full rounded-full overflow-hidden bg-slate-800 border border-white/10">
            {sources.map((s) =>
              s.credits > 0 ? (
                <div
                  key={s.key}
                  style={{ width: `${(s.credits / sourceSum) * 100}%` }}
                  className={s.barClass}
                  title={`${s.label}: ${s.credits} cr`}
                />
              ) : null
            )}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-300 tabular-nums">
            {sources.map((s) =>
              s.credits > 0 ? (
                <span key={s.key} className="inline-flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-full ${s.dotClass}`} />
                  <span className="text-slate-400">{s.label}:</span>
                  <strong className="text-white">+{s.credits} cr</strong>
                </span>
              ) : null
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ChoreAvgTimesPanel({
  items,
  loading,
  filter,
  setFilter,
}: {
  items: QuestAvgTimeStat[];
  loading: boolean;
  filter: ChoreTimeFilter;
  setFilter: (next: ChoreTimeFilter) => void;
}) {
  const filtered =
    filter === "ALL" ? items : items.filter((item) => item.category === filter);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-slate-400">
          Average local time of day each chore or habit is completed.
        </p>
        <div
          role="group"
          aria-label="Filter chore times by category"
          className="inline-flex items-center gap-1 bg-slate-950/80 border border-white/10 rounded-xl p-0.5"
        >
          {(
            [
              { value: "ALL", label: "All" },
              { value: "CHORE", label: "Chores" },
              { value: "HABIT", label: "Habits" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                playSound("tap");
                setFilter(opt.value);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                filter === opt.value
                  ? "bg-indigo-500 text-white"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl bg-slate-950/65 border border-white/10 p-6 text-center text-xs text-slate-400">
          Loading chore times...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-slate-950/65 border border-white/10 p-6 text-center text-xs text-slate-400">
          No active {filter === "HABIT" ? "habits" : filter === "CHORE" ? "chores" : "quests"} yet.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((q) => {
            const slots =
              q.time_slots && q.time_slots.length > 0
                ? q.time_slots
                : q.sample_count > 0 &&
                    q.avg_minutes_of_day !== null &&
                    q.avg_time_label
                  ? [
                      {
                        slot: 1,
                        sample_count: q.sample_count,
                        avg_minutes_of_day: q.avg_minutes_of_day,
                        avg_time_hhmm: q.avg_time_hhmm ?? "",
                        avg_time_label: q.avg_time_label,
                        earliest_minutes: q.earliest_minutes ?? q.avg_minutes_of_day,
                        earliest_time_label: q.earliest_time_label ?? q.avg_time_label,
                        latest_minutes: q.latest_minutes ?? q.avg_minutes_of_day,
                        latest_time_label: q.latest_time_label ?? q.avg_time_label,
                      },
                    ]
                  : [];
            const hasData = slots.length > 0;
            const slotColors = [
              {
                dot: "bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.75)]",
                bar: "bg-indigo-500/45",
                text: "text-amber-300",
              },
              {
                dot: "bg-sky-300 shadow-[0_0_8px_rgba(56,189,248,0.75)]",
                bar: "bg-sky-500/45",
                text: "text-sky-300",
              },
              {
                dot: "bg-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.75)]",
                bar: "bg-emerald-500/45",
                text: "text-emerald-300",
              },
            ];
            const ordinal = (n: number) =>
              n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`;

            return (
              <div
                key={q.quest_id}
                className="rounded-2xl bg-slate-950/65 border border-white/10 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-xl bg-slate-900 border border-white/10 flex items-center justify-center text-lg shrink-0">
                      {q.quest_icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-white truncate">
                        {q.quest_title}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400">
                        <span className="uppercase font-semibold">
                          {q.category === "HABIT" ? "Habit" : "Chore"}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">+{q.credit_reward} cr</span>
                        {hasData && (
                          <>
                            <span>·</span>
                            <span className="tabular-nums">
                              {q.sample_count} log{q.sample_count === 1 ? "" : "s"}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    {hasData ? (
                      slots.length === 1 ? (
                        <>
                          <div className="text-sm sm:text-base font-extrabold text-amber-300 tabular-nums leading-tight">
                            {slots[0].avg_time_label}
                          </div>
                          {slots[0].sample_count > 1 && (
                            <div className="text-[10px] text-slate-400 tabular-nums">
                              {slots[0].earliest_time_label} – {slots[0].latest_time_label}
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="flex flex-col items-end gap-0.5">
                          {slots.map((s, sIdx) => {
                            const palette = slotColors[sIdx % slotColors.length];
                            return (
                              <div
                                key={s.slot}
                                className="flex items-center gap-1.5 text-xs font-extrabold tabular-nums leading-tight"
                              >
                                <span className="text-[9.5px] font-semibold text-slate-400">
                                  {ordinal(s.slot)}
                                </span>
                                <span className={palette.text}>{s.avg_time_label}</span>
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : (
                      <div className="text-[11px] font-semibold text-slate-500">
                        No logs yet
                      </div>
                    )}
                  </div>
                </div>

                {hasData && (
                  <div className="space-y-1">
                    <div className="relative h-2 rounded-full bg-slate-900 border border-white/10 overflow-hidden">
                      {slots.map((s, sIdx) => {
                        const palette = slotColors[sIdx % slotColors.length];
                        const avgPct = Math.max(
                          0,
                          Math.min(100, (s.avg_minutes_of_day / 1440) * 100)
                        );
                        const startPct = Math.max(
                          0,
                          Math.min(100, (s.earliest_minutes / 1440) * 100)
                        );
                        const endPct = Math.max(
                          0,
                          Math.min(100, (s.latest_minutes / 1440) * 100)
                        );
                        return (
                          <React.Fragment key={s.slot}>
                            {endPct > startPct &&
                              (avgPct >= startPct && avgPct <= endPct ? (
                                <div
                                  style={{
                                    left: `${startPct}%`,
                                    width: `${Math.max(2, endPct - startPct)}%`,
                                  }}
                                  className={`absolute inset-y-0 rounded-full ${palette.bar}`}
                                />
                              ) : (
                                <>
                                  <div
                                    style={{
                                      left: `${endPct}%`,
                                      width: `${Math.max(1, 100 - endPct)}%`,
                                    }}
                                    className={`absolute inset-y-0 rounded-l-full ${palette.bar}`}
                                  />
                                  <div
                                    style={{
                                      left: "0%",
                                      width: `${Math.max(1, startPct)}%`,
                                    }}
                                    className={`absolute inset-y-0 rounded-r-full ${palette.bar}`}
                                  />
                                </>
                              ))}
                            <span
                              style={{ left: `${avgPct}%` }}
                              title={`${ordinal(s.slot)} avg: ${s.avg_time_label}`}
                              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border border-slate-950 ${palette.dot}`}
                            />
                          </React.Fragment>
                        );
                      })}
                    </div>
                    <div className="flex justify-between text-[9px] text-slate-500 tabular-nums select-none">
                      <span>12 AM</span>
                      <span>6 AM</span>
                      <span>12 PM</span>
                      <span>6 PM</span>
                      <span>12 AM</span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LineChartPlot({
  buckets,
  getVal,
  chartMax,
  unit,
  activeIdx,
  setActiveIdx,
  formatVal,
}: {
  buckets: EarningsStatsResponse["buckets"];
  getVal: (b: EarningsStatsResponse["buckets"][number]) => number;
  chartMax: number;
  unit: ChartUnit;
  activeIdx: number | null;
  setActiveIdx: (idx: number | null) => void;
  formatVal: (val: number) => string;
}) {
  const n = buckets.length;
  const points = buckets.map((b, i) => {
    const v = getVal(b);
    // Align each point to the horizontal center of its X-axis label column
    const xPct = ((i + 0.5) / Math.max(1, n)) * 100;
    const yPct = 100 - Math.max(0, Math.min(100, (v / chartMax) * 100));
    return { xPct, yPct, value: v, label: b.label, key: b.key };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.xPct.toFixed(3)} ${p.yPct.toFixed(3)}`)
    .join(" ");

  const first = points[0];
  const last = points[points.length - 1];
  const areaPath =
    points.length > 0
      ? `${linePath} L ${last.xPct.toFixed(3)} 100 L ${first.xPct.toFixed(3)} 100 Z`
      : "";

  const isMoney = unit === "MONEY";
  const strokeColor = isMoney ? "#6ee7b7" : "#fcd34d";
  const gradId = isMoney ? "cq-line-grad-money" : "cq-line-grad-credits";
  const activePoint =
    activeIdx !== null && points[activeIdx] ? points[activeIdx] : null;

  return (
    <div className="relative h-40 w-full">
      {/* Horizontal gridlines */}
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
        <div className="border-t border-white/10 border-dashed" />
        <div className="border-t border-white/10 border-dashed" />
        <div className="border-t border-white/15" />
      </div>

      {/* Area fill + Line stroke */}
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
              stopOpacity="0.38"
            />
            <stop
              offset="100%"
              stopColor={isMoney ? "#059669" : "#6366f1"}
              stopOpacity="0.02"
            />
          </linearGradient>
        </defs>
        {points.length > 1 && <path d={areaPath} fill={`url(#${gradId})`} />}
        {points.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      {/* Active vertical crosshair */}
      {activePoint && (
        <div
          style={{ left: `${activePoint.xPct}%` }}
          className="pointer-events-none absolute inset-y-0 -translate-x-1/2 border-l border-dashed border-white/25"
        />
      )}

      {/* Perfectly circular HTML points (unaffected by SVG aspect scaling) */}
      {points.map((p, i) => {
        const isActive = activeIdx === i;
        const showDot = n <= 14 || isActive || p.value > 0;
        if (!showDot) return null;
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

      {/* Full-height interactive hover/tap hit columns */}
      <div className="relative z-10 flex h-full w-full">
        {points.map((p, i) => (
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
