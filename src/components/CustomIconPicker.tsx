"use client";

import React from "react";
import { playSound } from "@/lib/sounds";

interface CustomIconPickerProps {
  value: string;
  onChange: (next: string) => void;
  presets: string[];
  label?: string;
}

export default function CustomIconPicker({
  value,
  onChange,
  presets,
  label,
}: CustomIconPickerProps) {
  return (
    <div className="space-y-2">
      {label && (
        <label className="block text-xs font-semibold text-slate-300">
          {label}
        </label>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {presets.map((ic) => (
          <button
            key={ic}
            type="button"
            onClick={() => {
              playSound("tap");
              onChange(ic);
            }}
            className={`ui-press w-9 h-9 rounded-xl text-lg flex items-center justify-center border ${
              value === ic
                ? "bg-amber-400/25 border-amber-400 scale-105 shadow-sm shadow-amber-500/20"
                : "bg-slate-950 border-white/10 hover:border-white/25 hover:bg-slate-800"
            }`}
          >
            {ic}
          </button>
        ))}
        <div className="flex items-center gap-1.5 ml-1">
          <span className="text-[11px] font-semibold text-slate-400">
            Custom:
          </span>
          <input
            type="text"
            maxLength={24}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="😀"
            aria-label={label ? `${label} custom icon` : "Custom icon"}
            className="w-12 h-9 text-center text-lg rounded-xl bg-slate-950 border border-white/15 text-white placeholder:text-slate-500 focus:border-amber-400 focus:ring-2 focus:ring-amber-400/60 focus:outline-none"
          />
        </div>
      </div>
      {value.trim() === "" && (
        <p className="text-[11px] text-amber-300">
          Pick an icon above or paste any custom emoji.
        </p>
      )}
    </div>
  );
}
