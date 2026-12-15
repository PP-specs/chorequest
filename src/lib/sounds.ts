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

const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseBufferCache.get(ctx);
  if (cached && cached.sampleRate === ctx.sampleRate) {
    return cached;
  }
  const length = Math.floor(ctx.sampleRate * 0.45);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic slightly smoothed pink-ish noise sounds warmer and consistent
  let last = 0;
  let seed = 0x5f3759df;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    last = last * 0.48 + white * 0.52;
    data[i] = last;
  }
  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

function playTone(
  ctx: BaseAudioContext,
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

  if (start > ctx.currentTime) {
    amp.gain.setValueAtTime(0.0001, ctx.currentTime);
  }
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.linearRampToValueAtTime(
    peakGain,
    start + Math.min(0.006, duration * 0.22)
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
  ctx: BaseAudioContext,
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
  if (start > ctx.currentTime) {
    amp.gain.setValueAtTime(0.0001, ctx.currentTime);
  }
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
  ctx: BaseAudioContext,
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
  ctx: BaseAudioContext,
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
  ctx: BaseAudioContext,
  opts?: { delay?: number; pitch?: number; gain?: number }
) {
  const delay = opts?.delay ?? 0;
  const scale = opts?.gain ?? 1;
  playNoiseClick(ctx, {
    delay,
    duration: 0.014,
    filterFreq: 2450,
    q: 1.15,
    gain: 0.068 * scale,
    filterType: "bandpass",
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

function playCoinTink(
  ctx: BaseAudioContext,
  delay: number,
  baseHz: number,
  gainScale = 1
) {
  playNoiseClick(ctx, {
    delay,
    duration: 0.007,
    filterFreq: 1950,
    q: 2.2,
    gain: 0.05 * gainScale,
    filterType: "bandpass",
  });
  playTone(ctx, {
    freq: baseHz,
    endFreq: baseHz * 0.985,
    delay,
    duration: 0.046,
    gain: 0.068 * gainScale,
    type: "sine",
  });
  playTone(ctx, {
    freq: baseHz * 1.52,
    endFreq: baseHz * 1.5,
    delay: delay + 0.001,
    duration: 0.032,
    gain: 0.032 * gainScale,
    type: "sine",
  });
}

function playRattleGrain(
  ctx: BaseAudioContext,
  delay: number,
  coinHz: number,
  gainScale = 1
) {
  const ratio = 1.43 + ((Math.round(coinHz) % 13) * 0.011);
  playNoiseClick(ctx, {
    delay,
    duration: 0.011,
    filterFreq: Math.min(4400, coinHz * 1.45),
    q: 5.5,
    gain: 0.048 * gainScale,
    filterType: "bandpass",
  });
  playTone(ctx, {
    freq: coinHz,
    endFreq: coinHz * 0.99,
    delay,
    duration: 0.02,
    gain: 0.028 * gainScale,
    type: "sine",
  });
  playTone(ctx, {
    freq: coinHz * ratio,
    endFreq: coinHz * ratio * 0.99,
    delay: delay + 0.001,
    duration: 0.016,
    gain: 0.02 * gainScale,
    type: "sine",
  });
}

export function synthesizePinKey(
  ctx: BaseAudioContext,
  digitCount = 1
): void {
  const stepFreqs = [440, 493.88, 554.37, 659.25];
  const idx = Math.max(0, Math.min(3, digitCount - 1));
  const note = stepFreqs[idx];

  playMechanicalSwitch(ctx, { pitch: 310 + idx * 32, gain: 0.9 });
  playPop(ctx, {
    startFreq: note * 0.72,
    endFreq: note,
    delay: 0.008,
    duration: 0.06,
    gain: 0.072,
    clickGain: 0.018,
  });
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
  synthesizePinKey(ctx, digitCount);
}

export function playSound(sound: SoundEffect): void {
  if (typeof window === "undefined" || !isSoundEnabled()) return;

  const ctx = getAudioContext();
  if (!ctx) {
    recordPlayed(sound, "unavailable");
    return;
  }

  recordPlayed(sound, ctx.state);
  synthesizeSound(ctx, sound);
}

export function synthesizeSound(
  ctx: BaseAudioContext,
  sound: SoundEffect
): void {
  switch (sound) {
    case "tap":
      playMechanicalSwitch(ctx, { pitch: 300, gain: 0.75 });
      playPop(ctx, {
        startFreq: 360,
        endFreq: 640,
        delay: 0.006,
        duration: 0.042,
        gain: 0.055,
        clickGain: 0.015,
      });
      break;

    case "copy":
      playPop(ctx, { startFreq: 480, endFreq: 760, delay: 0, duration: 0.042, gain: 0.065 });
      playPop(ctx, { startFreq: 640, endFreq: 960, delay: 0.055, duration: 0.048, gain: 0.07 });
      break;

    case "modalOpen":
      playAirSwoosh(ctx, "up", 0.14, 0.045);
      playPop(ctx, {
        startFreq: 310,
        endFreq: 620,
        delay: 0.012,
        duration: 0.065,
        gain: 0.06,
        clickGain: 0.018,
      });
      break;

    case "modalClose":
      playAirSwoosh(ctx, "down", 0.13, 0.04);
      playPop(ctx, {
        startFreq: 520,
        endFreq: 250,
        delay: 0.008,
        duration: 0.055,
        gain: 0.05,
        clickGain: 0.012,
      });
      break;

    case "loginSwoosh":
      // Breezy upward swoosh + warm welcoming chord pop
      playAirSwoosh(ctx, "up", 0.27, 0.095);
      playPop(ctx, { startFreq: 380, endFreq: 720, delay: 0.055, duration: 0.075, gain: 0.07 });
      playTone(ctx, { freq: 440, delay: 0.09, duration: 0.16, gain: 0.065, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.15, duration: 0.22, gain: 0.072, type: "sine" });
      break;

    case "logoutSwoosh":
      // Soft descending whoosh when switching profiles
      playAirSwoosh(ctx, "down", 0.22, 0.085);
      playPop(ctx, { startFreq: 580, endFreq: 260, delay: 0.02, duration: 0.07, gain: 0.055 });
      break;

    case "pinKey":
      synthesizePinKey(ctx, 1);
      break;

    case "pinSuccess":
      // Tactile latch click-click + air swoosh + warm chord
      playMechanicalSwitch(ctx, { delay: 0, pitch: 380, gain: 0.95 });
      playMechanicalSwitch(ctx, { delay: 0.05, pitch: 470, gain: 0.85 });
      playAirSwoosh(ctx, "up", 0.2, 0.06);
      playTone(ctx, { freq: 440, delay: 0.07, duration: 0.12, gain: 0.07, type: "triangle" });
      playTone(ctx, { freq: 554.37, delay: 0.13, duration: 0.13, gain: 0.07, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.19, duration: 0.14, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 880, delay: 0.25, duration: 0.22, gain: 0.08, type: "sine" });
      break;

    case "pinError":
      playMechanicalSwitch(ctx, { delay: 0, pitch: 170, gain: 1.0 });
      playTone(ctx, { freq: 205, endFreq: 140, delay: 0.01, duration: 0.12, gain: 0.085, type: "sawtooth" });
      playTone(ctx, { freq: 160, endFreq: 108, delay: 0.13, duration: 0.17, gain: 0.08, type: "sawtooth" });
      break;

    case "coinDrop": {
      // Crisp, warm double-bounce metallic coin "tink... tink" (zero high-pitched beep/sweep)
      const jitter = 0.96 + Math.random() * 0.08;
      playCoinTink(ctx, 0, 740 * jitter, 1.0);
      playCoinTink(ctx, 0.048, 825 * jitter, 0.52);
      break;
    }

    case "piggyTap": {
      // Subtle ceramic bank tap + chaotic 2-stroke metallic coin-on-coin rattle + settle
      playTone(ctx, { freq: 210, endFreq: 120, delay: 0, duration: 0.038, gain: 0.045, type: "sine" });
      playNoiseClick(ctx, { delay: 0, duration: 0.02, filterFreq: 760, q: 1.8, gain: 0.045 });

      // Stroke 1 (coins fling against one ceramic wall: 15ms..148ms)
      const stroke1: [number, number, number][] = [
        [0.014, 1520, 0.55],
        [0.022, 1890, 0.72],
        [0.031, 1640, 0.85],
        [0.042, 2140, 0.95],
        [0.051, 1490, 0.78],
        [0.063, 1980, 1.0],
        [0.075, 1730, 0.88],
        [0.091, 2260, 0.82],
        [0.107, 1580, 0.65],
        [0.125, 1840, 0.52],
        [0.145, 1670, 0.38],
      ];
      for (const [d, hz, g] of stroke1) {
        playRattleGrain(ctx, d, hz, g * 1.4);
      }

      // Soft mid-shake ceramic wall bump + Stroke 2 (coins slosh back: 184ms..320ms)
      playTone(ctx, { freq: 185, endFreq: 110, delay: 0.184, duration: 0.032, gain: 0.034, type: "sine" });
      const stroke2: [number, number, number][] = [
        [0.184, 1680, 0.78],
        [0.193, 2110, 0.95],
        [0.203, 1540, 0.86],
        [0.215, 2320, 1.0],
        [0.226, 1790, 0.84],
        [0.239, 1950, 0.92],
        [0.252, 1610, 0.72],
        [0.268, 2060, 0.64],
        [0.285, 1710, 0.52],
        [0.303, 1510, 0.4],
        [0.321, 1880, 0.34],
        // Individual coins settling to rest (slowing cadence)
        [0.354, 1640, 0.38],
        [0.386, 1920, 0.28],
        [0.422, 1560, 0.19],
      ];
      for (const [d, hz, g] of stroke2) {
        playRattleGrain(ctx, d, hz, g * 1.4);
      }
      break;
    }

    case "vaultToggle":
      // Heavy steel safe deadbolt clunk + brass tumbler click
      playNoiseClick(ctx, { delay: 0, duration: 0.025, filterFreq: 1300, q: 1.8, gain: 0.085 });
      playTone(ctx, { freq: 140, endFreq: 72, delay: 0, duration: 0.1, gain: 0.09, type: "triangle" });
      playMechanicalSwitch(ctx, { delay: 0.07, pitch: 420, gain: 0.95 });
      playTone(ctx, { freq: 440, endFreq: 620, delay: 0.09, duration: 0.15, gain: 0.068, type: "triangle" });
      break;

    case "piggyBreak":
      playNoiseClick(ctx, { delay: 0, duration: 0.06, filterFreq: 1850, q: 1.1, gain: 0.105, filterType: "highpass" });
      playTone(ctx, { freq: 180, endFreq: 65, delay: 0, duration: 0.28, gain: 0.1, type: "sawtooth" });
      playPop(ctx, { startFreq: 760, endFreq: 390, delay: 0.05, duration: 0.11, gain: 0.065 });
      playPop(ctx, { startFreq: 960, endFreq: 560, delay: 0.12, duration: 0.11, gain: 0.06 });
      playTone(ctx, { freq: 440, delay: 0.32, duration: 0.16, gain: 0.07, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.44, duration: 0.2, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 880, delay: 0.56, duration: 0.3, gain: 0.08, type: "sine" });
      break;

    case "questClaim":
      playMechanicalSwitch(ctx, { delay: 0, pitch: 380, gain: 0.85 });
      playPop(ctx, { startFreq: 380, endFreq: 760, delay: 0.02, duration: 0.06, gain: 0.075 });
      playTone(ctx, { freq: 523.25, delay: 0.06, duration: 0.1, gain: 0.072, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.12, duration: 0.1, gain: 0.072, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.18, duration: 0.13, gain: 0.076, type: "triangle" });
      playTone(ctx, { freq: 987.77, delay: 0.25, duration: 0.2, gain: 0.08, type: "sine" });
      break;

    case "questSubmit":
      playNoiseClick(ctx, { delay: 0, duration: 0.015, filterFreq: 1900, q: 1.4, gain: 0.088 });
      playNoiseClick(ctx, { delay: 0.055, duration: 0.015, filterFreq: 1600, q: 1.4, gain: 0.072 });
      playPop(ctx, { startFreq: 420, endFreq: 780, delay: 0.09, duration: 0.08, gain: 0.075 });
      playTone(ctx, { freq: 830.61, delay: 0.16, duration: 0.15, gain: 0.065, type: "sine" });
      break;

    case "rewardBuy":
      playMechanicalSwitch(ctx, { delay: 0, pitch: 350, gain: 0.95 });
      playNoiseClick(ctx, { delay: 0.04, duration: 0.018, filterFreq: 2600, gain: 0.048 });
      playTone(ctx, { freq: 659.25, delay: 0.05, duration: 0.09, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 880, delay: 0.12, duration: 0.22, gain: 0.082, type: "sine" });
      break;

    case "messageSend":
      playPop(ctx, {
        startFreq: 340,
        endFreq: 820,
        delay: 0,
        duration: 0.07,
        gain: 0.08,
        clickGain: 0.025,
      });
      break;

    case "alert":
      playPop(ctx, { startFreq: 520, endFreq: 780, delay: 0, duration: 0.06, gain: 0.06 });
      playTone(ctx, { freq: 659.25, delay: 0.04, duration: 0.1, gain: 0.068, type: "sine" });
      playTone(ctx, { freq: 880, delay: 0.13, duration: 0.18, gain: 0.072, type: "sine" });
      break;

    case "celebrate":
      playAirSwoosh(ctx, "up", 0.19, 0.055);
      playPop(ctx, { startFreq: 390, endFreq: 740, delay: 0.02, duration: 0.06, gain: 0.065 });
      playTone(ctx, { freq: 440, delay: 0.05, duration: 0.28, gain: 0.065, type: "triangle" });
      playTone(ctx, { freq: 554.37, delay: 0.1, duration: 0.28, gain: 0.065, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.15, duration: 0.3, gain: 0.07, type: "triangle" });
      playTone(ctx, { freq: 880, delay: 0.2, duration: 0.35, gain: 0.08, type: "sine" });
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
