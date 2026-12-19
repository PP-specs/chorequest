"use client";

import React, { useState } from "react";
import { CalendarDays, Snowflake } from "lucide-react";
import Modal from "@/components/Modal";
import type { PublicProfile, StreakPauseReason } from "@/db/types";
import { playSound } from "@/lib/sounds";

const PAUSE_REASONS: { value: StreakPauseReason; label: string; emoji: string }[] = [
  { value: "SICK", label: "Sick Day", emoji: "🤒" },
  { value: "VACATION", label: "Vacation", emoji: "✈️" },
  { value: "EXAM", label: "Exams / Study", emoji: "📚" },
  { value: "OTHER", label: "Family Break", emoji: "🌿" },
];

const INPUT_CLS =
  "w-full rounded-xl bg-slate-950 border border-white/15 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:ring-2 focus:ring-sky-400 focus:outline-none";

function localDateKey(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function formatPauseReason(reason: string): string {
  const hit = PAUSE_REASONS.find((r) => r.value === reason);
  return hit ? `${hit.emoji} ${hit.label}` : "❄️ Paused";
}

interface StreakPauseModalProps {
  open: boolean;
  onClose: () => void;
  kids: PublicProfile[];
  initialTarget: number | "ALL";
  onCreated: () => Promise<void> | void;
  onSuccess: (msg: string) => void;
}

export default function StreakPauseModal({
  open,
  onClose,
  kids,
  initialTarget,
  onCreated,
  onSuccess,
}: StreakPauseModalProps) {
  const [target, setTarget] = useState<number | "ALL">(initialTarget);
  const [reason, setReason] = useState<StreakPauseReason>(
    initialTarget === "ALL" ? "VACATION" : "SICK"
  );
  const [startDayKey, setStartDayKey] = useState(() => localDateKey(0));
  const [endDayKey, setEndDayKey] = useState(() =>
    initialTarget === "ALL" ? localDateKey(6) : localDateKey(0)
  );
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function applyPreset(days: number) {
    playSound("tap");
    const today = localDateKey(0);
    setStartDayKey(today);
    setEndDayKey(localDateKey(Math.max(0, days - 1)));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/pauses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kidId: target,
          startDayKey,
          endDayKey,
          reason,
          note: note.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setError(json.error || "Could not create pause");
        return;
      }
      playSound("questSubmit");
      const label =
        target === "ALL"
          ? "all kids"
          : kids.find((k) => k.id === target)?.name ?? "kid";
      onSuccess(
        `❄️ Paused ${label} (${formatPauseReason(reason)}) from ${startDayKey} to ${endDayKey}. Streaks are frozen & protected!`
      );
      onClose();
      await onCreated();
    } catch {
      playSound("pinError");
      setError("Network error saving pause");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <>
          <Snowflake className="w-5 h-5 text-sky-300" />
          Pause &amp; Freeze Streak
        </>
      }
    >
      <p className="text-xs text-slate-400">
        Protect daily streaks during sick days, exams, or vacations. While paused,
        streaks stay frozen and won&rsquo;t reset — free daily streak credits pause
        until the break ends, and quests remain optional.
      </p>

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
            Who to Pause
          </label>
          <select
            aria-label="Who to pause"
            value={target === "ALL" ? "ALL" : String(target)}
            onChange={(e) =>
              setTarget(e.target.value === "ALL" ? "ALL" : Number(e.target.value))
            }
            className={INPUT_CLS}
          >
            <option value="ALL">All Kids (Family Vacation / Break)</option>
            {kids.map((k) => (
              <option key={k.id} value={String(k.id)}>
                {k.avatar_emoji} {k.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
            Reason
          </label>
          <div className="grid grid-cols-2 gap-2">
            {PAUSE_REASONS.map((r) => {
              const active = reason === r.value;
              return (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    setReason(r.value);
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
                    active
                      ? "bg-sky-500/25 border-sky-300/60 text-sky-100"
                      : "bg-slate-950 border-white/15 text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <span>{r.emoji}</span>
                  <span>{r.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider inline-flex items-center gap-1">
              <CalendarDays className="w-3.5 h-3.5 text-sky-300" />
              Dates
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Today (1d)", days: 1 },
                { label: "3 Days", days: 3 },
                { label: "1 Week", days: 7 },
              ].map((p) => (
                <button
                  key={p.days}
                  type="button"
                  onClick={() => applyPreset(p.days)}
                  className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-bold text-slate-200 transition"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">
                Start Date
              </label>
              <input
                type="date"
                required
                aria-label="Pause start date"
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
                aria-label="Pause end date"
                value={endDayKey}
                min={startDayKey}
                onChange={(e) => setEndDayKey(e.target.value)}
                className={INPUT_CLS}
              />
            </div>
          </div>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider block mb-1">
            Optional Note
          </label>
          <input
            type="text"
            maxLength={120}
            placeholder="e.g. Fever rest day or Goa trip"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={INPUT_CLS}
          />
        </div>

        {error && (
          <p className="text-xs font-semibold text-rose-300 bg-rose-500/15 border border-rose-400/30 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-slate-200 transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 py-2.5 rounded-xl bg-sky-400 hover:bg-sky-300 disabled:opacity-50 text-xs font-bold text-slate-950 transition"
          >
            {submitting ? "Saving..." : "Freeze Streak"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
