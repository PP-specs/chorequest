"use client";

import { useSyncExternalStore } from "react";

export type SoundEffect =
  | "tap"
  | "pinKey"
  | "pinSuccess"
  | "pinError"
  | "coinDrop"
  | "piggyTap"
  | "vaultToggle"
  | "piggyBreak"
  | "questClaim"
  | "questSubmit"
  | "rewardBuy"
  | "messageSend"
  | "alert"
  | "celebrate";

export interface PlayedSoundEntry {
  sound: SoundEffect;
  at: number;
  contextState: string;
}

const STORAGE_KEY = "chorequest_sound_enabled";

let audioCtx: AudioContext | null = null;
let listenersBound = false;
let currentEnabled: boolean | null = null;
const prefListeners = new Set<() => void>();
const recentPlayed: PlayedSoundEntry[] = [];

function readStoredEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

export function isSoundEnabled(): boolean {
  if (currentEnabled === null) {
    currentEnabled = readStoredEnabled();
  }
  return currentEnabled;
}

export function setSoundEnabled(enabled: boolean): void {
  currentEnabled = enabled;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
    } catch {
      // ignore storage errors
    }
  }
  for (const cb of prefListeners) cb();
}

export function toggleSoundEnabled(): boolean {
  const next = !isSoundEnabled();
  setSoundEnabled(next);
  if (next) {
    playSound("tap");
  }
  return next;
}

function subscribeSoundPref(cb: () => void): () => void {
  prefListeners.add(cb);
  return () => prefListeners.delete(cb);
}

export function useSoundEnabled(): boolean {
  return useSyncExternalStore(
    subscribeSoundPref,
    () => isSoundEnabled(),
    () => true
  );
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;

  if (!audioCtx || audioCtx.state === "closed") {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }

  if (!listenersBound) {
    listenersBound = true;
    const unlock = () => {
      if (audioCtx && audioCtx.state === "suspended") {
        void audioCtx.resume().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    window.addEventListener("touchstart", unlock, { passive: true });
  }

  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  opts: {
    freq: number;
    endFreq?: number;
    delay?: number;
    duration?: number;
    gain?: number;
    type?: OscillatorType;
  }
) {
  const start = ctx.currentTime + (opts.delay ?? 0);
  const duration = opts.duration ?? 0.12;
  const peakGain = Math.max(0.001, opts.gain ?? 0.08);

  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(Math.max(40, opts.freq), start);
  if (opts.endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, opts.endFreq),
      start + duration
    );
  }

  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.015, duration * 0.25));
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function recordPlayed(sound: SoundEffect, contextState: string) {
  recentPlayed.push({ sound, at: Date.now(), contextState });
  if (recentPlayed.length > 30) recentPlayed.shift();
  if (typeof window !== "undefined") {
    (
      window as unknown as { __chorequestSoundLog?: PlayedSoundEntry[] }
    ).__chorequestSoundLog = [...recentPlayed];
  }
}

export function getRecentPlayedSounds(): PlayedSoundEntry[] {
  return [...recentPlayed];
}

