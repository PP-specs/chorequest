"use client";

import { useEffect, useRef } from "react";

interface AdaptivePollOptions {
  activeMs: number;
  idleMs: number;
  idleAfterMs?: number;
  stopAfterMs?: number;
  enabled?: boolean;
}

/**
 * Adaptive foreground-only poller with activity-based backoff and Service Worker
 * Web Push wakeups (`chorequest-sync`) to minimize origin bandwidth when idle.
 */
export function useAdaptivePoll(
  onPoll: () => void,
  {
    activeMs,
    idleMs,
    idleAfterMs = 2 * 60 * 1000,
    stopAfterMs = 15 * 60 * 1000,
    enabled = true,
  }: AdaptivePollOptions
): void {
  const callbackRef = useRef(onPoll);
  useEffect(() => {
    callbackRef.current = onPoll;
  }, [onPoll]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    let lastActivityAt = Date.now();
    let timerId: number | null = null;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      clearTimer();
      if (document.visibilityState !== "visible") return;
      const idleFor = Date.now() - lastActivityAt;
      if (idleFor >= stopAfterMs) {
        // Unattended open screen pauses polling until next user gesture/focus
        return;
      }
      const delay = idleFor >= idleAfterMs ? idleMs : activeMs;
      timerId = window.setTimeout(() => {
        if (document.visibilityState === "visible") {
          callbackRef.current();
        }
        scheduleNext();
      }, delay);
    };

    const triggerNowAndReschedule = () => {
      lastActivityAt = Date.now();
      if (document.visibilityState === "visible") {
        callbackRef.current();
      }
      scheduleNext();
    };

    const noteActivity = () => {
      const wasStoppedOrIdle = Date.now() - lastActivityAt >= idleAfterMs;
      lastActivityAt = Date.now();
      if (wasStoppedOrIdle) {
        if (document.visibilityState === "visible") {
          callbackRef.current();
        }
        scheduleNext();
      }
    };

    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string } | null;
      if (msg?.type === "chorequest-sync") {
        triggerNowAndReschedule();
      }
    };

    scheduleNext();
    window.addEventListener("focus", triggerNowAndReschedule);
    document.addEventListener("visibilitychange", triggerNowAndReschedule);
    window.addEventListener("pointerdown", noteActivity, { passive: true });
    window.addEventListener("keydown", noteActivity, { passive: true });
    navigator.serviceWorker?.addEventListener("message", onSwMessage);

    return () => {
      clearTimer();
      window.removeEventListener("focus", triggerNowAndReschedule);
      document.removeEventListener("visibilitychange", triggerNowAndReschedule);
      window.removeEventListener("pointerdown", noteActivity);
      window.removeEventListener("keydown", noteActivity);
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
    };
  }, [activeMs, idleMs, idleAfterMs, stopAfterMs, enabled]);
}
