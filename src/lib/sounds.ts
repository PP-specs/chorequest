"use client";

import { useSyncExternalStore } from "react";

export type SoundEffect =
  | "tap"
  | "copy"
  | "modalOpen"
  | "modalClose"
  | "loginSwoosh"
  | "logoutSwoosh"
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
let noiseBuffer: AudioBuffer | null = null;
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
      noiseBuffer = null;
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

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.45);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Slightly smoothed pink-ish noise sounds warmer and less harsh than raw white noise
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    last = last * 0.45 + white * 0.55;
    data[i] = last;
  }
  noiseBuffer = buffer;
  return buffer;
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
  amp.gain.linearRampToValueAtTime(
    peakGain,
    start + Math.min(0.008, duration * 0.22)
  );
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/**
 * Fires a crisp filtered noise burst for mechanical clicks, coin shaker grains,
 * and shatter/latch transients.
 */
function playNoiseClick(
  ctx: AudioContext,
  opts?: {
    delay?: number;
    duration?: number;
    filterFreq?: number;
    endFilterFreq?: number;
    q?: number;
    gain?: number;
    filterType?: BiquadFilterType;
  }
) {
  const start = ctx.currentTime + (opts?.delay ?? 0);
  const duration = opts?.duration ?? 0.018;
  const peakGain = Math.max(0.001, opts?.gain ?? 0.06);

  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = opts?.filterType ?? "bandpass";
  filter.frequency.setValueAtTime(opts?.filterFreq ?? 2200, start);
  if (opts?.endFilterFreq !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(80, opts.endFilterFreq),
      start + duration
    );
  }
  filter.Q.setValueAtTime(opts?.q ?? 2.0, start);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.015, duration * 0.25));
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  src.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);
  src.start(start);
  src.stop(start + duration + 0.02);
}

/**
 * Silky airy whoosh sweep (used on login, logout/switch, and scroll-up).
 */
function playAirSwoosh(
  ctx: AudioContext,
  direction: "up" | "down",
  duration = 0.24,
  gain = 0.095
) {
  const startFreq = direction === "up" ? 260 : 1450;
  const endFreq = direction === "up" ? 1700 : 280;
  playNoiseClick(ctx, {
    delay: 0,
    duration,
    filterFreq: startFreq,
    endFilterFreq: endFreq,
    q: 1.35,
    gain,
    filterType: "bandpass",
  });
  playTone(ctx, {
    freq: direction === "up" ? 240 : 420,
    endFreq: direction === "up" ? 540 : 190,
    delay: 0.01,
    duration: duration * 0.85,
    gain: 0.045,
    type: "sine",
  });
}

/**
 * Tactile "bloop-pop" bubble tone + soft transient snap.
 */
function playPop(
  ctx: AudioContext,
  opts?: {
    startFreq?: number;
    endFreq?: number;
    delay?: number;
    duration?: number;
    gain?: number;
    clickGain?: number;
  }
) {
  const delay = opts?.delay ?? 0;
  playNoiseClick(ctx, {
    delay,
    duration: 0.012,
    filterFreq: 2600,
    q: 1.6,
    gain: opts?.clickGain ?? 0.035,
  });
  playTone(ctx, {
    freq: opts?.startFreq ?? 340,
    endFreq: opts?.endFreq ?? 760,
    delay,
    duration: opts?.duration ?? 0.055,
    gain: opts?.gain ?? 0.085,
    type: "sine",
  });
}

/**
 * Tactile mechanical keycap/latch click: bright switch snap + warm damped knock.
 */
function playMechanicalSwitch(
  ctx: AudioContext,
  opts?: { delay?: number; pitch?: number; gain?: number }
) {
  const delay = opts?.delay ?? 0;
  const scale = opts?.gain ?? 1;
  playNoiseClick(ctx, {
    delay,
    duration: 0.014,
    filterFreq: 3000,
    q: 1.4,
    gain: 0.058 * scale,
    filterType: "highpass",
  });
  playTone(ctx, {
    freq: opts?.pitch ?? 300,
    endFreq: 110,
    delay,
    duration: 0.032,
    gain: 0.075 * scale,
    type: "triangle",
  });
}

function recordPlayed(sound: SoundEffect, contextState: string) {
  recentPlayed.push({ sound, at: Date.now(), contextState });
  if (recentPlayed.length > 35) recentPlayed.shift();
  if (typeof window !== "undefined") {
    (
      window as unknown as { __chorequestSoundLog?: PlayedSoundEntry[] }
    ).__chorequestSoundLog = [...recentPlayed];
  }
}

export function getRecentPlayedSounds(): PlayedSoundEntry[] {
  return [...recentPlayed];
}

/**
 * Plays a pitch-climbing mechanical keypad click+pop for 4-digit PIN entry.
 */
