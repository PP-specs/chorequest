import { beforeEach, describe, expect, it } from "vitest";
import {
  getRecentPlayedSounds,
  isSoundEnabled,
  playPinKey,
  playSound,
  setSoundEnabled,
  toggleSoundEnabled,
} from "@/lib/sounds";

describe("Sound Preferences & Playback", () => {
  beforeEach(() => {
    setSoundEnabled(true);
  });

  it("defaults sound enabled and toggles cleanly", () => {
    expect(isSoundEnabled()).toBe(true);
    expect(toggleSoundEnabled()).toBe(false);
    expect(isSoundEnabled()).toBe(false);
    expect(toggleSoundEnabled()).toBe(true);
    expect(isSoundEnabled()).toBe(true);
  });

  it("respects mute state during playSound calls", () => {
    setSoundEnabled(false);
    const beforeLen = getRecentPlayedSounds().length;
    playSound("coinDrop");
    playSound("loginSwoosh");
    playSound("modalClose");
    playPinKey(2);
    expect(getRecentPlayedSounds().length).toBe(beforeLen);
  });
});
