"use client";

import { useSyncExternalStore } from "react";

export type SoundEffect =
  | "tap"
  | "modalOpen"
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
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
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
 * Fires a crisp filtered noise burst for mechanical switch clicks, shutter snaps,
 * and sparkling percussive attack transients.
 */
function playNoiseClick(
  ctx: AudioContext,
  opts?: {
    delay?: number;
    duration?: number;
    filterFreq?: number;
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
  filter.frequency.setValueAtTime(opts?.filterFreq ?? 2600, start);
  filter.Q.setValueAtTime(opts?.q ?? 2.2, start);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(peakGain, start);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  src.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);
  src.start(start);
  src.stop(start + duration + 0.01);
}

/**
 * Tactile "bloop-pop" bubble tone + crisp transient snap.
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
    filterFreq: 3200,
    q: 1.8,
    gain: opts?.clickGain ?? 0.04,
  });
  playTone(ctx, {
    freq: opts?.startFreq ?? 360,
    endFreq: opts?.endFreq ?? 820,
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
    filterFreq: 3600,
    q: 1.5,
    gain: 0.065 * scale,
    filterType: "highpass",
  });
  playTone(ctx, {
    freq: opts?.pitch ?? 310,
    endFreq: 115,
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

  const stepFreqs = [622.25, 698.46, 783.99, 932.33];
  const idx = Math.max(0, Math.min(3, digitCount - 1));
  const note = stepFreqs[idx];

  playMechanicalSwitch(ctx, { pitch: 380 + idx * 45, gain: 0.95 });
  playPop(ctx, {
    startFreq: note * 0.72,
    endFreq: note,
    delay: 0.008,
    duration: 0.065,
    gain: 0.075,
    clickGain: 0.025,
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
      playMechanicalSwitch(ctx, { pitch: 340, gain: 0.75 });
      playPop(ctx, {
        startFreq: 420,
        endFreq: 760,
        delay: 0.006,
        duration: 0.042,
        gain: 0.055,
        clickGain: 0.015,
      });
      break;

    case "modalOpen":
      playNoiseClick(ctx, {
        delay: 0,
        duration: 0.032,
        filterFreq: 1800,
        q: 1.2,
        gain: 0.03,
      });
      playPop(ctx, {
        startFreq: 310,
        endFreq: 690,
        delay: 0.01,
        duration: 0.068,
        gain: 0.06,
        clickGain: 0.02,
      });
      break;

    case "pinKey":
      playMechanicalSwitch(ctx, { pitch: 400, gain: 0.95 });
      playPop(ctx, {
        startFreq: 560,
        endFreq: 860,
        delay: 0.006,
        duration: 0.06,
        gain: 0.07,
        clickGain: 0.025,
      });
      break;

    case "pinSuccess":
      // Crisp safe latch click-click + bright major chord arpeggio
      playMechanicalSwitch(ctx, { delay: 0, pitch: 460, gain: 1.0 });
      playMechanicalSwitch(ctx, { delay: 0.05, pitch: 580, gain: 0.9 });
      playTone(ctx, { freq: 523.25, delay: 0.07, duration: 0.12, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.13, duration: 0.13, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.19, duration: 0.15, gain: 0.085, type: "triangle" });
      playTone(ctx, { freq: 1046.5, delay: 0.25, duration: 0.28, gain: 0.095, type: "sine" });
      playPop(ctx, { startFreq: 1046, endFreq: 1568, delay: 0.26, duration: 0.075, gain: 0.045, clickGain: 0.02 });
      break;

    case "pinError":
      playMechanicalSwitch(ctx, { delay: 0, pitch: 180, gain: 1.05 });
      playTone(ctx, { freq: 215, endFreq: 145, delay: 0.01, duration: 0.12, gain: 0.09, type: "sawtooth" });
      playTone(ctx, { freq: 165, endFreq: 112, delay: 0.13, duration: 0.17, gain: 0.085, type: "sawtooth" });
      break;

    case "coinDrop": {
      // Crisp metallic clink + bright ringing coin overtones with slight organic variance
      const jitter = 0.97 + Math.random() * 0.06;
      playNoiseClick(ctx, {
        delay: 0,
        duration: 0.012,
        filterFreq: 4600,
        q: 3.0,
        gain: 0.055,
        filterType: "bandpass",
      });
      playTone(ctx, {
        freq: 1396.9 * jitter,
        endFreq: 1520 * jitter,
        delay: 0,
        duration: 0.12,
        gain: 0.08,
        type: "sine",
      });
      playTone(ctx, {
        freq: 2093 * jitter,
        endFreq: 2349 * jitter,
        delay: 0.024,
        duration: 0.15,
        gain: 0.065,
        type: "triangle",
      });
      playTone(ctx, {
        freq: 3136 * jitter,
        delay: 0.032,
        duration: 0.1,
        gain: 0.03,
        type: "sine",
      });
      break;
    }

    case "piggyTap":
      // Tactile ceramic piggy knock + lively multi-coin rattle inside
      playMechanicalSwitch(ctx, { delay: 0, pitch: 260, gain: 1.05 });
      playPop(ctx, { startFreq: 340, endFreq: 540, delay: 0.01, duration: 0.075, gain: 0.085, clickGain: 0.02 });
      playNoiseClick(ctx, { delay: 0.04, duration: 0.016, filterFreq: 3900, gain: 0.045 });
      playTone(ctx, { freq: 1567, endFreq: 1760, delay: 0.045, duration: 0.09, gain: 0.055, type: "sine" });
      playTone(ctx, { freq: 2217, delay: 0.085, duration: 0.08, gain: 0.04, type: "sine" });
      break;

    case "vaultToggle":
      // Heavy steel safe deadbolt click-clunk + brass tumbler chime
      playNoiseClick(ctx, { delay: 0, duration: 0.025, filterFreq: 1600, q: 1.8, gain: 0.09 });
      playTone(ctx, { freq: 145, endFreq: 75, delay: 0, duration: 0.1, gain: 0.11, type: "triangle" });
      playMechanicalSwitch(ctx, { delay: 0.07, pitch: 520, gain: 1.0 });
      playTone(ctx, { freq: 493.88, endFreq: 739.99, delay: 0.09, duration: 0.15, gain: 0.075, type: "triangle" });
      break;

    case "piggyBreak":
      // Crisp shatter crack + cascade of crystal pops + triumphant golden chord
      playNoiseClick(ctx, { delay: 0, duration: 0.06, filterFreq: 2400, q: 1.0, gain: 0.12, filterType: "highpass" });
      playTone(ctx, { freq: 185, endFreq: 68, delay: 0, duration: 0.28, gain: 0.11, type: "sawtooth" });
      playPop(ctx, { startFreq: 980, endFreq: 480, delay: 0.05, duration: 0.11, gain: 0.07 });
      playPop(ctx, { startFreq: 1320, endFreq: 780, delay: 0.12, duration: 0.11, gain: 0.065 });
      playTone(ctx, { freq: 523.25, delay: 0.32, duration: 0.18, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.44, duration: 0.22, gain: 0.085, type: "triangle" });
      playTone(ctx, { freq: 1046.5, delay: 0.56, duration: 0.36, gain: 0.095, type: "sine" });
      break;

    case "questClaim":
      // Tactile snap launch -> juicy pop -> sparkly rising chime + bell flourish
      playMechanicalSwitch(ctx, { delay: 0, pitch: 440, gain: 0.9 });
      playPop(ctx, { startFreq: 420, endFreq: 880, delay: 0.02, duration: 0.06, gain: 0.075 });
      playTone(ctx, { freq: 587.33, delay: 0.06, duration: 0.1, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 739.99, delay: 0.12, duration: 0.1, gain: 0.08, type: "triangle" });
      playTone(ctx, { freq: 880, delay: 0.18, duration: 0.13, gain: 0.085, type: "triangle" });
      playTone(ctx, { freq: 1174.66, delay: 0.25, duration: 0.26, gain: 0.095, type: "sine" });
      playNoiseClick(ctx, { delay: 0.25, duration: 0.02, filterFreq: 4800, gain: 0.04 });
      break;

    case "questSubmit":
      // Camera shutter double-snap + crisp upward confirmation pop
      playNoiseClick(ctx, { delay: 0, duration: 0.015, filterFreq: 3400, gain: 0.07 });
      playNoiseClick(ctx, { delay: 0.055, duration: 0.015, filterFreq: 2600, gain: 0.055 });
      playPop(ctx, { startFreq: 520, endFreq: 980, delay: 0.09, duration: 0.09, gain: 0.08 });
      playTone(ctx, { freq: 1046.5, delay: 0.16, duration: 0.18, gain: 0.075, type: "sine" });
      break;

    case "rewardBuy":
      // Register drawer click-clack + crisp ka-ching dual bell
      playMechanicalSwitch(ctx, { delay: 0, pitch: 380, gain: 1.0 });
      playNoiseClick(ctx, { delay: 0.04, duration: 0.02, filterFreq: 4400, gain: 0.06 });
      playTone(ctx, { freq: 987.77, delay: 0.05, duration: 0.09, gain: 0.09, type: "triangle" });
      playTone(ctx, { freq: 1318.51, delay: 0.12, duration: 0.3, gain: 0.1, type: "sine" });
      playTone(ctx, { freq: 2637.02, delay: 0.125, duration: 0.24, gain: 0.045, type: "sine" });
      break;

    case "messageSend":
      // Juicy bubble pop swoosh
      playPop(ctx, {
        startFreq: 360,
        endFreq: 980,
        delay: 0,
        duration: 0.075,
        gain: 0.08,
        clickGain: 0.035,
      });
      break;

    case "alert":
      playPop(ctx, { startFreq: 660, endFreq: 990, delay: 0, duration: 0.065, gain: 0.065 });
      playTone(ctx, { freq: 880, delay: 0.04, duration: 0.11, gain: 0.075, type: "sine" });
      playTone(ctx, { freq: 1318.5, delay: 0.13, duration: 0.22, gain: 0.08, type: "sine" });
      break;

    case "celebrate":
      playPop(ctx, { startFreq: 440, endFreq: 880, delay: 0, duration: 0.06, gain: 0.07 });
      playTone(ctx, { freq: 523.25, delay: 0.04, duration: 0.35, gain: 0.07, type: "triangle" });
      playTone(ctx, { freq: 659.25, delay: 0.09, duration: 0.35, gain: 0.07, type: "triangle" });
      playTone(ctx, { freq: 783.99, delay: 0.14, duration: 0.36, gain: 0.075, type: "triangle" });
      playTone(ctx, { freq: 1046.5, delay: 0.19, duration: 0.44, gain: 0.09, type: "sine" });
      playNoiseClick(ctx, { delay: 0.19, duration: 0.025, filterFreq: 5000, gain: 0.04 });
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