export function playSound(sound: SoundEffect): void {
  if (typeof window === "undefined" || !isSoundEnabled()) return;

  const ctx = getAudioContext();
  if (!ctx) {
    recordPlayed(sound, "unavailable");
    return;
  }

  recordPlayed(sound, ctx.state);

  switch (sound) {
    case "tap":
      playTone(ctx, { freq: 560, endFreq: 680, duration: 0.045, gain: 0.045, type: "sine" });
      break;

    case "pinKey":
      playTone(ctx, { freq: 760, endFreq: 940, duration: 0.055, gain: 0.07, type: "triangle" });
      break;

    case "pinSuccess":
      playTone(ctx, { freq: 523.25, delay: 0, duration: 0.11, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.075, duration: 0.11, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.15, duration: 0.14, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 1046.5, delay: 0.23, duration: 0.24, gain: 0.09, type: "sine" });
      break;

    case "pinError":
      playTone(ctx, { freq: 210, endFreq: 165, delay: 0, duration: 0.13, gain: 0.09, type: "sawtooth" });
      playTone(ctx, { freq: 165, endFreq: 130, delay: 0.14, duration: 0.17, gain: 0.085, type: "sawtooth" });
      break;

    case "coinDrop":
      // Bright dual-harmonic metallic coin clink
      playTone(ctx, { freq: 1318.5, endFreq: 1480, delay: 0, duration: 0.11, gain: 0.075, type: "sine" });
      playTone(ctx, { freq: 1975.5, endFreq: 2217, delay: 0.035, duration: 0.14, gain: 0.06, type: "triangle" });
      break;

    case "piggyTap":
      playTone(ctx, { freq: 420, endFreq: 620, delay: 0, duration: 0.08, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 1420, endFreq: 1660, delay: 0.04, duration: 0.1, gain: 0.05, type: "sine" });
      break;

    case "vaultToggle":
      playTone(ctx, { freq: 180, endFreq: 110, delay: 0, duration: 0.09, gain: 0.1, type: "square" });
      playTone(ctx, { freq: 440, endFreq: 660, delay: 0.07, duration: 0.14, gain: 0.07, type: "triangle" });
      break;

    case "piggyBreak":
      // Crystal crackle + dramatic sweeping chime
      playTone(ctx, { freq: 160, endFreq: 75, delay: 0, duration: 0.28, gain: 0.11, type: "sawtooth" });
      playTone(ctx, { freq: 987.7, endFreq: 587.3, delay: 0.05, duration: 0.18, gain: 0.07, type: "triangle" });
      playTone(ctx, { freq: 523.25, delay: 0.35, duration: 0.18, gain: 0.07, type: "sine" });
      playTone(ctx, { freq: 783.99, delay: 0.48, duration: 0.22, gain: 0.08, type: "sine" });
      playTone(ctx, { freq: 1046.5, delay: 0.62, duration: 0.36, gain: 0.09, type: "triangle" });
      break;

    case "questClaim":
      playTone(ctx, { freq: 587.33, delay: 0, duration: 0.1, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 739.99, delay: 0.07, duration: 0.1, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 880, delay: 0.14, duration: 0.12, gain: 0.085, type: "triangle" });
      playTone(ctx, { freq: 1174.66, delay: 0.22, duration: 0.24, gain: 0.09, type: "sine" });
      break;

    case "questSubmit":
      playTone(ctx, { freq: 659.25, delay: 0, duration: 0.09, gain: 0.07, type: "sine" });
      playTone(ctx, { freq: 987.77, delay: 0.08, duration: 0.16, gain: 0.075, type: "triangle" });
      break;

    case "rewardBuy":
      // Cash register ka-ching!
      playTone(ctx, { freq: 987.77, delay: 0, duration: 0.09, gain: 0.085, type: "triangle" });
      playTone(ctx, { freq: 1318.51, delay: 0.075, duration: 0.28, gain: 0.095, type: "sine" });
      playTone(ctx, { freq: 2637.02, delay: 0.08, duration: 0.22, gain: 0.04, type: "sine" });
      break;

    case "messageSend":
      playTone(ctx, { freq: 440, endFreq: 780, delay: 0, duration: 0.1, gain: 0.065, type: "sine" });
      break;

    case "alert":
      playTone(ctx, { freq: 880, delay: 0, duration: 0.12, gain: 0.075, type: "sine" });
      playTone(ctx, { freq: 1174.66, delay: 0.11, duration: 0.2, gain: 0.08, type: "sine" });
      break;

    case "celebrate":
      playTone(ctx, { freq: 523.25, delay: 0, duration: 0.35, gain: 0.065, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.05, duration: 0.35, gain: 0.065, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.1, duration: 0.35, gain: 0.07, type: "triangle" });
      playTone(ctx, { freq: 1046.5, delay: 0.15, duration: 0.42, gain: 0.085, type: "sine" });
      break;
  }
}

/**
 * Plays a staggered cascade of coin clinks synchronized with credits falling
 * into the Piggy Bank or Vault. Returns a cleanup timer canceller.
 */
export function playCoinCascade(
  count: number,
  options?: { initialDelayMs?: number; intervalMs?: number }
): () => void {
  if (typeof window === "undefined" || !isSoundEnabled()) return () => {};
  const clampedCount = Math.min(10, Math.max(2, count));
  const initialDelayMs = options?.initialDelayMs ?? 120;
  const intervalMs = options?.intervalMs ?? 175;
  const timers: number[] = [];

  for (let i = 0; i < clampedCount; i++) {
    const id = window.setTimeout(() => {
      playSound("coinDrop");
    }, initialDelayMs + i * intervalMs);
    timers.push(id);
  }

  return () => {
    for (const id of timers) window.clearTimeout(id);
  };
}
