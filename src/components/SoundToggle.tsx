"use client";

import React from "react";
import { Volume2, VolumeX } from "lucide-react";
import { toggleSoundEnabled, useSoundEnabled } from "@/lib/sounds";

export default function SoundToggle({
  compact = false,
}: {
  compact?: boolean;
}) {
  const enabled = useSoundEnabled();

  return (
    <button
      type="button"
      onClick={() => toggleSoundEnabled()}
      aria-label={enabled ? "Mute sound effects" : "Enable sound effects"}
      title={enabled ? "Sound effects ON (tap to mute)" : "Sound effects muted (tap to unmute)"}
      className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border transition shrink-0 ${
        compact ? "px-2.5 py-2" : "px-3 py-2"
      } ${
        enabled
          ? "bg-amber-400/15 hover:bg-amber-400/25 border-amber-400/30 text-amber-200"
          : "bg-slate-900/70 hover:bg-slate-800 border-white/15 text-slate-400"
      }`}
    >
      {enabled ? (
        <Volume2 className="w-4 h-4 text-amber-300" />
      ) : (
        <VolumeX className="w-4 h-4 text-slate-400" />
      )}
      {!compact && (
        <span className="hidden sm:inline text-xs font-semibold">
          {enabled ? "Sound On" : "Muted"}
        </span>
      )}
    </button>
  );
}
