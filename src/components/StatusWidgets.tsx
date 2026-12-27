"use client";

import React from "react";
import { CheckCircle2, Clock, Flame, Snowflake, Target } from "lucide-react";
import type { KidCreditGoalWithProgress, StreakPause } from "@/db/types";
import { playSound } from "@/lib/sounds";

export type StreakColorTone = "GREY" | "YELLOW" | "RED";

export interface StreakVisualState {
  tone: StreakColorTone;
  doneTodayCount: number;
  label: string;
  pillClass: string;
  cardClass: string;
  iconWrapClass: string;
  iconClass: string;
  countClass: string;
}

/**
 * Shared visual tone for daily streak widgets & parent kid badges:
 * - GREY: no chores completed or submitted yet today
 * - YELLOW: at least one chore done/submitted today (in progress)
 * - RED: all daily chores completed today (or 3+ done today)
 */
export function getStreakVisualState(input: {
  todayCompletedCount?: number;
  todayPendingCount?: number;
  allDailyDone?: boolean;
  isFrozen?: boolean;
}): StreakVisualState {
  const completed = input.todayCompletedCount ?? 0;
  const pending = input.todayPendingCount ?? 0;
  const doneTodayCount = completed + pending;

  if (doneTodayCount === 0) {
    return {
      tone: "GREY",
      doneTodayCount: 0,
      label: input.isFrozen ? "Frozen today" : "No chores yet",
      pillClass: input.isFrozen
        ? "bg-sky-500/15 text-sky-200 border-sky-400/30"
        : "bg-slate-800/90 text-slate-400 border-slate-600/40",
      cardClass:
        "bg-slate-900/75 border-slate-600/40 hover:border-slate-500/50",
      iconWrapClass: "bg-slate-800/90 border-slate-600/40",
      iconClass: "text-slate-500",
      countClass: "text-slate-300",
    };
  }

  if (input.allDailyDone || completed >= 3) {
    return {
      tone: "RED",
      doneTodayCount,
      label: input.allDailyDone
        ? "All done today!"
        : pending > 0
          ? `${completed} done · ${pending} pending`
          : `${completed} done today`,
      pillClass:
        "bg-rose-500/20 text-rose-200 border-rose-400/40",
      cardClass:
        "bg-gradient-to-br from-rose-500/22 via-orange-500/14 to-slate-900/90 border-rose-400/50 shadow-lg shadow-rose-500/15",
      iconWrapClass:
        "bg-gradient-to-br from-rose-500/35 to-amber-400/25 border-rose-300/50 shadow-[0_0_16px_rgba(244,63,94,0.35)]",
      iconClass: "text-rose-300 fill-orange-400/70",
      countClass: "text-rose-100",
    };
  }

  return {
    tone: "YELLOW",
    doneTodayCount,
    label:
      completed === 0 && pending > 0
        ? `${pending} pending today`
        : pending > 0
          ? `${completed} done · ${pending} pending`
          : `${completed} done today`,
    pillClass:
      "bg-amber-400/20 text-amber-200 border-amber-400/40",
    cardClass:
      "bg-gradient-to-br from-amber-500/20 via-yellow-500/10 to-slate-900/90 border-amber-400/45 shadow-lg shadow-amber-500/10",
    iconWrapClass:
      "bg-amber-400/25 border-amber-300/50 shadow-[0_0_16px_rgba(251,191,36,0.35)]",
    iconClass: "text-amber-300 fill-amber-400/65",
    countClass: "text-amber-100",
  };
}

interface StatusWidgetsProps {
  goals: KidCreditGoalWithProgress[];
  streakDays: number;
  todayCompletedCount: number;
  todayPendingCount: number;
  allDailyDone: boolean;
  activePause?: StreakPause | null;
  onGoalClick?: () => void;
}

