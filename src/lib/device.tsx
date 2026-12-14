"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";

export type DeviceType = "phone" | "laptop";

export interface DeviceSignals {
  userAgent?: string;
  width: number;
  isCoarsePointer?: boolean;
  maxTouchPoints?: number;
}

export interface DeviceProfile {
  deviceType: DeviceType;
  isPhone: boolean;
  isLaptop: boolean;
  isTouch: boolean;
  viewportWidth: number;
  ready: boolean;
}

const MOBILE_PHONE_UA_RE =
  /Android.*Mobile|iPhone|iPod|Windows Phone|BlackBerry|IEMobile|Opera Mini|Mobile Safari/i;
const TABLET_OR_MOBILE_UA_RE = /iPad|Android|Tablet/i;

/**
 * Classifies the active device as "phone" or "laptop" from UA hints, pointer
 * coarseness, and viewport width.
 */
export function detectDeviceType(signals: DeviceSignals): DeviceType {
  const ua = signals.userAgent || "";
  const width = signals.width || 1280;
  const coarse = Boolean(signals.isCoarsePointer);
  const touchPoints = signals.maxTouchPoints ?? 0;

  if (MOBILE_PHONE_UA_RE.test(ua)) {
    return "phone";
  }
  if (width > 0 && width < 768) {
    return "phone";
  }
  if ((coarse || touchPoints > 0) && TABLET_OR_MOBILE_UA_RE.test(ua) && width < 1024) {
    return "phone";
  }
  if (coarse && width < 900) {
    return "phone";
  }
  return "laptop";
}

function readBrowserDeviceProfile(): DeviceProfile {
  if (typeof window === "undefined") {
    return {
      deviceType: "laptop",
      isPhone: false,
      isLaptop: true,
      isTouch: false,
      viewportWidth: 1280,
      ready: false,
    };
  }

  const width = window.innerWidth || document.documentElement.clientWidth || 1280;
  const isCoarsePointer = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  const maxTouchPoints = navigator.maxTouchPoints ?? 0;
  const deviceType = detectDeviceType({
    userAgent: navigator.userAgent,
    width,
    isCoarsePointer,
    maxTouchPoints,
  });

  return {
    deviceType,
    isPhone: deviceType === "phone",
    isLaptop: deviceType === "laptop",
    isTouch: isCoarsePointer || maxTouchPoints > 0,
    viewportWidth: width,
    ready: true,
  };
}

const DEFAULT_DEVICE_PROFILE: DeviceProfile = {
  deviceType: "laptop",
  isPhone: false,
  isLaptop: true,
  isTouch: false,
  viewportWidth: 1280,
  ready: false,
};

const DeviceContext = createContext<DeviceProfile>(DEFAULT_DEVICE_PROFILE);

export function DeviceProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<DeviceProfile>(DEFAULT_DEVICE_PROFILE);

  useEffect(() => {
    const sync = () => {
      const next = readBrowserDeviceProfile();
      document.documentElement.dataset.device = next.deviceType;
      setProfile((prev) =>
        prev.ready === next.ready &&
        prev.deviceType === next.deviceType &&
        prev.isTouch === next.isTouch &&
        prev.viewportWidth === next.viewportWidth
          ? prev
          : next
      );
    };

    sync();

    const mql = window.matchMedia?.("(pointer: coarse)");
    window.addEventListener("resize", sync, { passive: true });
    window.addEventListener("orientationchange", sync, { passive: true });
    mql?.addEventListener?.("change", sync);

    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
      mql?.removeEventListener?.("change", sync);
    };
  }, []);

  return (
    <DeviceContext.Provider value={profile}>{children}</DeviceContext.Provider>
  );
}

export function useDeviceProfile(): DeviceProfile {
  return useContext(DeviceContext);
}
