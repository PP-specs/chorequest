"use client";

import React, { useEffect, useState } from "react";
import { BarChart3, Coins, Sparkles, TrendingUp } from "lucide-react";
import type {
  EarningsStatsResponse,
  PublicProfile,
  StatsRange,
} from "@/db/types";
import { formatMoney } from "@/lib/client-types";
import { playSound } from "@/lib/sounds";

const RANGE_OPTIONS: { value: StatsRange; label: string }[] = [
  { value: "WEEK", label: "Week" },
  { value: "MONTH", label: "Month" },
  { value: "YEAR", label: "Year" },
  { value: "ALL_TIME", label: "All Time" },
];

type ChartUnit = "CREDITS" | "MONEY";

interface EarningsChartProps {
  currencySymbol: string;
  /** Optional list of kids to enable parent filtering (`All Kids` + each kid). */
  kids?: PublicProfile[];
  /** Lock to a specific kid ID (used on KidDashboard or per-kid view). */
  fixedKidId?: number;
  /** Optional compact title override. */
  title?: string;
}

export default function EarningsChart({
  currencySymbol,
  kids,
  fixedKidId,
  title = "Earnings Overview",
}: EarningsChartProps) {
  const [range, setRange] = useState<StatsRange>("WEEK");
  const [unit, setUnit] = useState<ChartUnit>("CREDITS");
  const [selectedKidId, setSelectedKidId] = useState<number | "ALL">(
    fixedKidId ?? "ALL"
  );
  const [stats, setStats] = useState<EarningsStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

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
  const getVal = (b: { credits: number; money_minor: number }) =>
    unit === "MONEY" ? b.money_minor / 100 : b.credits;

  const maxRaw = Math.max(0, ...buckets.map(getVal));
  const chartMax = maxRaw <= 0 ? (unit === "MONEY" ? 10 : 10) : maxRaw;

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

        {/* Unit toggle: Credits vs Currency */}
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
      </div>

      {/* Range Selector + Optional Kid Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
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

      {/* Compact KPI Strip */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Earned
            </div>
            <div className="text-base sm:text-lg font-extrabold text-amber-300 tabular-nums">
              {unit === "MONEY"
                ? formatMoney(stats.total_money_minor, currencySymbol)
                : `${stats.total_credits} cr`}
            </div>
          </div>
          <div className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {unit === "MONEY" ? "In Credits" : "Cash Value"}
            </div>
            <div className="text-base sm:text-lg font-extrabold text-emerald-300 tabular-nums">
              {unit === "MONEY"
                ? `${stats.total_credits} cr`
                : formatMoney(stats.total_money_minor, currencySymbol)}
            </div>
          </div>
          <div className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Quests Done
            </div>
            <div className="text-base sm:text-lg font-extrabold text-white tabular-nums">
              {stats.total_quests}
            </div>
          </div>
          <div className="rounded-xl bg-slate-950/65 border border-white/10 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Spent
            </div>
            <div className="text-base sm:text-lg font-extrabold text-indigo-200 tabular-nums">
              {stats.total_spent_credits} cr
            </div>
          </div>
        </div>
      )}

      {/* Selected / Hovered Tooltip Bar */}
      <div className="min-h-[22px] flex items-center justify-between text-[11px] text-slate-300 px-1">
        {activeBucket ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
            <span className="font-bold text-white">{activeBucket.label}:</span>
            <span className="font-bold text-amber-300">
              {formatVal(getVal(activeBucket))}
            </span>
            <span className="text-slate-400">
              ({activeBucket.credits} cr ·{" "}
              {formatMoney(activeBucket.money_minor, currencySymbol)} ·{" "}
              {activeBucket.quests} quest{activeBucket.quests === 1 ? "" : "s"})
            </span>
          </div>
        ) : (
          <span className="text-slate-500 inline-flex items-center gap-1">
            <BarChart3 className="w-3 h-3" />
            Tap or hover a bar to inspect exact values
          </span>
        )}
        {stats && stats.total_streak_bonus_credits > 0 && (
          <span className="hidden sm:inline-flex items-center gap-1 text-orange-300/90 font-semibold tabular-nums">
            <Sparkles className="w-3 h-3" />+{stats.total_streak_bonus_credits} streak
          </span>
        )}
      </div>

      {/* Responsive Bar Chart */}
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

            {/* Bars + Gridlines */}
            <div className="space-y-1.5 min-w-0">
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

              {/* X-axis labels */}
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
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
