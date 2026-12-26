"use client";

import React from "react";
import { Ban, Check, Palette, Sparkles } from "lucide-react";
import { playSound } from "@/lib/sounds";
import {
  THEMES,
  getThemeDefinition,
  type ParticleChoice,
  type ThemeId,
} from "@/lib/themes";

interface ThemePickerProps {
  themeId: ThemeId;
  onThemeChange: (next: ThemeId) => void;
  particleChoice?: ParticleChoice;
  onParticleChange?: (next: ParticleChoice) => void;
  compact?: boolean;
}

export default function ThemePicker({
  themeId,
  onThemeChange,
  particleChoice = "sync",
  onParticleChange,
  compact = false,
}: ThemePickerProps) {
  const activeDef = getThemeDefinition(themeId);

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-indigo-300" />
            UI Theme
          </label>
          <span className="text-[11px] font-semibold text-indigo-200 truncate">
            {activeDef.name}
          </span>
        </div>

        <div
          role="radiogroup"
          aria-label="UI Theme"
          className={`grid gap-2 ${
            compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"
          }`}
        >
          {THEMES.map((t) => {
            const selected = t.id === themeId;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  playSound("tap");
                  onThemeChange(t.id);
                }}
                style={{
                  background: t.swatchGradient,
                  borderColor: selected
                    ? t.accentSoftHex
                    : "rgba(255,255,255,0.14)",
                }}
                className={`group relative rounded-2xl border p-2.5 text-left transition ui-press overflow-hidden ${
                  selected
                    ? "ring-2 ring-white/40 shadow-lg"
                    : "hover:brightness-110"
                }`}
              >
                {/* Mini preview bar */}
                <div className="flex items-center justify-between gap-1.5 mb-2">
                  <div className="flex items-center gap-1">
                    <span
                      style={{ backgroundColor: t.accentHex }}
                      className="w-4 h-1.5 rounded-full"
                    />
                    <span
                      style={{ backgroundColor: t.cardHex }}
                      className="w-3 h-1.5 rounded-full border border-white/20"
                    />
                  </div>
                  <span
                    style={{
                      backgroundColor: t.particleDotHex,
                      boxShadow: `0 0 8px ${t.particleDotHex}`,
                    }}
                    className="w-2 h-2 rounded-full shrink-0"
                  />
                </div>

                <div className="flex items-end justify-between gap-1">
                  <div className="min-w-0">
                    <div className="text-[11px] sm:text-xs font-extrabold text-white truncate leading-tight">
                      {t.name}
                    </div>
                    {!compact && (
                      <div className="text-[9.5px] text-white/70 truncate leading-tight mt-0.5">
                        {t.tagline}
                      </div>
                    )}
                  </div>
                  {selected && (
                    <span
                      style={{ backgroundColor: t.accentHex }}
                      className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 shadow-sm"
                    >
                      <Check
                        className={`w-2.5 h-2.5 stroke-[3] ${
                          t.id === "gold" ? "text-slate-950" : "text-white"
                        }`}
                      />
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
        {!compact && (
          <p className="text-[10.5px] text-slate-400">
            Applies across every profile you view on this device.
          </p>
        )}
      </div>

      {!compact && onParticleChange && (
        <div className="space-y-2 pt-1 border-t border-white/10">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              Background Particles
            </label>
            <span className="text-[11px] text-slate-400">
              {particleChoice === "sync"
                ? `Synced (${activeDef.name})`
                : particleChoice === "off"
                  ? "Off"
                  : getThemeDefinition(particleChoice).name}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                playSound("tap");
                onParticleChange("sync");
              }}
              aria-pressed={particleChoice === "sync"}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                particleChoice === "sync"
                  ? "bg-indigo-500 border-indigo-300 text-white shadow-sm"
                  : "bg-slate-950/70 border-white/10 text-slate-300 hover:bg-white/5"
              }`}
            >
              <span
                style={{
                  backgroundColor: activeDef.particleDotHex,
                  boxShadow: `0 0 6px ${activeDef.particleDotHex}`,
                }}
                className="w-2 h-2 rounded-full"
              />
              Sync with Theme
            </button>

            {THEMES.map((t) => {
              const active = particleChoice === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  title={`${t.name} particles`}
                  aria-label={`${t.name} particles`}
                  aria-pressed={active}
                  onClick={() => {
                    playSound("tap");
                    onParticleChange(t.id);
                  }}
                  style={{
                    borderColor: active
                      ? t.particleDotHex
                      : "rgba(255,255,255,0.12)",
                  }}
                  className={`w-7 h-7 rounded-xl border flex items-center justify-center transition ui-press ${
                    active ? "bg-white/15 ring-1 ring-white/40 scale-105" : "bg-slate-950/70 hover:bg-white/10"
                  }`}
                >
                  <span
                    style={{
                      backgroundColor: t.particleDotHex,
                      boxShadow: `0 0 8px ${t.particleDotHex}`,
                    }}
                    className="w-3 h-3 rounded-full"
                  />
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                playSound("tap");
                onParticleChange("off");
              }}
              aria-pressed={particleChoice === "off"}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition ${
                particleChoice === "off"
                  ? "bg-rose-500/25 border-rose-400/50 text-rose-200"
                  : "bg-slate-950/70 border-white/10 text-slate-400 hover:text-white hover:bg-white/5"
              }`}
            >
              <Ban className="w-3 h-3" />
              Off
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
