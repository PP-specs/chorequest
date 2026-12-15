"use client";

import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { Bell, BellRing, CheckCircle2, Smartphone, Star, X } from "lucide-react";
import type { PublicProfile } from "@/db/types";
import {
  isPushEndpointSynced,
  markPushEndpointSynced,
} from "@/lib/client-cache";
import { useDeviceProfile } from "@/lib/device";
import { playSound } from "@/lib/sounds";

const emptySubscribe = () => () => {};

function useIsClient() {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export interface InAppPopupAlert {
  id: string;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputBuffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(outputBuffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

type PushUiStatus =
  | "checking"
  | "unsupported"
  | "ios-install"
  | "prompt"
  | "subscribed"
  | "denied";

interface NotificationManagerProps {
  profileId: number;
  profileName?: string;
  primaryProfile?: PublicProfile | null;
  canSetMain?: boolean;
  onSetMainDevice?: () => Promise<void>;
  popups: InAppPopupAlert[];
  onDismissPopup: (id: string) => void;
}

export default function NotificationManager({
  profileId,
  profileName,
  primaryProfile,
  canSetMain = false,
  onSetMainDevice,
  popups,
  onDismissPopup,
}: NotificationManagerProps) {
  const { isPhone } = useDeviceProfile();
  const isClient = useIsClient();
  const [status, setStatus] = useState<PushUiStatus>("checking");
  const [busy, setBusy] = useState(false);
  const [settingMain, setSettingMain] = useState(false);
  const [iosHelpOpen, setIosHelpOpen] = useState(false);
  const seenPopupIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let hasNewPopup = false;
    for (const p of popups) {
      if (!seenPopupIdsRef.current.has(p.id)) {
        seenPopupIdsRef.current.add(p.id);
        hasNewPopup = true;
      }
    }
    if (hasNewPopup) {
      playSound("alert");
    }
  }, [popups]);
  const isThisMain = primaryProfile?.id === profileId;
  const pushOwnerLabel = primaryProfile
    ? `${primaryProfile.avatar_emoji} ${primaryProfile.name}`
    : profileName || "this profile";

  const syncSubscriptionToServer = useCallback(
    async (sub: PushSubscription, force = false) => {
      const json = sub.toJSON();
      if (!force && json.endpoint && isPushEndpointSynced(profileId, json.endpoint)) {
        return;
      }
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: json }),
      });
      if (res.ok && json.endpoint) {
        markPushEndpointSynced(profileId, json.endpoint);
      }
    },
    [profileId]
  );

  useEffect(() => {
    let active = true;

    async function inspectPushSupport() {
      if (typeof window === "undefined") return;
      const ua = navigator.userAgent || "";
      const isIOS = /iPhone|iPad|iPod/i.test(ua);
      const isStandalone =
        window.matchMedia?.("(display-mode: standalone)").matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

      if (isIOS && !isStandalone && !("PushManager" in window)) {
        if (active) setStatus("ios-install");
        return;
      }

      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        if (active) setStatus("unsupported");
        return;
      }

      if (Notification.permission === "denied") {
        if (active) setStatus("denied");
        return;
      }

      try {
        const reg = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
        });
        const existingSub = await reg.pushManager.getSubscription();
        if (existingSub && Notification.permission === "granted") {
          await syncSubscriptionToServer(existingSub);
          if (active) setStatus("subscribed");
          return;
        }
        if (active) setStatus("prompt");
      } catch {
        if (active) setStatus("unsupported");
      }
    }

    void inspectPushSupport();
    return () => {
      active = false;
    };
  }, [profileId, primaryProfile?.id, syncSubscriptionToServer]);

  async function handleEnablePush() {
    if (status === "ios-install") {
      playSound("tap");
      setIosHelpOpen((prev) => !prev);
      return;
    }
    if (busy) return;
    playSound("tap");
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "denied" : "prompt");
        return;
      }

      const reg = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const vapidRes = await fetch("/api/push/vapid", { cache: "no-store" });
        const vapidJson = (await vapidRes.json()) as { publicKey?: string };
        if (!vapidRes.ok || !vapidJson.publicKey) {
          throw new Error("Missing VAPID public key");
        }
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidJson.publicKey),
        });
      }

      await syncSubscriptionToServer(sub, true);
      setStatus("subscribed");
      playSound("celebrate");
    } catch {
      setStatus("prompt");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {/* Floating Push Pop-Up Alerts Stack (portaled cleanly to document.body) */}
      {isClient &&
        popups.length > 0 &&
        createPortal(
          <div
            aria-live="polite"
            className="fixed top-[max(0.75rem,env(safe-area-inset-top))] inset-x-0 mx-auto z-50 w-[min(94vw,430px)] space-y-2 pointer-events-none"
          >
            {popups.map((popup) => (
              <div
                key={popup.id}
                className={`pointer-events-auto rounded-2xl border border-amber-400/45 shadow-2xl shadow-black/60 px-3.5 py-3 flex items-start gap-3 animate-pop-in ${
                  isPhone ? "bg-slate-900" : "bg-slate-900/95 backdrop-blur-xl"
                }`}
              >
                <div className="w-9 h-9 rounded-xl bg-amber-400/20 border border-amber-400/35 flex items-center justify-center shrink-0">
                  <BellRing className="w-4 h-4 text-amber-300 animate-pulse" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs sm:text-sm font-bold text-white leading-snug">
                    {popup.title}
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5 line-clamp-2 break-words">
                    {popup.body}
                  </div>
                  {popup.onAction && (
                    <button
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        popup.onAction?.();
                        onDismissPopup(popup.id);
                      }}
                      className="mt-2 inline-flex items-center px-3 py-1 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-[11px] font-bold transition"
                    >
                      {popup.actionLabel || "Open"}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playSound("modalClose");
                    onDismissPopup(popup.id);
                  }}
                  aria-label="Dismiss notification"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>,
          document.body
        )}

      {/* Push Opt-In Pill */}
      {(status === "prompt" || status === "ios-install") && (
        <div className="rounded-2xl bg-indigo-500/15 border border-indigo-400/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0 text-xs text-indigo-100">
            {isPhone ? (
              <Smartphone className="w-4 h-4 text-amber-300 shrink-0" />
            ) : (
              <Bell className="w-4 h-4 text-amber-300 shrink-0" />
            )}
            <span className="leading-snug">
              {status === "ios-install"
                ? "Add ChoreQuest to your iPhone Home Screen to get push alerts when messages or check-ins arrive."
                : "Get mobile push alerts when a check-in quest or message arrives."}
            </span>
          </div>
          <button
            type="button"
            onClick={handleEnablePush}
            disabled={busy}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 text-xs font-extrabold transition shrink-0"
          >
            {busy
              ? "Enabling..."
              : status === "ios-install"
                ? iosHelpOpen
                  ? "Hide Steps"
                  : "How to Enable"
                : "Enable Push Alerts"}
          </button>
          {status === "ios-install" && iosHelpOpen && (
            <div className="w-full text-[11px] text-indigo-200/90 bg-slate-950/60 border border-white/10 rounded-xl px-3 py-2 leading-relaxed">
              1. Tap the Safari <strong>Share</strong> icon (square with arrow).
              <br />
              2. Tap <strong>Add to Home Screen</strong>.
              <br />
              3. Open ChoreQuest from your Home Screen and tap <strong>Enable Push Alerts</strong>.
            </div>
          )}
        </div>
      )}

      {status === "subscribed" && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300/90 bg-emerald-500/10 border border-emerald-400/20 px-2.5 py-1 rounded-full">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>
              Mobile Push Alerts Active • Linked to{" "}
              <strong className="text-emerald-200">{pushOwnerLabel}</strong>
            </span>
          </div>
          {!isThisMain && canSetMain && onSetMainDevice && (
            <button
              type="button"
              disabled={settingMain}
              onClick={async () => {
                setSettingMain(true);
                try {
                  await onSetMainDevice();
                } finally {
                  setSettingMain(false);
                }
              }}
              className="ui-press inline-flex items-center gap-1 text-[11px] font-bold text-amber-200 bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 px-2.5 py-1 rounded-full"
            >
              <Star className="w-3 h-3" />
              {settingMain ? "Saving..." : "Make This My Main Device"}
            </button>
          )}
        </div>
      )}
      {status !== "subscribed" && !isThisMain && canSetMain && onSetMainDevice && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={settingMain}
            onClick={async () => {
              setSettingMain(true);
              try {
                await onSetMainDevice();
              } finally {
                setSettingMain(false);
              }
            }}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-200 bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/30 px-3 py-1.5 rounded-full transition"
          >
            <Star className="w-3.5 h-3.5 text-amber-300" />
            {settingMain
              ? "Saving..."
              : `Make ${profileName || "this"} Main Account on This Device`}
          </button>
        </div>
      )}
      {isThisMain && status !== "subscribed" && (
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-200 bg-amber-400/10 border border-amber-400/25 px-2.5 py-1 rounded-full">
          <Star className="w-3 h-3 text-amber-300 fill-amber-300" />
          Main Account on This Device
        </div>
      )}
    </>
  );
}