export function playPinKey(digitCount = 1): void {
  if (typeof window === "undefined" || !isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) {
    recordPlayed("pinKey", "unavailable");
    return;
  }
  recordPlayed("pinKey", ctx.state);

  const stepFreqs = [523.25, 587.33, 659.25, 783.99];
  const idx = Math.max(0, Math.min(3, digitCount - 1));
  const note = stepFreqs[idx];

  playMechanicalSwitch(ctx, { pitch: 340 + idx * 40, gain: 0.95 });
  playPop(ctx, {
    startFreq: note * 0.72,
    endFreq: note,
    delay: 0.008,
    duration: 0.065,
    gain: 0.075,
    clickGain: 0.02,
  });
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
      playMechanicalSwitch(ctx, { pitch: 320, gain: 0.75 });
      playPop(ctx, {
        startFreq: 390,
        endFreq: 710,
        delay: 0.006,
        duration: 0.042,
        gain: 0.055,
        clickGain: 0.015,
      });
      break;

    case "copy":
      playPop(ctx, { startFreq: 520, endFreq: 860, delay: 0, duration: 0.04, gain: 0.065 });
      playPop(ctx, { startFreq: 700, endFreq: 1120, delay: 0.055, duration: 0.05, gain: 0.07 });
      break;

    case "modalOpen":
      playAirSwoosh(ctx, "up", 0.14, 0.045);
      playPop(ctx, {
        startFreq: 320,
        endFreq: 680,
        delay: 0.012,
        duration: 0.065,
        gain: 0.06,
        clickGain: 0.018,
      });
      break;

    case "modalClose":
      playAirSwoosh(ctx, "down", 0.13, 0.04);
      playPop(ctx, {
        startFreq: 540,
        endFreq: 260,
        delay: 0.008,
        duration: 0.055,
        gain: 0.05,
        clickGain: 0.012,
      });
      break;

    case "loginSwoosh":
      // Breezy upward swoosh + warm welcoming chime glow
      playAirSwoosh(ctx, "up", 0.28, 0.1);
      playPop(ctx, { startFreq: 420, endFreq: 880, delay: 0.06, duration: 0.075, gain: 0.07 });
      playTone(ctx, { freq: 523.25, delay: 0.09, duration: 0.18, gain: 0.065, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.15, duration: 0.25, gain: 0.075, type: "sine" });
      break;

    case "logoutSwoosh":
      // Soft descending whoosh when switching profiles
      playAirSwoosh(ctx, "down", 0.22, 0.085);
      playPop(ctx, { startFreq: 620, endFreq: 280, delay: 0.02, duration: 0.07, gain: 0.055 });
      break;

    case "pinKey":
      playMechanicalSwitch(ctx, { pitch: 370, gain: 0.95 });
      playPop(ctx, {
        startFreq: 500,
        endFreq: 760,
        delay: 0.006,
        duration: 0.06,
        gain: 0.07,
        clickGain: 0.02,
      });
      break;

    case "pinSuccess":
      // Crisp safe latch click-click + bright chord + subtle swoosh entry
      playMechanicalSwitch(ctx, { delay: 0, pitch: 440, gain: 0.95 });
      playMechanicalSwitch(ctx, { delay: 0.05, pitch: 540, gain: 0.85 });
      playAirSwoosh(ctx, "up", 0.22, 0.065);
      playTone(ctx, { freq: 523.25, delay: 0.07, duration: 0.12, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.13, duration: 0.13, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.19, duration: 0.15, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 1046.5, delay: 0.25, duration: 0.26, gain: 0.085, type: "sine" });
      break;

    case "pinError":
      playMechanicalSwitch(ctx, { delay: 0, pitch: 170, gain: 1.0 });
      playTone(ctx, { freq: 205, endFreq: 140, delay: 0.01, duration: 0.12, gain: 0.085, type: "sawtooth" });
      playTone(ctx, { freq: 160, endFreq: 108, delay: 0.13, duration: 0.17, gain: 0.08, type: "sawtooth" });
      break;

    case "coinDrop": {
      // Warm metallic coin chime without harsh shrill partials
      const jitter = 0.97 + Math.random() * 0.06;
      playNoiseClick(ctx, {
        delay: 0,
        duration: 0.012,
        filterFreq: 3100,
        q: 2.2,
        gain: 0.045,
        filterType: "bandpass",
      });
      playTone(ctx, {
        freq: 987.77 * jitter,
        endFreq: 1060 * jitter,
        delay: 0,
        duration: 0.12,
        gain: 0.075,
        type: "triangle",
      });
      playTone(ctx, {
        freq: 1479.98 * jitter,
        endFreq: 1580 * jitter,
        delay: 0.022,
        duration: 0.15,
        gain: 0.055,
        type: "sine",
      });
      break;
    }

    case "piggyTap":
      // Warm hollow ceramic knock + low-to-mid coin shake/rattle (zero shrill high pitch)
      playTone(ctx, { freq: 195, endFreq: 120, delay: 0, duration: 0.085, gain: 0.1, type: "triangle" });
      playNoiseClick(ctx, { delay: 0.01, duration: 0.045, filterFreq: 850, q: 1.8, gain: 0.07 });
      // Staggered muffled coin rattle bursts tumbling inside the bank
      playNoiseClick(ctx, { delay: 0.055, duration: 0.035, filterFreq: 1120, q: 2.4, gain: 0.055 });
      playTone(ctx, { freq: 620, endFreq: 540, delay: 0.058, duration: 0.05, gain: 0.045, type: "triangle" });
      playNoiseClick(ctx, { delay: 0.115, duration: 0.035, filterFreq: 960, q: 2.3, gain: 0.05 });
      playTone(ctx, { freq: 740, endFreq: 650, delay: 0.12, duration: 0.048, gain: 0.04, type: "triangle" });
      playNoiseClick(ctx, { delay: 0.175, duration: 0.03, filterFreq: 880, q: 2.2, gain: 0.04 });
      playTone(ctx, { freq: 560, endFreq: 490, delay: 0.18, duration: 0.045, gain: 0.032, type: "sine" });
      playNoiseClick(ctx, { delay: 0.24, duration: 0.028, filterFreq: 760, q: 2.0, gain: 0.028 });
      break;

    case "vaultToggle":
      // Heavy steel safe deadbolt clunk + brass tumbler chime
      playNoiseClick(ctx, { delay: 0, duration: 0.025, filterFreq: 1400, q: 1.8, gain: 0.085 });
      playTone(ctx, { freq: 140, endFreq: 72, delay: 0, duration: 0.1, gain: 0.11, type: "triangle" });
      playMechanicalSwitch(ctx, { delay: 0.07, pitch: 460, gain: 0.95 });
      playTone(ctx, { freq: 440, endFreq: 659.25, delay: 0.09, duration: 0.16, gain: 0.07, type: "triangle" });
      break;

    case "piggyBreak":
      playNoiseClick(ctx, { delay: 0, duration: 0.06, filterFreq: 2100, q: 1.0, gain: 0.11, filterType: "highpass" });
      playTone(ctx, { freq: 180, endFreq: 65, delay: 0, duration: 0.28, gain: 0.1, type: "sawtooth" });
      playPop(ctx, { startFreq: 820, endFreq: 420, delay: 0.05, duration: 0.11, gain: 0.065 });
      playPop(ctx, { startFreq: 1080, endFreq: 640, delay: 0.12, duration: 0.11, gain: 0.06 });
      playTone(ctx, { freq: 523.25, delay: 0.32, duration: 0.18, gain: 0.07, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.44, duration: 0.22, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 1046.5, delay: 0.56, duration: 0.34, gain: 0.085, type: "sine" });
      break;

    case "questClaim":
      playMechanicalSwitch(ctx, { delay: 0, pitch: 420, gain: 0.85 });
      playPop(ctx, { startFreq: 400, endFreq: 840, delay: 0.02, duration: 0.06, gain: 0.075 });
      playTone(ctx, { freq: 587.33, delay: 0.06, duration: 0.1, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 739.99, delay: 0.12, duration: 0.1, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 880, delay: 0.18, duration: 0.13, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 1174.66, delay: 0.25, duration: 0.24, gain: 0.085, type: "sine" });
      break;

    case "questSubmit":
      playNoiseClick(ctx, { delay: 0, duration: 0.015, filterFreq: 3000, gain: 0.065 });
      playNoiseClick(ctx, { delay: 0.055, duration: 0.015, filterFreq: 2300, gain: 0.05 });
      playPop(ctx, { startFreq: 480, endFreq: 900, delay: 0.09, duration: 0.085, gain: 0.075 });
      playTone(ctx, { freq: 987.77, delay: 0.16, duration: 0.17, gain: 0.07, type: "sine" });
      break;

    case "rewardBuy":
      playMechanicalSwitch(ctx, { delay: 0, pitch: 360, gain: 0.95 });
      playNoiseClick(ctx, { delay: 0.04, duration: 0.02, filterFreq: 3600, gain: 0.05 });
      playTone(ctx, { freq: 880, delay: 0.05, duration: 0.09, gain: 0.085, type: "triangle" });
      playTone(ctx, { freq: 1174.66, delay: 0.12, duration: 0.28, gain: 0.09, type: "sine" });
      break;

    case "messageSend":
      playPop(ctx, {
        startFreq: 340,
        endFreq: 920,
        delay: 0,
        duration: 0.075,
        gain: 0.08,
        clickGain: 0.03,
      });
      break;

    case "alert":
      playPop(ctx, { startFreq: 620, endFreq: 920, delay: 0, duration: 0.065, gain: 0.06 });
      playTone(ctx, { freq: 783.99, delay: 0.04, duration: 0.11, gain: 0.07, type: "sine" });
      playTone(ctx, { freq: 1174.66, delay: 0.13, duration: 0.2, gain: 0.075, type: "sine" });
      break;

    case "celebrate":
      playAirSwoosh(ctx, "up", 0.2, 0.06);
      playPop(ctx, { startFreq: 420, endFreq: 840, delay: 0.02, duration: 0.06, gain: 0.065 });
      playTone(ctx, { freq: 523.25, delay: 0.05, duration: 0.34, gain: 0.068, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.1, duration: 0.34, gain: 0.068, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.15, duration: 0.35, gain: 0.072, type: "triangle" });
      playTone(ctx, { freq: 1046.5, delay: 0.2, duration: 0.42, gain: 0.085, type: "sine" });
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
