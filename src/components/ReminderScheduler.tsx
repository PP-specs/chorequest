"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlarmClock, BellRing, Check, Clock, Repeat, SkipForward, Trash2 } from "lucide-react";
import type { KidReminder, PublicProfile, ReminderRepeatRule } from "@/db/types";
import { playSound } from "@/lib/sounds";

const REPEAT_OPTIONS: { value: ReminderRepeatRule; label: string }[] = [
  { value: "NONE", label: "One-time" },
  { value: "DAILY", label: "Daily" },
  { value: "WEEKDAYS", label: "Weekdays" },
  { value: "WEEKENDS", label: "Weekends" },
  { value: "CUSTOM", label: "Custom" },
];

const WEEKDAY_LABELS = [
  { idx: 0, short: "Su" },
  { idx: 1, short: "Mo" },
  { idx: 2, short: "Tu" },
  { idx: 3, short: "We" },
  { idx: 4, short: "Th" },
  { idx: 5, short: "Fr" },
  { idx: 6, short: "Sa" },
];

function formatRepeatLabel(rule: ReminderRepeatRule, daysStr: string): string | null {
  if (rule === "NONE") return null;
  if (rule === "DAILY") return "Daily";
  if (rule === "WEEKDAYS") return "Weekdays";
  if (rule === "WEEKENDS") return "Weekends";
  const names = daysStr
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
    .map((n) => WEEKDAY_LABELS[n]?.short)
    .filter(Boolean);
  return names.length > 0 ? names.join(", ") : "Custom";
}

const TITLE_PRESETS = [
  { label: "Class", icon: "📚" },
  { label: "Practice", icon: "⚽" },
  { label: "Music Lesson", icon: "🎹" },
  { label: "Leave Home", icon: "🎒" },
  { label: "Study Time", icon: "📝" },
];

const LEAD_PRESETS: { mins: number; label: string }[] = [
  { mins: 0, label: "At time" },
  { mins: 10, label: "10m before" },
  { mins: 15, label: "15m before" },
  { mins: 20, label: "20m before" },
  { mins: 30, label: "30m before" },
  { mins: 60, label: "1h before" },
];

export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function formatReminderDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();

  const timeStr = d.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  if (sameDay) return `Today ${timeStr}`;
  if (isTomorrow) return `Tomorrow ${timeStr}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${timeStr}`;
}

function formatCountdown(msRemaining: number): string {
  if (msRemaining <= 0) return "Due now";
  const totalMins = Math.ceil(msRemaining / 60_000);
  if (totalMins < 60) return `in ${totalMins}m`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins === 0 ? `in ${hrs}h` : `in ${hrs}h ${mins}m`;
}

interface ReminderComposerFormProps {
  kids?: PublicProfile[];
  defaultKidId?: number;
  fixedKidId?: number;
  onCreated: (reminder: KidReminder) => Promise<void> | void;
  onError?: (msg: string) => void;
  onCancel?: () => void;
  submitLabel?: string;
}

const INPUT_CLS =
  "w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none";

