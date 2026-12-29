"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Flame,
  Snowflake,
  Sparkles,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import type {
  HeatmapDayCell,
  KidActivityInsights,
  PublicProfile,
} from "@/db/types";
import { playSound } from "@/lib/sounds";

interface ActivityHeatmapAndRecordsProps {
  fixedKidId?: number;
  kids?: PublicProfile[];
  refreshKey?: number;
  timezone?: string;
}

function getCurrentMonthKey(timezone?: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || undefined,
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    if (y && m) return `${y}-${m}`;
  } catch {
    // Fallback to UTC
  }
  return new Date().toISOString().slice(0, 7);
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, 15));
  return dt.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatShortDay(dayKey: string | null): string {
  if (!dayKey) return "—";
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatTimestamp(raw: string, timezone?: string): string {
  const iso = raw.includes("T") ? raw : raw.replace(" ", "T") + "Z";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  try {
    return dt.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone || undefined,
    });
  } catch {
    return dt.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
}

export default function ActivityHeatmapAndRecords({
  fixedKidId,
  kids = [],
  refreshKey = 0,
  timezone,
}: ActivityHeatmapAndRecordsProps) {
  const [selectedKidId, setSelectedKidId] = useState<number | null>(
    fixedKidId ?? kids[0]?.id ?? null
  );
  const [monthKey, setMonthKey] = useState<string>(() =>
    getCurrentMonthKey(timezone)
  );
  const [data, setData] = useState<KidActivityInsights | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<HeatmapDayCell | null>(null);

  const effectiveKidId = fixedKidId ?? selectedKidId ?? kids[0]?.id ?? null;
  const maxMonthKey = useMemo(() => getCurrentMonthKey(timezone), [timezone]);

  useEffect(() => {
    if (!effectiveKidId) return;
    let cancelled = false;
    const params = new URLSearchParams({
      kidId: String(effectiveKidId),
      month: monthKey,
    });

    fetch(`/api/insights?${params.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load insights");
        return json as KidActivityInsights;
      })
      .then((insights) => {
        if (cancelled) return;
        setData(insights);
        setError(null);
        setLoading(false);
        setSelectedDay((prev) =>
          prev ? insights.days.find((d) => d.day_key === prev.day_key) ?? null : null
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Could not load insights");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveKidId, monthKey, refreshKey]);

  const nudge = useMemo(() => {
    const r = data?.records;
    if (!r) return null;
    if (r.best_day_credits > 0 && r.today_credits > 0 && r.today_credits >= r.best_day_credits) {
      return `🎉 New or tied Best Day Ever (${r.today_credits} cr)!`;
    }
    if (r.best_day_credits > 0 && r.today_credits > 0) {
      const gap = r.best_day_credits - r.today_credits;
      if (gap <= Math.max(25, Math.round(r.best_day_credits * 0.35))) {
        return `🔥 Just ${gap + 1} more cr today to beat your Best Day record!`;
      }
    }
    if (r.longest_streak_days > 0 && r.current_streak_days > 0) {
      const streakGap = r.longest_streak_days - r.current_streak_days;
      if (streakGap === 0) {
        return `🏆 You're at your longest streak ever (${r.current_streak_days} days)!`;
      }
      if (streakGap > 0 && streakGap <= 3) {
        return `⚡ ${streakGap} more day${streakGap === 1 ? "" : "s"} to tie your longest streak (${r.longest_streak_days}d)!`;
      }
    }
    if (r.best_week_credits > 0 && r.this_week_credits > 0) {
      const wGap = r.best_week_credits - r.this_week_credits;
      if (wGap === 0 || r.this_week_credits > r.best_week_credits) {
        return `🚀 New or tied Best Week Ever (${r.this_week_credits} cr)!`;
      }
      if (wGap <= Math.max(40, Math.round(r.best_week_credits * 0.25))) {
        return `✨ ${wGap + 1} cr away from beating your Best Week!`;
      }
    }
    return null;
  }, [data]);

  if (!effectiveKidId) {
    return null;
  }

  const leadingBlanks = data ? data.first_weekday : 0;
  const records = data?.records;

  return (
    <div className="space-y-4">
      {!fixedKidId && kids.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {kids.map((kid) => {
            const active = kid.id === effectiveKidId;
            return (
              <button
                key={kid.id}
                type="button"
                onClick={() => {
                  playSound("tap");
                  setLoading(true);
                  setSelectedDay(null);
                  setSelectedKidId(kid.id);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                  active
                    ? "bg-indigo-500/25 border-indigo-400/50 text-white"
                    : "bg-slate-950/60 border-white/10 text-slate-300 hover:bg-white/5"
                }`}
              >
                <span>{kid.avatar_emoji}</span>
                <span>{kid.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Personal Best Records */}
      <section className="glass-card rounded-3xl p-4 sm:p-5 border border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-amber-400/15 border border-amber-400/30 flex items-center justify-center">
              <Trophy className="w-4 h-4 text-amber-300" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white leading-tight">
                Personal Best Records
              </h3>
              <p className="text-[11px] text-slate-400">
                Your all-time milestones to beat
              </p>
            </div>
          </div>
          {nudge && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/30 text-[11px] font-bold text-amber-200">
              {nudge}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            {
              label: "Best Day Ever",
              value: records ? `${records.best_day_credits} cr` : "—",
              sub: records?.best_day_key
                ? formatShortDay(records.best_day_key)
                : "No earnings yet",
              icon: <Sparkles className="w-3.5 h-3.5 text-amber-300" />,
              accent: "from-amber-500/15 to-slate-950/60 border-amber-400/20",
            },
            {
              label: "Best Week Ever",
              value: records ? `${records.best_week_credits} cr` : "—",
              sub: records?.best_week_key
                ? `Wk of ${formatShortDay(records.best_week_key)}`
                : "No earnings yet",
              icon: <Zap className="w-3.5 h-3.5 text-indigo-300" />,
              accent: "from-indigo-500/15 to-slate-950/60 border-indigo-400/20",
            },
            {
              label: "Longest Streak",
              value: records ? `${records.longest_streak_days}d` : "—",
              sub: records
                ? `Current: ${records.current_streak_days}d`
                : "Daily quests",
              icon: <Flame className="w-3.5 h-3.5 text-rose-400" />,
              accent: "from-rose-500/15 to-slate-950/60 border-rose-400/20",
            },
            {
              label: "Most Chores / Day",
              value: records ? `${records.most_chores_day_count}` : "—",
              sub: records?.most_chores_day_key
                ? formatShortDay(records.most_chores_day_key)
                : "No chores yet",
              icon: <CalendarDays className="w-3.5 h-3.5 text-emerald-300" />,
              accent: "from-emerald-500/15 to-slate-950/60 border-emerald-400/20",
            },
          ].map((item) => (
            <div
              key={item.label}
              className={`rounded-2xl p-3 border bg-gradient-to-br ${item.accent}`}
            >
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </div>
              <div className="mt-1.5 text-lg sm:text-xl font-black text-white tabular-nums">
                {item.value}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                {item.sub}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Streak Heatmap Calendar */}
      <section className="glass-card rounded-3xl p-4 sm:p-5 border border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-400/15 border border-emerald-400/30 flex items-center justify-center">
              <CalendarDays className="w-4 h-4 text-emerald-300" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white leading-tight">
                Streak Heatmap Calendar
              </h3>
              <p className="text-[11px] text-slate-400">
                Tap any day to see completed chores & credits
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                playSound("tap");
                setLoading(true);
                setSelectedDay(null);
                setMonthKey((m) => shiftMonthKey(m, -1));
              }}
              aria-label="Previous month"
              className="p-1.5 rounded-xl bg-slate-950/70 border border-white/10 text-slate-200 hover:bg-white/10 transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="min-w-[116px] text-center text-xs font-bold text-white">
              {formatMonthLabel(monthKey)}
            </span>
            <button
              type="button"
              disabled={monthKey >= maxMonthKey}
              onClick={() => {
                playSound("tap");
                setLoading(true);
                setSelectedDay(null);
                setMonthKey((m) => shiftMonthKey(m, 1));
              }}
              aria-label="Next month"
              className="p-1.5 rounded-xl bg-slate-950/70 border border-white/10 text-slate-200 hover:bg-white/10 transition disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center text-[10px] font-bold text-slate-400">
          {["S", "M", "T", "W", "T", "F", "S"].map((w, idx) => (
            <div key={idx} className="py-1">
              {w}
            </div>
          ))}
        </div>

        {loading && !data ? (
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: 35 }).map((_, i) => (
              <div
                key={i}
                className="aspect-square rounded-xl bg-slate-900/60 border border-white/5 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: leadingBlanks }).map((_, i) => (
              <div key={`blank-${i}`} aria-hidden="true" />
            ))}
            {(data?.days ?? []).map((cell) => {
              const isSelected = selectedDay?.day_key === cell.day_key;
              let colorClasses =
                "bg-slate-900/70 border-white/8 text-slate-400 hover:border-white/25";
              if (cell.level === 3) {
                colorClasses =
                  "bg-sky-500/25 border-sky-400/50 text-sky-100 hover:border-sky-300";
              } else if (cell.level === 2) {
                colorClasses =
                  "bg-emerald-500/30 border-emerald-400/60 text-emerald-100 hover:border-emerald-300";
              } else if (cell.level === 1) {
                colorClasses =
                  "bg-amber-400/25 border-amber-400/55 text-amber-100 hover:border-amber-300";
              }
              if (cell.is_future) {
                colorClasses += " opacity-40";
              }
              if (cell.is_frozen && cell.level !== 3) {
                colorClasses += " ring-1 ring-sky-400/70";
              }
              if (isSelected) {
                colorClasses += " ring-2 ring-white scale-[1.03]";
              }

              return (
                <button
                  key={cell.day_key}
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    setSelectedDay(isSelected ? null : cell);
                  }}
                  aria-label={`${cell.day_key}: ${cell.quests} chores, ${cell.credits} credits${cell.is_frozen ? ", frozen" : ""}`}
                  className={`aspect-square rounded-xl border flex flex-col items-center justify-center p-0.5 transition text-[11px] sm:text-xs font-bold tabular-nums ${colorClasses}`}
                >
                  <span>{cell.day_num}</span>
                  {cell.is_frozen && cell.quests === 0 ? (
                    <Snowflake className="w-2.5 h-2.5 text-sky-300 mt-0.5" />
                  ) : cell.credits > 0 ? (
                    <span className="text-[9px] leading-none font-semibold opacity-90 hidden sm:block">
                      +{cell.credits}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[10px] sm:text-[11px] text-slate-400 pt-1">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-slate-900/70 border border-white/15" />
            None
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-amber-400/30 border border-amber-400/60" />
            Partial
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-emerald-500/35 border border-emerald-400/70" />
            Full / 3+ quests
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-sky-500/30 border border-sky-400/60" />
            Frozen
          </span>
        </div>

        {/* Selected Day Detail Drawer */}
        {selectedDay && (
          <div className="rounded-2xl bg-slate-950/80 border border-white/15 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold text-white">
                    {formatShortDay(selectedDay.day_key)}
                  </span>
                  {selectedDay.is_frozen && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/40 text-[10px] font-bold text-sky-200">
                      <Snowflake className="w-3 h-3" />
                      Frozen
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 tabular-nums">
                  {selectedDay.quests} chore{selectedDay.quests === 1 ? "" : "s"} ·{" "}
                  {selectedDay.credits} credits earned
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                aria-label="Close day details"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedDay.chores.length === 0 ? (
              <p className="text-xs text-slate-400">
                {selectedDay.is_frozen
                  ? "Streak was protected by a pause on this day."
                  : selectedDay.credits > 0
                    ? "Credits earned from bonuses/adjustments (no chore logs)."
                    : "No chores logged on this day."}
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {selectedDay.chores.map((ch, idx) => (
                  <li
                    key={`${ch.completed_at}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] border border-white/8 px-2.5 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-base shrink-0">{ch.quest_icon}</span>
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {ch.quest_title}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {formatTimestamp(ch.completed_at, timezone)}
                        </div>
                      </div>
                    </div>
                    <span className="font-bold text-amber-300 tabular-nums shrink-0">
                      +{ch.credits_awarded} cr
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
