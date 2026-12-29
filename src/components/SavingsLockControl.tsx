"use client";

import React, { useEffect, useRef, useState } from "react";
import { Lock, ShieldCheck, Unlock } from "lucide-react";
import { playSound } from "@/lib/sounds";

interface SavingsLockControlProps {
  spendableCredits: number;
  lockedCredits: number;
  fullSafeLocked?: boolean;
  onUpdated: () => Promise<void> | void;
  onSuccess?: (text: string) => void;
  onError?: (text: string) => void;
}

const REQUIRED_UNLOCK_TAPS = 5;

export default function SavingsLockControl({
  spendableCredits,
  lockedCredits,
  fullSafeLocked = false,
  onUpdated,
  onSuccess,
  onError,
}: SavingsLockControlProps) {
  const [openLockInput, setOpenLockInput] = useState(false);
  const [amountInput, setAmountInput] = useState("50");
  const [busy, setBusy] = useState(false);
  const [unlockTaps, setUnlockTaps] = useState(0);
  const [shakeTick, setShakeTick] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  async function handleLockSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amt = Math.trunc(Number(amountInput));
    if (!Number.isFinite(amt) || amt <= 0) {
      onError?.("Enter a positive credit amount to lock");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/savings/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "LOCK", amount: amt }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        onError?.(json.error || "Could not lock credits");
        return;
      }
      playSound("vaultToggle");
      setOpenLockInput(false);
      setUnlockTaps(0);
      onSuccess?.(`🔒 Locked ${amt} credits safely in your vault!`);
      await onUpdated();
    } catch {
      onError?.("Network error locking credits");
    } finally {
      setBusy(false);
    }
  }

  async function handleLockFullSafe() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/savings/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "LOCK_FULL" }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        onError?.(json.error || "Could not enable Full Safe Lock");
        return;
      }
      playSound("vaultToggle");
      setOpenLockInput(false);
      setUnlockTaps(0);
      onSuccess?.(
        "🛡️ Full Safe Locked! All current & future credits will auto-lock until unlocked."
      );
      await onUpdated();
    } catch {
      onError?.("Network error locking full safe");
    } finally {
      setBusy(false);
    }
  }

  async function handleLockTap() {
    if (busy || (lockedCredits <= 0 && !fullSafeLocked)) return;

    if (resetTimerRef.current) window.clearTimeout(resetTimerRef.current);
    const nextTaps = unlockTaps + 1;
    setShakeTick(true);
    window.setTimeout(() => setShakeTick(false), 220);

    if (nextTaps < REQUIRED_UNLOCK_TAPS) {
      playSound("pinKey");
      setUnlockTaps(nextTaps);
      resetTimerRef.current = window.setTimeout(() => setUnlockTaps(0), 3500);
      return;
    }

    // 5th tap -> unlock!
    setUnlockTaps(0);
    setBusy(true);
    try {
      const res = await fetch("/api/savings/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "UNLOCK" }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        onError?.(json.error || "Could not unlock credits");
        return;
      }
      playSound("pinSuccess");
      onSuccess?.(
        fullSafeLocked
          ? `🔓 Full Safe unlocked! ${lockedCredits} credits are ready to spend.`
          : `🔓 Unlocked ${lockedCredits} credits — ready to spend!`
      );
      await onUpdated();
    } catch {
      onError?.("Network error unlocking credits");
    } finally {
      setBusy(false);
    }
  }

  if (spendableCredits <= 0 && lockedCredits <= 0 && !fullSafeLocked) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleLockFullSafe}
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-950/70 hover:bg-amber-500/20 border border-white/15 hover:border-amber-400/35 text-xs font-semibold text-slate-200 transition disabled:opacity-50"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
          Lock Full Safe
        </button>
      </div>
    );
  }

  if (lockedCredits === 0 && !fullSafeLocked && !openLockInput) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            playSound("tap");
            setAmountInput(String(Math.min(50, spendableCredits)));
            setOpenLockInput(true);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-950/70 hover:bg-indigo-500/20 border border-white/15 hover:border-indigo-400/35 text-xs font-semibold text-slate-200 transition"
        >
          <Lock className="w-3.5 h-3.5 text-indigo-300" />
          Lock Credits
        </button>
        <button
          type="button"
          onClick={handleLockFullSafe}
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-950/70 hover:bg-amber-500/20 border border-white/15 hover:border-amber-400/35 text-xs font-semibold text-amber-200 transition disabled:opacity-50"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
          Lock Full Safe
        </button>
      </div>
    );
  }

  const isLockedState = lockedCredits > 0 || fullSafeLocked;

  return (
    <div
      className={`rounded-2xl p-3 space-y-2.5 border ${
        fullSafeLocked
          ? "bg-amber-500/10 border-amber-400/30"
          : "bg-slate-950/60 border-white/10"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isLockedState ? (
            <button
              type="button"
              onClick={handleLockTap}
              disabled={busy}
              aria-label={
                fullSafeLocked
                  ? `Full safe locked (${lockedCredits} credits). Tap ${REQUIRED_UNLOCK_TAPS - unlockTaps} more times to unlock`
                  : `Locked ${lockedCredits} credits. Tap lock icon ${REQUIRED_UNLOCK_TAPS - unlockTaps} more times to unlock`
              }
              title="Tap lock icon 5 times to unlock credits for spending"
              className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-amber-400/35 bg-amber-400/15 hover:bg-amber-400/25 text-amber-200 font-bold transition ${
                shakeTick ? "animate-shake" : ""
              }`}
            >
              {unlockTaps >= 4 ? (
                <Unlock className="w-3.5 h-3.5 text-emerald-300" />
              ) : fullSafeLocked ? (
                <ShieldCheck className="w-3.5 h-3.5 text-amber-300" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-amber-300" />
              )}
              <span className="tabular-nums">
                {fullSafeLocked
                  ? `Full Safe Locked · ${lockedCredits} cr`
                  : `Locked: ${lockedCredits} cr`}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-950/80 text-amber-300">
                {unlockTaps > 0
                  ? `${unlockTaps}/${REQUIRED_UNLOCK_TAPS}`
                  : "Tap 5× to unlock"}
              </span>
            </button>
          ) : (
            <span className="text-slate-300 inline-flex items-center gap-1.5 font-semibold">
              <Lock className="w-3.5 h-3.5 text-indigo-300" />
              <span>Lock credits from spending</span>
            </span>
          )}
          {fullSafeLocked && (
            <span className="text-[11px] font-medium text-amber-200/80">
              Auto-locks new credits
            </span>
          )}
        </div>

        {!fullSafeLocked && (
          <div className="flex flex-wrap items-center gap-1.5">
            {spendableCredits > 0 && (
              <button
                type="button"
                onClick={() => {
                  playSound("tap");
                  setAmountInput(String(Math.min(50, spendableCredits)));
                  setOpenLockInput((v) => !v);
                }}
                className="px-2.5 py-1.5 rounded-xl border border-indigo-400/35 bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-100 text-xs font-bold transition inline-flex items-center gap-1"
              >
                <Lock className="w-3 h-3" />
                {openLockInput ? "Close" : lockedCredits > 0 ? "Lock More" : "Lock Credits"}
              </button>
            )}
            <button
              type="button"
              onClick={handleLockFullSafe}
              disabled={busy}
              className="px-2.5 py-1.5 rounded-xl border border-amber-400/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-100 text-xs font-bold transition inline-flex items-center gap-1 disabled:opacity-50"
            >
              <ShieldCheck className="w-3 h-3" />
              Lock Full Safe
            </button>
          </div>
        )}
      </div>

      {isLockedState && unlockTaps > 0 && (
        <div className="flex items-center gap-1.5" aria-hidden="true">
          {Array.from({ length: REQUIRED_UNLOCK_TAPS }).map((_, i) => (
            <span
              key={i}
              className={`h-1.5 flex-1 rounded-full ${
                i < unlockTaps ? "bg-amber-400" : "bg-slate-800"
              }`}
            />
          ))}
        </div>
      )}

      {!fullSafeLocked && openLockInput && spendableCredits > 0 && (
        <form onSubmit={handleLockSubmit} className="space-y-2 pt-1 border-t border-white/10">
          <div className="flex flex-wrap gap-1.5">
            {[
              { label: "25%", val: Math.max(1, Math.floor(spendableCredits * 0.25)) },
              { label: "50%", val: Math.max(1, Math.floor(spendableCredits * 0.5)) },
              { label: `All (${spendableCredits})`, val: spendableCredits },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  playSound("tap");
                  setAmountInput(String(chip.val));
                }}
                className="px-2 py-1 rounded-lg bg-slate-900 border border-white/10 hover:bg-white/5 text-[11px] font-semibold text-slate-200"
              >
                {chip.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={spendableCredits}
              required
              aria-label="Credits to lock"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="flex-1 min-w-0 rounded-xl bg-slate-950 border border-white/15 px-3 py-1.5 text-sm text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-950 text-xs font-bold shrink-0"
            >
              {busy ? "Locking..." : "Lock"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