export function ReminderComposerForm({
  kids,
  defaultKidId,
  fixedKidId,
  onCreated,
  onError,
  onCancel,
  submitLabel = "Schedule Reminder",
}: ReminderComposerFormProps) {
  const [selectedKidId, setSelectedKidId] = useState<number>(
    fixedKidId ?? defaultKidId ?? kids?.[0]?.id ?? 0
  );
  const [title, setTitle] = useState("");
  const [eventLocal, setEventLocal] = useState(() =>
    toLocalDateTimeInputValue(new Date(Date.now() + 60 * 60_000))
  );
  const [leadMinutes, setLeadMinutes] = useState<number>(20);
  const [customLead, setCustomLead] = useState<string>("20");
  const [repeatRule, setRepeatRule] = useState<ReminderRepeatRule>("NONE");
  const [customDays, setCustomDays] = useState<number[]>([1, 3, 5]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const effectiveKidId =
    fixedKidId ??
    (kids && kids.some((k) => k.id === selectedKidId)
      ? selectedKidId
      : kids?.[0]?.id ?? 0);

  const preview = useMemo(() => {
    const eventMs = Date.parse(eventLocal);
    if (!Number.isFinite(eventMs)) {
      return { valid: false, past: false, text: "Choose an event date & time" };
    }
    const remindMs = eventMs - leadMinutes * 60_000;
    const isPast = remindMs < nowMs - 4 * 60_000;
    const alertLabel = formatReminderDateTime(new Date(remindMs).toISOString());
    const eventLabel = formatReminderDateTime(new Date(eventMs).toISOString());
    const noticeText =
      leadMinutes === 0
        ? "right when event starts"
        : `${leadMinutes} min${leadMinutes === 1 ? "" : "s"} before ${eventLabel}`;
    return {
      valid: true,
      past: isPast,
      text: isPast
        ? `Alert time (${alertLabel}) has already passed — choose a later time or shorter notice.`
        : `Alert fires ${alertLabel} (${noticeText})`,
    };
  }, [eventLocal, leadMinutes, nowMs]);

  function applyOffsetMinutes(minsFromNow: number) {
    playSound("tap");
    const now = Date.now();
    setNowMs(now);
    const target = new Date(now + minsFromNow * 60_000);
    setEventLocal(toLocalDateTimeInputValue(target));
  }

  function applyFixedClock(daysAhead: number, hour: number, minute: number) {
    playSound("tap");
    const now = Date.now();
    setNowMs(now);
    const target = new Date(now);
    target.setDate(target.getDate() + daysAhead);
    target.setHours(hour, minute, 0, 0);
    if (daysAhead === 0 && target.getTime() <= now) {
      target.setDate(target.getDate() + 1);
    }
    setEventLocal(toLocalDateTimeInputValue(target));
  }

  function chooseLead(mins: number) {
    playSound("tap");
    const safe = Math.max(0, Math.min(1440, Math.trunc(mins)));
    setLeadMinutes(safe);
    setCustomLead(String(safe));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveKidId) {
      setLocalError("Please choose a kid first");
      return;
    }
    const eventMs = Date.parse(eventLocal);
    if (!Number.isFinite(eventMs)) {
      setLocalError("Please pick a valid event date and time");
      return;
    }

    setSubmitting(true);
    setLocalError(null);
    try {
      const res = await fetch("/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kidId: effectiveKidId,
          title,
          eventAtIso: new Date(eventMs).toISOString(),
          leadMinutes,
          repeatRule,
          repeatDays: repeatRule === "CUSTOM" ? customDays : "",
          note: note.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        const msg = json.error || "Could not schedule reminder";
        setLocalError(msg);
        onError?.(msg);
        return;
      }
      playSound("questSubmit");
      setTitle("");
      setNote("");
      await onCreated(json.reminder as KidReminder);
    } catch {
      playSound("pinError");
      const msg = "Network error scheduling reminder";
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      {kids && kids.length > 0 && !fixedKidId && (
        <div>
          <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
            Remind Which Kid?
          </label>
          <select
            aria-label="Remind which kid"
            value={effectiveKidId}
            onChange={(e) => setSelectedKidId(Number(e.target.value))}
            className={INPUT_CLS}
          >
            {kids.map((k) => (
              <option key={k.id} value={k.id}>
                {k.avatar_emoji} {k.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div>
        <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
          Event or Activity
        </label>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {TITLE_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                playSound("tap");
                setTitle(p.label);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                title === p.label
                  ? "bg-indigo-500/25 border-indigo-400 text-indigo-100"
                  : "bg-slate-950/70 border-white/10 text-slate-300 hover:bg-white/5"
              }`}
            >
              {p.icon} {p.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          required
          minLength={2}
          maxLength={80}
          placeholder="e.g., Math Class, Swimming, Leave for Tuition"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={INPUT_CLS}
        />
      </div>

      <div>
        <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
          Event Time
        </label>
        <div className="flex flex-wrap gap-1.5 mb-2">
          <button
            type="button"
            onClick={() => applyOffsetMinutes(30)}
            className="px-2 py-1 rounded-lg bg-slate-950/80 border border-white/10 hover:bg-white/5 text-[11px] font-semibold text-slate-300"
          >
            +30m
          </button>
          <button
            type="button"
            onClick={() => applyOffsetMinutes(60)}
            className="px-2 py-1 rounded-lg bg-slate-950/80 border border-white/10 hover:bg-white/5 text-[11px] font-semibold text-slate-300"
          >
            +1h
          </button>
          <button
            type="button"
            onClick={() => applyOffsetMinutes(120)}
            className="px-2 py-1 rounded-lg bg-slate-950/80 border border-white/10 hover:bg-white/5 text-[11px] font-semibold text-slate-300"
          >
            +2h
          </button>
          <button
            type="button"
            onClick={() => applyFixedClock(0, 17, 0)}
            className="px-2 py-1 rounded-lg bg-slate-950/80 border border-white/10 hover:bg-white/5 text-[11px] font-semibold text-slate-300"
          >
            5:00 PM
          </button>
          <button
            type="button"
            onClick={() => applyFixedClock(1, 8, 0)}
            className="px-2 py-1 rounded-lg bg-slate-950/80 border border-white/10 hover:bg-white/5 text-[11px] font-semibold text-slate-300"
          >
            Tomorrow 8 AM
          </button>
        </div>
        <input
          type="datetime-local"
          required
          aria-label="Event date and time"
          value={eventLocal}
          onChange={(e) => setEventLocal(e.target.value)}
          className={INPUT_CLS}
        />
      </div>

      <div>
        <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
          Remind Before Event
        </label>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {LEAD_PRESETS.map((preset) => (
            <button
              key={preset.mins}
              type="button"
              onClick={() => chooseLead(preset.mins)}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition ${
                leadMinutes === preset.mins
                  ? "bg-amber-400 border-amber-300 text-slate-950"
                  : "bg-slate-950/80 border-white/10 text-slate-300 hover:bg-white/5"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400 shrink-0">Custom mins before:</span>
          <input
            type="number"
            min={0}
            max={1440}
            aria-label="Custom minutes before event"
            value={customLead}
            onChange={(e) => {
              setCustomLead(e.target.value);
              const parsed = Number(e.target.value);
              if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1440) {
                setLeadMinutes(Math.trunc(parsed));
              }
            }}
            className="w-24 rounded-xl bg-slate-950 border border-white/15 px-2.5 py-1.5 text-xs text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
          />
          <span className="text-xs text-slate-400">min</span>
        </div>
      </div>

      <div>
        <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
          Repeat Schedule
        </label>
        <div className="flex flex-wrap gap-1.5">
          {REPEAT_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                playSound("tap");
                setRepeatRule(opt.value);
              }}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition ${
                repeatRule === opt.value
                  ? "bg-indigo-500 border-indigo-400 text-white"
                  : "bg-slate-950/80 border-white/10 text-slate-300 hover:bg-white/5"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {repeatRule === "CUSTOM" && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {WEEKDAY_LABELS.map((wd) => {
              const selected = customDays.includes(wd.idx);
              return (
                <button
                  key={wd.idx}
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    setCustomDays((prev) =>
                      prev.includes(wd.idx)
                        ? prev.length > 1
                          ? prev.filter((d) => d !== wd.idx)
                          : prev
                        : [...prev, wd.idx].sort((a, b) => a - b)
                    );
                  }}
                  className={`w-8 h-8 rounded-xl text-[11px] font-bold border transition ${
                    selected
                      ? "bg-amber-400 border-amber-300 text-slate-950"
                      : "bg-slate-950 border-white/10 text-slate-300"
                  }`}
                >
                  {wd.short}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div>
        <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
          Note (Optional)
        </label>
        <input
          type="text"
          maxLength={140}
          placeholder="e.g., Leave 20 mins early and take water bottle"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className={INPUT_CLS}
        />
      </div>

      <div
        className={`rounded-xl px-3 py-2 text-xs font-medium border flex items-center gap-2 ${
          preview.past
            ? "bg-rose-500/10 border-rose-400/30 text-rose-200"
            : "bg-indigo-500/10 border-indigo-400/25 text-indigo-100"
        }`}
      >
        <BellRing className="w-4 h-4 shrink-0 text-amber-300" />
        <span>{preview.text}</span>
      </div>

      {localError && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 px-3 py-2 text-xs text-rose-200 font-medium">
          {localError}
        </div>
      )}

      <div className="flex gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl border border-white/15 text-sm font-semibold text-slate-300"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting || preview.past}
          className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 text-sm font-bold text-white inline-flex items-center justify-center gap-1.5"
        >
          <AlarmClock className="w-4 h-4" />
          {submitting ? "Saving..." : submitLabel}
        </button>
      </div>
    </form>
  );
}

interface ActiveRemindersListProps {
  reminders: KidReminder[];
  showKidBadge?: boolean;
  onDismiss: (id: number, mode?: "dismiss" | "next") => Promise<void> | void;
  busyId?: string | number | null;
  emptyText?: string;
}

export function ActiveRemindersList({
  reminders,
  showKidBadge = false,
  onDismiss,
  busyId,
  emptyText = "No active reminders scheduled.",
}: ActiveRemindersListProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  if (reminders.length === 0) {
    return <p className="text-xs text-slate-400 py-2">{emptyText}</p>;
  }

  return (
    <div className="space-y-2.5">
      {reminders.map((rem) => {
        const isScheduled = Boolean(rem.event_at);
        const remindMs = Date.parse(rem.remind_at || rem.created_at);
        const isDue = isScheduled && Number.isFinite(remindMs) && remindMs <= nowMs;
        const isSelf = rem.parent_id === rem.kid_id;
        const repeatLabel = formatRepeatLabel(
          rem.repeat_rule || "NONE",
          rem.repeat_days || ""
        );

        return (
          <div
            key={rem.id}
            className={`rounded-2xl border p-3.5 flex items-start justify-between gap-3 transition ${
              isDue
                ? "bg-amber-500/12 border-amber-400/35"
                : "bg-slate-950/65 border-white/10"
            }`}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold text-white">
                  {isScheduled ? `⏰ ${rem.title || "Reminder"}` : "🔔 Quest Nudge"}
                </span>
                {repeatLabel && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 inline-flex items-center gap-1">
                    <Repeat className="w-2.5 h-2.5" />
                    {repeatLabel}
                  </span>
                )}
                {showKidBadge && rem.kid_name && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/10 text-slate-200">
                    For {rem.kid_avatar} {rem.kid_name}
                  </span>
                )}
                {isScheduled && Number.isFinite(remindMs) && (
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      isDue
                        ? "bg-amber-400/20 text-amber-200 border-amber-400/35"
                        : "bg-indigo-500/20 text-indigo-200 border-indigo-400/30"
                    }`}
                  >
                    {isDue ? "Due now" : formatCountdown(remindMs - nowMs)}
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-200 leading-relaxed">{rem.message}</p>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                {rem.event_at && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-indigo-300" />
                    Alert: {formatReminderDateTime(rem.remind_at)} · Event:{" "}
                    {formatReminderDateTime(rem.event_at)}
                    {rem.lead_minutes > 0 ? ` (${rem.lead_minutes}m before)` : ""}
                  </span>
                )}
                <span>
                  Set by {isSelf ? "Self" : `${rem.parent_avatar} ${rem.parent_name}`}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {repeatLabel && (
                <button
                  type="button"
                  onClick={() => onDismiss(rem.id, "next")}
                  disabled={busyId === rem.id}
                  aria-label={`Advance recurring reminder ${rem.title || rem.id} to next occurrence`}
                  title="Skip / advance to next repeat"
                  className="p-2 rounded-xl border border-indigo-400/25 text-indigo-300 hover:bg-indigo-500/20 transition"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onDismiss(rem.id, "dismiss")}
                disabled={busyId === rem.id}
                aria-label={`Dismiss reminder ${rem.title || rem.id}`}
                title={repeatLabel ? "Stop repeating reminder" : "Dismiss reminder"}
                className="p-2 rounded-xl border border-white/10 text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/15 hover:border-emerald-400/30 transition"
              >
                {isDue && !repeatLabel ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