export default function StatusWidgets({
  goals,
  streakDays,
  todayCompletedCount,
  todayPendingCount,
  allDailyDone,
  activePause,
  onGoalClick,
}: StatusWidgetsProps) {
  const uncompletedGoals = goals
    .filter((g) => !g.is_completed)
    .sort((a, b) => {
      // Show the most urgent active goal first (smallest remaining days, then fewest credits left)
      const dayDiff =
        (a.days_remaining > 0 ? a.days_remaining : 9999) -
        (b.days_remaining > 0 ? b.days_remaining : 9999);
      if (dayDiff !== 0) return dayDiff;
      return a.remaining_credits - b.remaining_credits;
    });

  const primaryGoal = uncompletedGoals[0] ?? goals[0] ?? null;
  const extraActiveCount = Math.max(0, uncompletedGoals.length - 1);
  const allCompleted = goals.length > 0 && uncompletedGoals.length === 0;

  const streakState = getStreakVisualState({
    todayCompletedCount,
    todayPendingCount,
    allDailyDone,
    isFrozen: Boolean(activePause),
  });

  const handleGoalWidgetTap = () => {
    playSound("tap");
    if (onGoalClick) {
      onGoalClick();
      return;
    }
    const el = document.getElementById("credit-goals-card");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  return (
    <section
      aria-label="Goal and streak widgets"
      className="grid grid-cols-2 gap-2.5 sm:gap-3.5"
    >
      {/* Widget 1: Credits remaining to reach goal */}
      <button
        type="button"
        onClick={handleGoalWidgetTap}
        className={`group text-left rounded-2xl border p-3.5 sm:p-4 transition hover:brightness-110 active:scale-[0.99] shadow-lg flex flex-col justify-between gap-2 min-w-0 ${
          allCompleted
            ? "bg-gradient-to-br from-emerald-500/20 via-teal-500/10 to-slate-900/90 border-emerald-400/45"
            : primaryGoal
              ? "bg-gradient-to-br from-indigo-500/15 via-slate-900/90 to-slate-900/95 border-indigo-400/30"
              : "bg-slate-900/75 border-white/10"
        }`}
      >
        <div className="flex items-center justify-between gap-2 w-full">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                allCompleted
                  ? "bg-emerald-400/20 border-emerald-300/40 text-emerald-300"
                  : "bg-amber-400/15 border-amber-300/30 text-amber-300"
              }`}
            >
              {allCompleted ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Target className="w-4 h-4" />
              )}
            </span>
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-300 truncate">
              {primaryGoal ? primaryGoal.title : "Goal Left"}
            </span>
          </div>
          {extraActiveCount > 0 && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-white/10 text-slate-300 shrink-0 tabular-nums">
              +{extraActiveCount}
            </span>
          )}
        </div>

        {!primaryGoal ? (
          <div className="space-y-0.5">
            <div className="text-lg sm:text-xl font-extrabold text-white">
              No goal yet
            </div>
            <div className="text-[10px] sm:text-[11px] text-indigo-300 font-semibold">
              Tap to set a target →
            </div>
          </div>
        ) : allCompleted ? (
          <div className="space-y-1">
            <div className="text-xl sm:text-2xl font-extrabold text-emerald-300 leading-tight tabular-nums">
              0 cr left
            </div>
            <div className="text-[10px] sm:text-[11px] font-semibold text-emerald-200/90">
              All {goals.length} goal{goals.length === 1 ? "" : "s"} reached!
            </div>
          </div>
        ) : (
          <div className="space-y-1.5 w-full">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-2xl sm:text-3xl font-extrabold text-amber-300 leading-none tabular-nums">
                {primaryGoal.remaining_credits}
              </span>
              <span className="text-[11px] sm:text-xs font-bold text-slate-300">
                cr to go
              </span>
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-800/90 overflow-hidden border border-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-400 via-amber-300 to-yellow-300 transition-all duration-500"
                style={{ width: `${primaryGoal.progress_pct}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-1 text-[10px] sm:text-[11px] text-slate-400 tabular-nums">
              <span className="inline-flex items-center gap-1 min-w-0 truncate">
                <Clock className="w-3 h-3 text-indigo-300 shrink-0" />
                <span className="truncate">{primaryGoal.eta_label}</span>
              </span>
              <span className="font-bold text-slate-300 shrink-0">
                {primaryGoal.progress_pct}%
              </span>
            </div>
          </div>
        )}
      </button>

      {/* Widget 2: Daily Streak (Grey until chore done, then Yellow or Red) */}
      <div
        data-streak-tone={streakState.tone}
        className={`rounded-2xl border p-3.5 sm:p-4 transition-all duration-300 flex flex-col justify-between gap-2 min-w-0 ${streakState.cardClass}`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`w-7 h-7 sm:w-8 sm:h-8 rounded-xl border flex items-center justify-center shrink-0 transition-all duration-300 ${streakState.iconWrapClass}`}
            >
              <Flame
                className={`w-4 h-4 sm:w-[18px] sm:h-[18px] transition-all duration-300 ${streakState.iconClass}`}
              />
            </span>
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-300 truncate">
              Daily Streak
            </span>
          </div>
          {activePause && (
            <Snowflake
              className="w-3.5 h-3.5 text-sky-300 shrink-0"
              aria-label="Streak frozen"
            />
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline gap-1.5">
            <span
              className={`text-2xl sm:text-3xl font-extrabold leading-none tabular-nums transition-colors ${streakState.countClass}`}
            >
              {streakDays}
            </span>
            <span className="text-[11px] sm:text-xs font-bold text-slate-400">
              {streakDays === 1 ? "day" : "days"}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${streakState.pillClass}`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  streakState.tone === "GREY"
                    ? "bg-slate-500"
                    : streakState.tone === "RED"
                      ? "bg-rose-400"
                      : "bg-amber-300"
                }`}
              />
              {streakState.label}
            </span>
            {streakDays > 0 && (
              <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                +{Math.min(streakDays, 30)}/day
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
