"use client";

import React from "react";
import { Award, BarChart3, Coins, Flame, Sunrise, TrendingUp } from "lucide-react";
import type { FamilyWeeklyDigest, KidWeeklyDigest } from "@/db/types";

interface KidWeeklyDigestCardProps {
  digest: KidWeeklyDigest;
}

export function KidWeeklyDigestCard({ digest }: KidWeeklyDigestCardProps) {
  const dailyFree = digest.streak_days > 0 ? Math.min(digest.streak_days, 30) : 0;

  return (
    <section className="rounded-3xl border border-indigo-400/20 bg-slate-900/80 p-4 sm:p-5 space-y-3 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-indigo-300" />
          My Week at a Glance
        </h2>
        <div className="flex items-center gap-1.5 text-[11px] font-bold">
          <span className="px-2.5 py-0.5 rounded-full bg-orange-500/15 text-orange-200 border border-orange-400/25 inline-flex items-center gap-1">
            <Flame className="w-3 h-3 text-orange-400" />
            {digest.streak_days}d streak
          </span>
          {dailyFree > 0 && (
            <span className="px-2.5 py-0.5 rounded-full bg-amber-400/15 text-amber-200 border border-amber-400/25">
              +{dailyFree}/day free
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <StatChip
          icon={<Coins className="w-3.5 h-3.5 text-amber-300" />}
          label="Earned (7d)"
          value={`+${digest.earned_7d}`}
          sub={`Spent ${digest.spent_7d} cr`}
        />
        <StatChip
          icon={<Award className="w-3.5 h-3.5 text-emerald-300" />}
          label="Quests Done"
          value={String(digest.quests_7d)}
          sub="Last 7 days"
        />
        <StatChip
          icon={<Sunrise className="w-3.5 h-3.5 text-sky-300" />}
          label="Early Birds"
          value={String(digest.early_birds_7d)}
          sub="On-time bonuses"
        />
        <StatChip
          icon={<Flame className="w-3.5 h-3.5 text-orange-300" />}
          label="Free Streak"
          value={`+${digest.streak_bonus_7d}`}
          sub="Bonus credits"
        />
      </div>
    </section>
  );
}

interface ParentWeeklyDigestCardProps {
  digest: FamilyWeeklyDigest;
}

export function ParentWeeklyDigestCard({ digest }: ParentWeeklyDigestCardProps) {
  const maxEarned = Math.max(1, ...digest.kids.map((k) => k.earned_7d));

  return (
    <section className="rounded-3xl border border-indigo-400/20 bg-slate-900/80 p-5 space-y-4 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-indigo-300" />
            Weekly Family Digest
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {digest.start_day_key} to {digest.end_day_key} (Last 7 days)
          </p>
        </div>
        <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-400/15 text-amber-200 border border-amber-400/25">
          Free streak payout: +{digest.total_streak_bonus_7d} cr
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <StatChip
          icon={<Coins className="w-3.5 h-3.5 text-amber-300" />}
          label="Family Earned"
          value={`+${digest.total_earned_7d}`}
          sub="Total credits"
        />
        <StatChip
          icon={<BarChart3 className="w-3.5 h-3.5 text-indigo-300" />}
          label="Rewards Settled"
          value={String(digest.total_spent_7d)}
          sub="Credits spent"
        />
        <StatChip
          icon={<Award className="w-3.5 h-3.5 text-emerald-300" />}
          label="Quests Completed"
          value={String(digest.total_quests_7d)}
          sub="Last 7 days"
        />
        <StatChip
          icon={<Sunrise className="w-3.5 h-3.5 text-sky-300" />}
          label="Early Bird Hits"
          value={String(digest.total_early_birds_7d)}
          sub="Completed early"
        />
      </div>

      {digest.kids.length > 0 && (
        <div className="space-y-2 pt-1">
          {digest.kids.map((k) => {
            const pct = Math.max(4, Math.round((k.earned_7d / maxEarned) * 100));
            return (
              <div
                key={k.kid_id}
                className="rounded-2xl bg-slate-950/60 border border-white/10 p-3 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-bold text-white">
                    <span className="text-lg">{k.kid_avatar}</span>
                    <span>{k.kid_name}</span>
                    <span className="text-[11px] font-semibold text-orange-300">
                      🔥 {k.streak_days}d
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-300 tabular-nums">
                    <span className="text-amber-300 font-bold">+{k.earned_7d} cr</span>
                    <span>{k.quests_7d} quests</span>
                    {k.early_birds_7d > 0 && (
                      <span className="text-sky-300">🌅 {k.early_birds_7d}</span>
                    )}
                    {k.spent_7d > 0 && (
                      <span className="text-slate-400">Spent {k.spent_7d}</span>
                    )}
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-400 via-amber-300 to-yellow-300 transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function StatChip({
  icon,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-2xl bg-slate-950/60 border border-white/10 p-3">
      <div className="text-[11px] text-slate-300 flex items-center gap-1.5 truncate">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className="text-lg sm:text-xl font-extrabold text-white mt-0.5 tabular-nums">
        {value}
      </div>
      <div className="text-[10px] text-slate-400 truncate">{sub}</div>
    </div>
  );
}
