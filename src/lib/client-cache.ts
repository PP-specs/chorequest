"use client";

import type { ThreadMessage } from "@/lib/client-types";
import type { UnreadMessageSummary } from "@/db/types";

const DASH_CACHE_KEY = "cq_dash_cache_v2";
const SESSION_CACHE_KEY = "cq_session_cache_v2";
const CHAT_CACHE_PREFIX = "cq_chat_cache_v2_";
const PUSH_SYNC_PREFIX = "cq_push_synced_v1_";

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function readCachedDashboard<T extends { role?: string; version?: string }>(
  expectedRole: "KID" | "PARENT"
): { version: string; data: T } | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = safeParse<{ role?: string; version?: string; data?: T }>(
      window.localStorage.getItem(DASH_CACHE_KEY)
    );
    if (!parsed || parsed.role !== expectedRole || !parsed.data || !parsed.version) {
      return null;
    }
    return { version: parsed.version, data: parsed.data };
  } catch {
    return null;
  }
}

export function writeCachedDashboard<T extends { version?: string }>(
  role: "KID" | "PARENT",
  data: T
): void {
  if (typeof window === "undefined" || !data.version) return;
  try {
    window.localStorage.setItem(
      DASH_CACHE_KEY,
      JSON.stringify({ role, version: data.version, data })
    );
  } catch {
    // ignore quota errors
  }
}

export function readCachedThread(
  channelType: "GROUP" | "DIRECT",
  peerId: number | null
): { version: string; messages: ThreadMessage[]; unread?: UnreadMessageSummary } | null {
  if (typeof window === "undefined") return null;
  try {
    const key = `${CHAT_CACHE_PREFIX}${channelType}_${peerId ?? 0}`;
    const parsed = safeParse<{
      version?: string;
      messages?: ThreadMessage[];
      unread?: UnreadMessageSummary;
    }>(window.localStorage.getItem(key));
    if (!parsed?.version || !Array.isArray(parsed.messages)) return null;
    return {
      version: parsed.version,
      messages: parsed.messages,
      unread: parsed.unread,
    };
  } catch {
    return null;
  }
}

export function writeCachedThread(
  channelType: "GROUP" | "DIRECT",
  peerId: number | null,
  version: string | undefined,
  messages: ThreadMessage[],
  unread?: UnreadMessageSummary
): void {
  if (typeof window === "undefined" || !version) return;
  try {
    const key = `${CHAT_CACHE_PREFIX}${channelType}_${peerId ?? 0}`;
    window.localStorage.setItem(
      key,
      JSON.stringify({ version, messages: messages.slice(-50), unread })
    );
  } catch {
    // ignore quota errors
  }
}

export function readCachedSession<T>(): { version?: string; data: T } | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = safeParse<{ version?: string; data?: T }>(
      window.localStorage.getItem(SESSION_CACHE_KEY)
    );
    if (!parsed?.data) return null;
    return { version: parsed.version, data: parsed.data };
  } catch {
    return null;
  }
}

export function writeCachedSession<T extends { version?: string }>(data: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SESSION_CACHE_KEY,
      JSON.stringify({ version: data.version, data })
    );
  } catch {
    // ignore quota errors
  }
}

export function clearClientCaches(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DASH_CACHE_KEY);
    window.localStorage.removeItem(SESSION_CACHE_KEY);
    const toDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(CHAT_CACHE_PREFIX)) {
        toDelete.push(k);
      }
    }
    for (const k of toDelete) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

export function isPushEndpointSynced(profileId: number, endpoint: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(`${PUSH_SYNC_PREFIX}${profileId}`) === endpoint;
  } catch {
    return false;
  }
}

export function markPushEndpointSynced(profileId: number, endpoint: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${PUSH_SYNC_PREFIX}${profileId}`, endpoint);
  } catch {
    // ignore storage errors
  }
}
