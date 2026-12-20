"use client";

import React, { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

function subscribe(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getSnapshot(): boolean {
  return navigator.onLine;
}

function getServerSnapshot(): boolean {
  return true;
}

export default function OfflineBanner() {
  const isOnline = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(4.9rem+env(safe-area-inset-bottom))] sm:bottom-4 inset-x-0 z-[60] flex justify-center px-3 pointer-events-none"
    >
      <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-amber-400/95 text-slate-950 px-3.5 py-1.5 text-[11px] sm:text-xs font-extrabold shadow-xl shadow-black/40 border border-amber-200/70 max-w-full">
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Offline — changes will sync when back online</span>
      </div>
    </div>
  );
}
