"use client";

import React from "react";
import { Lock, PinOff, ShoppingBag, Sparkles } from "lucide-react";
import type { Reward } from "@/db/types";
import { playSound } from "@/lib/sounds";

interface PinnedRewardCardProps {
  reward: Reward;
  savedCredits: number;
  availableCredits: number;
  avgDailyCredits?: number;
  buying?: boolean;
  unpinning?: boolean;
  onBuyNow: (reward: Reward) => void;
  onUnpin: () => void;
}

function formatEta(remaining: number, avgDaily: number): string | null {
  if (remaining <= 0) return null;
  if (!Number.isFinite(avgDaily) || avgDaily <= 0.1) return null;
  const days = Math.max(1, Math.ceil(remaining / avgDaily));
  if (days === 1) return "~1 day at your pace";
  if (days < 14) return `~${days} days at your pace`;
  const weeks = Math.round(days / 7);
  return `~${weeks} wk${weeks === 1 ? "" : "s"} at your pace`;
}

export default function PinnedRewardCard({
  reward,
  savedCredits,
  availableCredits,
  avgDailyCredits = 0,
  buying = false,
  unpinning = false,
  onBuyNow,
  onUnpin,
}: PinnedRewardCardProps) {
  const cost = Math.max(1, reward.credit_cost);
  const saved = Math.max(0, savedCredits);
  const remaining = Math.max(0, cost - saved);
  const pct = Math.min(100, Math.round((saved / cost) * 100));
  const canBuyNow = availableCredits >= cost && (reward.stock === null || reward.stock > 0);
  const lockedBlocking = saved >= cost && availableCredits < cost;
  const outOfStock = reward.stock !== null && reward.stock <= 0;
  const eta = formatEta(remaining, avgDailyCredits);

  return (
    <div
      className={`rounded-2xl border p-3 sm:p-3.5 transition ${
        canBuyNow
          ? "bg-gradient-to-r from-emerald-500/15 via-slate-950/75 to-amber-500/10 border-emerald-400/40 shadow-[0_0_24px_-8px_rgba(16,185,129,0.45)]"
          : "bg-slate-950/65 border-white/12"
      }`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-xl">
            {reward.icon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300/90">
              <Sparkles className="w-3 h-3" />
              <span>Saving For</span>
            </div>
            <div className="text-sm font-bold text-white truncate">
              {reward.title}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            playSound("tap");
            onUnpin();
          }}
          disabled={unpinning}
          title="Unpin target"
          aria-label={`Unpin ${reward.title}`}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition shrink-0 disabled:opacity-50"
        >
          <PinOff className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="mt-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
          <span className="text-slate-200 tabular-nums">
            {Math.min(saved, cost)} / {cost} cr ({pct}%)
          </span>
          <span className="text-slate-400 truncate">
            {outOfStock
              ? "Out of stock"
              : canBuyNow
                ? "Ready to claim!"
                : lockedBlocking
                  ? "Unlocked funds needed"
                  : `${remaining} cr left${eta ? ` · ${eta}` : ""}`}
          </span>
        </div>

        <div className="h-2 rounded-full bg-slate-900 overflow-hidden border border-white/5">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              canBuyNow
                ? "bg-gradient-to-r from-emerald-400 to-amber-300"
                : "bg-gradient-to-r from-indigo-400 via-violet-400 to-amber-300"
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {(canBuyNow || lockedBlocking) && !outOfStock && (
        <div className="mt-2.5 flex items-center justify-end">
          {canBuyNow ? (
            <button
              type="button"
              onClick={() => onBuyNow(reward)}
              disabled={buying}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-slate-950 text-xs font-extrabold transition shadow-sm"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              {buying ? "Buying..." : "Buy Now!"}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/30 text-amber-200 text-[11px] font-semibold">
              <Lock className="w-3 h-3" />
              Safe locked — tap lock 5× to buy
            </span>
          )}
        </div>
      )}
    </div>
  );
}
