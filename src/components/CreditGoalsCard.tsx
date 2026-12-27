"use client";

import React, { useState } from "react";
import {
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  Clock,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Trash2,
  Zap,
} from "lucide-react";
import Modal from "@/components/Modal";
import type { CreditGoalPeriod, KidCreditGoalWithProgress } from "@/db/types";
import { estimateGoalEtaAtPace } from "@/lib/growth";
import { playSound } from "@/lib/sounds";

const PERIOD_OPTIONS: { value: CreditGoalPeriod; label: string }[] = [
  { value: "DAILY", label: "Per Day" },
  { value: "WEEKLY", label: "Per Week" },
  { value: "MONTHLY", label: "Per Month" },
  { value: "CUSTOM", label: "Custom" },
];

const TARGET_PRESETS = [25, 50, 100, 250, 500];

function todayLocalKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDaysLocalKey(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatPeriodBadge(g: KidCreditGoalWithProgress): string {
  if (g.period_type === "DAILY") return "Per Day";
  if (g.period_type === "WEEKLY") return "Per Week";
  if (g.period_type === "MONTHLY") return "Per Month";
  return `${g.window_start_day} → ${g.window_end_day}`;
}

function formatGoalBasis(g: KidCreditGoalWithProgress): string {
  if (g.period_type === "DAILY") return "today";
  if (g.period_type === "WEEKLY") return "this week";
  if (g.period_type === "MONTHLY") return "this month";
  return "in date range";
}

interface CreditGoalsCardProps {
  goals: KidCreditGoalWithProgress[];
  onRefresh: () => Promise<void> | void;
  onSuccess?: (msg: string) => void;
  onError?: (msg: string) => void;
  expanded?: boolean;
  onToggleExpand?: (next: boolean) => void;
}

const INPUT_CLS =
  "w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none";

export default function CreditGoalsCard({
  goals,
  onRefresh,
  onSuccess,
  onError,
  expanded: controlledExpanded,
  onToggleExpand,
}: CreditGoalsCardProps) {
  const [internalExpanded, setInternalExpanded] = useState(false);
  const isExpanded = controlledExpanded ?? internalExpanded;
  const setExpanded = (next: boolean) => {
    setInternalExpanded(next);
    onToggleExpand?.(next);
  };
  const [openPaceGoalIds, setOpenPaceGoalIds] = useState<Record<number, boolean>>({});
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [periodType, setPeriodType] = useState<CreditGoalPeriod>("DAILY");
  const [targetCredits, setTargetCredits] = useState("50");
  const [startDayKey, setStartDayKey] = useState(() => todayLocalKey());
  const [endDayKey, setEndDayKey] = useState(() => addDaysLocalKey(6));
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [paceOverrides, setPaceOverrides] = useState<Record<number, number>>({});

  function applyCustomDays(spanDays: number) {
    playSound("tap");
    setStartDayKey(todayLocalKey());
    setEndDayKey(addDaysLocalKey(Math.max(0, spanDays - 1)));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setLocalError(null);
    try {
      const res = await fetch("/api/credit-goals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || undefined,
          periodType,
          targetCredits: Number(targetCredits),
          startDayKey: periodType === "CUSTOM" ? startDayKey : null,
          endDayKey: periodType === "CUSTOM" ? endDayKey : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setLocalError(json.error || "Could not create goal");
        return;
      }
      playSound("questSubmit");
      setModalOpen(false);
      setTitle("");
      setExpanded(true);
      onSuccess?.(`🎯 Set goal: ${(json.goal as KidCreditGoalWithProgress).title}!`);
      await onRefresh();
    } catch {
      playSound("pinError");
      setLocalError("Network error saving credit goal");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(goalId: number) {
    playSound("tap");
    setDeletingId(goalId);
    try {
      const res = await fetch(`/api/credit-goals/${goalId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        playSound("pinError");
        onError?.(json.error || "Could not remove goal");
        return;
      }
      onSuccess?.("Removed credit goal");
      await onRefresh();
    } catch {
      onError?.("Network error removing goal");
    } finally {
      setDeletingId(null);
    }
  }

  const reachedCount = goals.filter((g) => g.is_completed).length;

  return (
    <>
      <section
        id="credit-goals-card"
        className="rounded-2xl border border-indigo-400/20 bg-slate-900/80 p-3.5 sm:p-4 shadow-lg"
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => {
              playSound("tap");
              setExpanded(!isExpanded);
            }}
            className="flex items-center gap-2 min-w-0 flex-1 text-left group py-0.5"
          >
            <Target className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="text-sm sm:text-base font-bold text-white truncate">
              My Credit Goals {goals.length > 0 ? `(${goals.length})` : ""}
            </span>
            {goals.length > 0 && (
              <span className="hidden sm:inline-flex text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-slate-300 tabular-nums shrink-0">
                {reachedCount}/{goals.length} reached
              </span>
            )}
            <ChevronDown
              className={`w-4 h-4 text-slate-400 group-hover:text-white transition-transform duration-200 shrink-0 ml-auto ${
                isExpanded ? "rotate-180" : ""
              }`}
            />
          </button>
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setLocalError(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/35 text-xs font-bold text-indigo-100 transition shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Set Goal
          </button>
        </div>

        {isExpanded && (
          <div className="mt-3 space-y-2.5">
            {goals.length === 0 ? (
              <p className="text-xs text-slate-400">
                No credit goals yet — track a daily, weekly, monthly, or custom target.
              </p>
            ) : (
              goals.map((g) => {
                const hasOverride = paceOverrides[g.id] !== undefined;
                const activePace = hasOverride ? paceOverrides[g.id] : g.avg_daily_credits;
                const isPaceOpen = Boolean(openPaceGoalIds[g.id]);
                const liveEta = hasOverride
                  ? estimateGoalEtaAtPace({
                      remainingCredits: g.remaining_credits,
                      paceCreditsPerDay: activePace,
                      baselineEtaDays: g.eta_days,
                      periodType: g.period_type,
                      windowEndDay: g.window_end_day,
                      daysRemaining: g.days_remaining,
                    })
                  : null;
                const shownStatus = liveEta ? liveEta.etaStatus : g.eta_status;
                const shownLabel = liveEta ? liveEta.etaLabel : g.eta_label;
                const sliderMax = Math.max(
                  50,
                  Math.ceil(
                    Math.max(g.avg_daily_credits * 3, g.remaining_credits, activePace + 10) / 10
                  ) * 10
                );

                return (
                <div
                  key={g.id}
                  className={`rounded-2xl border p-3.5 space-y-2 transition ${
                    g.is_completed
                      ? "bg-emerald-500/10 border-emerald-400/35"
                      : "bg-slate-950/65 border-white/10"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-white truncate">
                          {g.title}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-slate-200 inline-flex items-center gap-1">
                          <CalendarRange className="w-2.5 h-2.5 text-indigo-300" />
                          {formatPeriodBadge(g)}
                        </span>
                        {g.is_completed ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-200 border border-emerald-400/35 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            Goal Reached!
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-slate-400">
                            {g.days_remaining > 0
                              ? `${g.days_remaining}d left`
                              : "Period ended"}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(g.id)}
                      disabled={deletingId === g.id}
                      aria-label={`Remove credit goal ${g.title}`}
                      title="Remove goal"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 transition shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs tabular-nums flex-wrap">
                    <span className="text-slate-300">
                      Earned{" "}
                      <strong className="text-amber-300">
                        {g.earned_credits}
                      </strong>{" "}
                      / {g.target_credits} credits{" "}
                      <span className="text-slate-400">({formatGoalBasis(g)})</span>
                      {!g.is_completed && (
                        <span className="text-slate-400">
                          {" "}
                          · <strong className="text-white">{g.remaining_credits}</strong> to go
                        </span>
                      )}
                    </span>
                    <span
                      className={`font-bold ${
                        g.is_completed ? "text-emerald-300" : "text-indigo-200"
                      }`}
                    >
                      {g.progress_pct}%
                    </span>
                  </div>

                  <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden border border-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        g.is_completed
                          ? "bg-gradient-to-r from-emerald-400 to-teal-300"
                          : "bg-gradient-to-r from-indigo-400 via-amber-300 to-yellow-300"
                      }`}
                      style={{ width: `${g.progress_pct}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 text-[11px]">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold border ${
                        shownStatus === "COMPLETED"
                          ? "bg-emerald-500/15 border-emerald-400/30 text-emerald-200"
                          : shownStatus === "ON_TRACK"
                            ? "bg-sky-500/15 border-sky-400/30 text-sky-200"
                            : shownStatus === "BEHIND"
                              ? "bg-amber-500/15 border-amber-400/30 text-amber-200"
                              : "bg-white/5 border-white/10 text-slate-400"
                      }`}
                    >
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>
                        {shownStatus === "COMPLETED"
                          ? "Expected: Reached!"
                          : shownStatus === "NO_DATA"
                            ? shownLabel
                            : `Est. completion: ${shownLabel}`}
                      </span>
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {liveEta?.daysSaved !== null &&
                        liveEta?.daysSaved !== undefined &&
                        liveEta.daysSaved >= 0.5 && (
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[10px] font-bold text-emerald-200 tabular-nums">
                            <Zap className="w-2.5 h-2.5" />
                            {liveEta.daysSaved.toFixed(1).replace(/\.0$/, "")}d faster!
                          </span>
                        )}
                      {activePace > 0 && !g.is_completed && (
                        <span className="text-[10px] text-slate-400 tabular-nums">
                          {hasOverride ? "try" : "at"} ~{activePace} cr/day
                        </span>
                      )}
                    </div>
                  </div>

                  {!g.is_completed && (
                    <div className="pt-0.5">
                      <button
                        type="button"
                        aria-expanded={isPaceOpen}
                        onClick={() => {
                          playSound("tap");
                          setOpenPaceGoalIds((prev) => ({
                            ...prev,
                            [g.id]: !prev[g.id],
                          }));
                        }}
                        className="w-full flex items-center justify-between gap-2 rounded-xl bg-slate-900/70 hover:bg-slate-900 border border-white/10 px-2.5 py-1.5 text-[10.5px] font-semibold text-slate-300 transition"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <SlidersHorizontal className="w-3 h-3 text-amber-300 shrink-0" />
                          <span>
                            Try pace{hasOverride ? ": " : ""}
                            {hasOverride && (
                              <strong className="text-amber-300 tabular-nums">
                                {activePace} cr/day
                              </strong>
                            )}
                          </span>
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 shrink-0 ${
                            isPaceOpen ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {isPaceOpen && (
                        <div className="mt-1.5 rounded-xl bg-slate-900/65 border border-white/5 px-2.5 py-2 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="font-semibold text-slate-300 tabular-nums">
                              Pace: <strong className="text-amber-300">{activePace} cr/day</strong>
                            </span>
                            <div className="flex items-center gap-1">
                              {[10, 25].map((bump) => (
                                <button
                                  key={bump}
                                  type="button"
                                  onClick={() => {
                                    playSound("tap");
                                    setPaceOverrides((prev) => ({
                                      ...prev,
                                      [g.id]: Math.round((g.avg_daily_credits + bump) * 10) / 10,
                                    }));
                                  }}
                                  className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[9.5px] font-bold text-slate-200 border border-white/10 tabular-nums"
                                >
                                  +{bump}/d
                                </button>
                              ))}
                              {hasOverride && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    playSound("tap");
                                    setPaceOverrides((prev) => {
                                      const next = { ...prev };
                                      delete next[g.id];
                                      return next;
                                    });
                                  }}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[9.5px] font-semibold text-slate-300"
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  Reset
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={sliderMax}
                            step={1}
                            aria-label={`Try daily credit pace for ${g.title}`}
                            value={Math.min(sliderMax, activePace)}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setPaceOverrides((prev) => ({ ...prev, [g.id]: val }));
                            }}
                            className="w-full h-1.5 accent-amber-400 cursor-pointer"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
                );
              })
            )}
          </div>
        )}
      </section>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          <>
            <Target className="w-5 h-5 text-amber-400" />
            Set a Personal Credit Goal
          </>
        }
      >
        <p className="text-xs text-slate-400">
          Pick how many credits you want to earn for a day, week, month, or your own custom dates (tracking only — no bonus credits awarded).
        </p>

        <form onSubmit={handleCreate} className="space-y-3.5">
          <div>
            <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
              Time Period
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    setPeriodType(opt.value);
                  }}
                  className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition ${
                    periodType === opt.value
                      ? "bg-indigo-500 border-indigo-400 text-white"
                      : "bg-slate-950/80 border-white/10 text-slate-300 hover:bg-white/5"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {periodType === "CUSTOM" && (
            <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {[3, 7, 14, 30].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => applyCustomDays(d)}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/10 hover:bg-white/5 text-[11px] font-semibold text-slate-300"
                  >
                    Next {d} days
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    required
                    aria-label="Custom goal start date"
                    value={startDayKey}
                    onChange={(e) => setStartDayKey(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    End Date
                  </label>
                  <input
                    type="date"
                    required
                    aria-label="Custom goal end date"
                    value={endDayKey}
                    onChange={(e) => setEndDayKey(e.target.value)}
                    className={INPUT_CLS}
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
              Target Credits
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {TARGET_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    setTargetCredits(String(amt));
                  }}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition ${
                    Number(targetCredits) === amt
                      ? "bg-amber-400 border-amber-300 text-slate-950"
                      : "bg-slate-950/80 border-white/10 text-slate-300 hover:bg-white/5"
                  }`}
                >
                  {amt} cr
                </button>
              ))}
            </div>
            <input
              type="number"
              min={1}
              max={100000}
              required
              aria-label="Target credits"
              value={targetCredits}
              onChange={(e) => setTargetCredits(e.target.value)}
              className={INPUT_CLS}
            />
          </div>

          <div>
            <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
              Goal Name (Optional)
            </label>
            <input
              type="text"
              maxLength={60}
              placeholder="e.g., Daily Hustle, Weekend Target"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={INPUT_CLS}
            />
          </div>

          {localError && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-xs text-rose-200 font-medium">
              {localError}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-bold text-white"
            >
              {submitting ? "Saving..." : "Save Goal"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
