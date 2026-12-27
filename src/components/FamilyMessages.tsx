"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Home,
  ImagePlus,
  Send,
  Trash2,
} from "lucide-react";
import PhotoAttachments from "@/components/PhotoAttachments";
import { readCachedThread, writeCachedThread } from "@/lib/client-cache";
import { useDeviceProfile } from "@/lib/device";
import { compressImageFileToDataUrl } from "@/lib/photo-utils";
import { playSound } from "@/lib/sounds";
import { useAdaptivePoll } from "@/lib/use-adaptive-poll";
import type { PublicProfile, UnreadMessageSummary } from "@/db/types";
import {
  formatShortTime,
  parseQuestPhotos,
  type ThreadMessage,
} from "@/lib/client-types";

const CHAT_REACTION_OPTIONS = ["❤️", "👍", "🎉", "🌟", "😂", "👏"] as const;

interface FamilyMessagesProps {
  currentProfile: PublicProfile;
  peers: PublicProfile[];
  unreadSummary?: UnreadMessageSummary;
  onUnreadChange?: (next: UnreadMessageSummary) => void;
}

export default function FamilyMessages({
  currentProfile,
  peers,
  unreadSummary,
  onUnreadChange,
}: FamilyMessagesProps) {
  const { isPhone } = useDeviceProfile();
  const [channelType, setChannelType] = useState<"GROUP" | "DIRECT">("GROUP");
  const [selectedPeerId, setSelectedPeerId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [compressingPhotos, setCompressingPhotos] = useState(false);
  const [openPickerForId, setOpenPickerForId] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const onUnreadChangeRef = useRef(onUnreadChange);
  const versionRef = useRef<string | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);

  const cancelHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartRef.current = null;
  }, []);

  const startHoldTimer = useCallback(
    (messageId: number, clientX: number, clientY: number) => {
      cancelHoldTimer();
      holdStartRef.current = { x: clientX, y: clientY };
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        holdStartRef.current = null;
        playSound("tap");
        setOpenPickerForId((prev) => (prev === messageId ? null : messageId));
      }, 400);
    },
    [cancelHoldTimer]
  );

  useEffect(() => cancelHoldTimer, [cancelHoldTimer]);

  useEffect(() => {
    if (openPickerForId === null) return;
    function handleOutsidePointerDown(e: PointerEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-reaction-picker="true"]')) return;
      setOpenPickerForId(null);
    }
    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
    };
  }, [openPickerForId]);

  useEffect(() => {
    onUnreadChangeRef.current = onUnreadChange;
  }, [onUnreadChange]);

  const fetchThread = useCallback(
    async (conditional = false) => {
      try {
        const baseQs =
          channelType === "GROUP"
            ? "channel=GROUP"
            : `channel=DIRECT&peerId=${selectedPeerId}`;
        const v = conditional ? versionRef.current : null;
        const qs = v ? `${baseQs}&v=${encodeURIComponent(v)}` : baseQs;
        const res = await fetch(`/api/messages?${qs}`, { cache: "no-store" });
        if (res.status === 204) return;
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || "Could not load messages");
          return;
        }
        versionRef.current = (json.version as string | undefined) ?? null;
        const msgs = (json.messages || []) as ThreadMessage[];
        setMessages(msgs);
        writeCachedThread(
          channelType,
          selectedPeerId,
          versionRef.current ?? undefined,
          msgs,
          json.unread as UnreadMessageSummary | undefined
        );
        if (json.unread && onUnreadChangeRef.current) {
          onUnreadChangeRef.current(json.unread as UnreadMessageSummary);
        }
        setError(null);
      } catch {
        setError("Network error loading messages");
      } finally {
        setLoading(false);
      }
    },
    [channelType, selectedPeerId]
  );

  useEffect(() => {
    if (channelType === "DIRECT" && !selectedPeerId) return;
    let active = true;
    const cached = readCachedThread(channelType, selectedPeerId);
    if (cached) {
      versionRef.current = cached.version;
      queueMicrotask(() => {
        if (!active) return;
        setMessages(cached.messages);
        if (cached.unread && onUnreadChangeRef.current) {
          onUnreadChangeRef.current(cached.unread);
        }
        setLoading(false);
      });
    } else {
      versionRef.current = null;
    }

    const baseQs =
      channelType === "GROUP"
        ? "channel=GROUP"
        : `channel=DIRECT&peerId=${selectedPeerId}`;
    const v = cached?.version;
    const qs = v ? `${baseQs}&v=${encodeURIComponent(v)}` : baseQs;

    fetch(`/api/messages?${qs}`, { cache: "no-store" })
      .then(async (res) => {
        if (!active || res.status === 204) return;
        const json = await res.json();
        if (!active) return;
        if (!res.ok) {
          setError(json.error || "Could not load messages");
          return;
        }
        versionRef.current = (json.version as string | undefined) ?? null;
        const msgs = (json.messages || []) as ThreadMessage[];
        setMessages(msgs);
        writeCachedThread(
          channelType,
          selectedPeerId,
          versionRef.current ?? undefined,
          msgs,
          json.unread as UnreadMessageSummary | undefined
        );
        if (json.unread && onUnreadChangeRef.current) {
          onUnreadChangeRef.current(json.unread as UnreadMessageSummary);
        }
        setError(null);
      })
      .catch(() => {
        if (active && !cached) setError("Network error loading messages");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [channelType, selectedPeerId]);

  useAdaptivePoll(
    () => {
      void fetchThread(true);
    },
    {
      activeMs: 20000,
      idleMs: 60000,
      enabled: channelType === "GROUP" || Boolean(selectedPeerId),
    }
  );

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const raf = window.requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [messages, channelType, selectedPeerId]);

  async function handleSelectPhotos(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    const remaining = 2 - photos.length;
    if (remaining <= 0) {
      setError("You can attach up to 2 photos per message.");
      return;
    }

    setError(null);
    setCompressingPhotos(true);
    try {
      const compressed: string[] = [];
      for (const file of files.slice(0, remaining)) {
        compressed.push(await compressImageFileToDataUrl(file));
      }
      setPhotos((prev) => [...prev, ...compressed].slice(0, 2));
      playSound("questSubmit");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not process selected photo"
      );
    } finally {
      setCompressingPhotos(false);
    }
  }

  async function handleToggleReaction(messageId: number, emoji: string) {
    playSound("tap");
    setOpenPickerForId(null);
    try {
      const res = await fetch(`/api/messages/${messageId}/react`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emoji }),
      });
      if (res.ok) {
        await fetchThread();
      }
    } catch {
      // ignore transient network failure
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim() && photos.length === 0) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channelType,
          recipientId: channelType === "DIRECT" ? selectedPeerId : null,
          body: draft,
          photos,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        playSound("pinError");
        setError(json.error || "Failed to send");
        return;
      }
      playSound("messageSend");
      setDraft("");
      setPhotos([]);
      await fetchThread();
    } catch {
      setError("Network error sending message");
    } finally {
      setSending(false);
    }
  }

  const kidPeers = peers.filter((p) => p.role === "KID");
  const parentPeers = peers.filter((p) => p.role === "PARENT");
  const activePeer =
    channelType === "DIRECT"
      ? peers.find((p) => p.id === selectedPeerId) ?? null
      : null;

  return (
    <div
      className={`bg-slate-900/90 md:bg-slate-900/75 backdrop-blur-xl rounded-3xl border border-white/10 shadow-2xl overflow-hidden grid grid-cols-1 min-w-0 w-full max-w-full ${
        isPhone ? "" : "md:grid-cols-12"
      }`}
    >
      {/* Compact horizontal channel strip on phone, vertical sidebar on laptop */}
      <aside
        className={`${
          isPhone
            ? "border-b border-white/10 p-3"
            : "md:col-span-4 lg:col-span-3 border-b md:border-b-0 md:border-r border-white/10 p-3 sm:p-3.5 space-y-3 md:space-y-4"
        } bg-slate-950/50 min-w-0 w-full max-w-full overflow-hidden`}
      >
        <div
          className={`flex gap-2 overflow-x-auto no-scrollbar max-w-full ${
            isPhone ? "pb-0.5" : "md:block pb-1 md:pb-0"
          }`}
        >
          {!isPhone && (
            <div className="hidden md:block text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-1.5">
              Group Chat
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setLoading(true);
              setChannelType("GROUP");
              setSelectedPeerId(null);
            }}
            className={`${
              isPhone ? "min-h-[42px]" : "md:w-full md:py-2.5"
            } shrink-0 flex items-center gap-2 px-3.5 py-2 rounded-2xl text-xs sm:text-sm font-semibold transition ${
              channelType === "GROUP"
                ? "bg-indigo-500 text-white shadow-md shadow-indigo-500/20"
                : "text-slate-300 bg-slate-900/60 md:bg-transparent hover:bg-white/5"
            }`}
          >
            <Home className="w-4 h-4 shrink-0" />
            <span>Family Group</span>
            {(unreadSummary?.group ?? 0) > 0 && (
              <span className="ml-auto min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center animate-badge-pop">
                {unreadSummary!.group}
              </span>
            )}
          </button>

          {/* Compact horizontal peers on phone */}
          <div className={`${isPhone ? "flex" : "flex md:hidden"} gap-2`}>
            {peers.map((p) => {
              const peerUnread = unreadSummary?.directByPeerId?.[p.id] ?? 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    setLoading(true);
                    setChannelType("DIRECT");
                    setSelectedPeerId(p.id);
                  }}
                  className="shrink-0 min-h-[42px] flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-semibold transition bg-slate-900/60 text-slate-300 hover:bg-white/5 data-[active=true]:bg-indigo-500 data-[active=true]:text-white data-[active=true]:shadow-md data-[active=true]:shadow-indigo-500/20"
                  data-active={channelType === "DIRECT" && selectedPeerId === p.id}
                >
                  <span>{p.avatar_emoji}</span>
                  <span>{p.name}</span>
                  {peerUnread > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center animate-badge-pop">
                      {peerUnread}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {!isPhone && (
          <div className="hidden md:block space-y-4">
          {currentProfile.role === "KID" ? (
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-1.5">
                Message a Parent
              </div>
              <div className="space-y-1">
                {parentPeers.map((p) => (
                  <PeerButton
                    key={p.id}
                    peer={p}
                    active={channelType === "DIRECT" && selectedPeerId === p.id}
                    onClick={() => {
                      setLoading(true);
                      setChannelType("DIRECT");
                      setSelectedPeerId(p.id);
                    }}
                  />
                ))}
              </div>
            </div>
          ) : (
            <>
              {kidPeers.length > 0 && (
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-1.5">
                    Kids
                  </div>
                  <div className="space-y-1">
                    {kidPeers.map((p) => (
                      <PeerButton
                        key={p.id}
                        peer={p}
                        unreadCount={unreadSummary?.directByPeerId?.[p.id] ?? 0}
                        active={
                          channelType === "DIRECT" && selectedPeerId === p.id
                        }
                        onClick={() => {
                          playSound("tap");
                          setLoading(true);
                          setChannelType("DIRECT");
                          setSelectedPeerId(p.id);
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {parentPeers.length > 0 && (
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-2 mb-1.5">
                    Partner / Parents
                  </div>
                  <div className="space-y-1">
                    {parentPeers.map((p) => (
                      <PeerButton
                        key={p.id}
                        peer={p}
                        unreadCount={unreadSummary?.directByPeerId?.[p.id] ?? 0}
                        active={
                          channelType === "DIRECT" && selectedPeerId === p.id
                        }
                        onClick={() => {
                          playSound("tap");
                          setLoading(true);
                          setChannelType("DIRECT");
                          setSelectedPeerId(p.id);
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        )}
      </aside>

      {/* Active Conversation */}
      <div
        className={`${
          isPhone
            ? "h-[430px] max-h-[58svh] min-h-[320px]"
            : "md:col-span-8 lg:col-span-9 h-[380px] sm:h-[480px]"
        } flex flex-col min-w-0 w-full max-w-full`}
      >
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 bg-slate-900/60 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <span className="text-2xl shrink-0">
              {channelType === "GROUP" ? "🏠" : activePeer?.avatar_emoji || "💬"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-bold text-slate-100 text-sm truncate">
                {channelType === "GROUP"
                  ? "Family Group Chat"
                  : `Direct Chat with ${activePeer?.name ?? ""}`}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {channelType === "GROUP"
                  ? isPhone
                    ? "Hold any message to react"
                    : "Hold or right-click to react"
                  : activePeer?.role === "PARENT"
                    ? isPhone
                      ? "Private 1-on-1 · Hold to react"
                      : "Private 1-on-1 · Hold or right-click to react"
                    : isPhone
                      ? "Private chat · Hold to react"
                      : "Private chat · Hold or right-click to react"}
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div className="mx-4 mt-3 rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div
          ref={listRef}
          className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden p-3.5 sm:p-4 flex flex-col bg-slate-950/30"
        >
          {loading ? (
            <p className="text-xs text-slate-400 text-center py-8">
              Loading messages...
            </p>
          ) : messages.length === 0 ? (
            <div className="text-center py-10 space-y-1">
              <div className="text-3xl">💬</div>
              <p className="text-sm font-semibold text-slate-200">
                No messages yet
              </p>
              <p className="text-xs text-slate-400">
                Say hello, ask for a quest change, or send an update!
              </p>
            </div>
          ) : (
            messages.map((m, idx) => {
              const mine = m.sender_id === currentProfile.id;
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null;
              const isGroupedTop = Boolean(prevMsg && prevMsg.sender_id === m.sender_id);
              const isGroupedBottom = Boolean(nextMsg && nextMsg.sender_id === m.sender_id);
              const msgPhotos = parseQuestPhotos(m.photos_json);
              const reactions = m.reactions || [];
              return (
                <div
                  key={m.id}
                  data-msg-grouped={isGroupedTop ? "true" : "false"}
                  className={`flex flex-col min-w-0 max-w-full ${
                    isGroupedTop ? "mt-1" : idx > 0 ? "mt-3.5" : ""
                  } ${mine ? "items-end" : "items-start"}`}
                >
                  {!isGroupedTop && (
                    <div className="text-[11px] text-slate-400 mb-1 px-1 flex items-center gap-1">
                      <span>{m.sender_avatar}</span>
                      <span className="font-semibold">
                        {mine ? "You" : m.sender_name}
                      </span>
                      {m.sender_role === "PARENT" && !mine && (
                        <span className="text-[10px] bg-amber-400/20 text-amber-300 px-1.5 rounded-full">
                          Parent
                        </span>
                      )}
                    </div>
                  )}
                  <div
                    data-msg-bubble={m.id}
                    onPointerDown={(e) => {
                      if (e.button === 0 || e.pointerType !== "mouse") {
                        startHoldTimer(m.id, e.clientX, e.clientY);
                      }
                    }}
                    onPointerMove={(e) => {
                      if (!holdStartRef.current) return;
                      if (
                        Math.hypot(
                          e.clientX - holdStartRef.current.x,
                          e.clientY - holdStartRef.current.y
                        ) > 10
                      ) {
                        cancelHoldTimer();
                      }
                    }}
                    onPointerUp={cancelHoldTimer}
                    onPointerCancel={cancelHoldTimer}
                    onPointerLeave={cancelHoldTimer}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      cancelHoldTimer();
                      playSound("tap");
                      setOpenPickerForId(m.id);
                    }}
                    className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-2 text-sm shadow-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere] select-none touch-manipulation [-webkit-touch-callout:none] ${
                      mine
                        ? `bg-indigo-600 text-white ${
                            isGroupedTop ? "rounded-tr-md" : ""
                          } ${isGroupedBottom ? "rounded-br-md" : "rounded-br-sm"}`
                        : `bg-slate-800/90 border border-white/10 text-slate-100 ${
                            isGroupedTop ? "rounded-tl-md" : ""
                          } ${isGroupedBottom ? "rounded-bl-md" : "rounded-bl-sm"}`
                    }`}
                  >
                    {m.body?.trim() ? (
                      <div>{m.body}</div>
                    ) : msgPhotos.length === 0 ? (
                      <div className="text-xs italic opacity-75">
                        📷 Photo removed (5-day limit)
                      </div>
                    ) : null}
                    {msgPhotos.length > 0 && (
                      <PhotoAttachments
                        photos={msgPhotos}
                        label={
                          mine
                            ? "Photo from You"
                            : `Photo from ${m.sender_name}`
                        }
                        compact
                      />
                    )}
                    {m.created_at && (
                      <div
                        className={`mt-1 text-[10px] leading-none tabular-nums ${
                          mine ? "text-white/65 text-right" : "text-slate-400 text-left"
                        }`}
                      >
                        {formatShortTime(m.created_at)}
                      </div>
                    )}
                  </div>

                  {reactions.length > 0 && (
                    <div
                      className={`mt-1 flex flex-wrap items-center gap-1 ${
                        mine ? "justify-end" : "justify-start"
                      }`}
                    >
                      {reactions.map((rx) => (
                        <button
                          key={rx.emoji}
                          type="button"
                          onClick={() => handleToggleReaction(m.id, rx.emoji)}
                          title={rx.reactorNames.join(", ")}
                          className={`ui-press animate-badge-pop inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                            rx.reactedByMe
                              ? "bg-indigo-500/30 border-indigo-400/60 text-indigo-100"
                              : "bg-slate-900/80 border-white/15 text-slate-300 hover:border-white/30"
                          }`}
                        >
                          <span>{rx.emoji}</span>
                          <span>{rx.count}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {openPickerForId === m.id && (
                    <div
                      data-reaction-picker="true"
                      className="mt-1 inline-flex items-center gap-1 rounded-full bg-slate-900 border border-white/15 px-2 py-1 shadow-xl animate-pop-in"
                    >
                      {CHAT_REACTION_OPTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => handleToggleReaction(m.id, emoji)}
                          className="ui-press w-7 h-7 rounded-full hover:bg-white/10 text-sm flex items-center justify-center"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <form
          onSubmit={handleSend}
          className="p-3 border-t border-white/10 bg-slate-900/70 space-y-2"
        >
          {photos.length > 0 && (
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 w-full">
              {photos.map((src, idx) => (
                <div
                  key={`${idx}-${src.slice(0, 20)}`}
                  className="relative w-14 h-14 rounded-xl overflow-hidden border border-white/15 bg-slate-950"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={src}
                    alt={`Chat attachment ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      playSound("modalClose");
                      setPhotos((prev) => prev.filter((_, i) => i !== idx));
                    }}
                    aria-label={`Remove chat photo ${idx + 1}`}
                    className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-slate-950/90 hover:bg-rose-500 text-white flex items-center justify-center"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 w-full">
            {photos.length < 2 && (
              <>
                {isPhone && (
                  <label
                    title="Take photo"
                    aria-label="Take chat photo"
                    className="ui-press min-h-[44px] min-w-[44px] rounded-2xl bg-slate-950 border border-white/15 hover:border-amber-400/50 text-amber-300 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Camera className="w-4 h-4" />
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={compressingPhotos || sending}
                      onChange={handleSelectPhotos}
                      className="sr-only"
                    />
                  </label>
                )}
                <label
                  title="Attach photo"
                  aria-label="Attach chat photo"
                  className="ui-press min-h-[44px] min-w-[44px] rounded-2xl bg-slate-950 border border-white/15 hover:border-indigo-400/50 text-indigo-300 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <ImagePlus className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={compressingPhotos || sending}
                    onChange={handleSelectPhotos}
                    className="sr-only"
                  />
                </label>
              </>
            )}

            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                channelType === "GROUP"
                  ? "Message the whole family..."
                  : `Message ${activePeer?.name || ""}...`
              }
              maxLength={1000}
              className="flex-1 min-w-0 rounded-2xl bg-slate-950 border border-white/15 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={
                sending || compressingPhotos || (!draft.trim() && photos.length === 0)
              }
              aria-label="Send message"
              className="ui-press min-h-[44px] min-w-[44px] px-4 py-2.5 rounded-2xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white text-sm font-bold flex items-center justify-center gap-1.5 shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className={isPhone ? "sr-only" : "hidden sm:inline"}>
                Send
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function PeerButton({
  peer,
  active,
  unreadCount = 0,
  onClick,
}: {
  peer: PublicProfile;
  active: boolean;
  unreadCount?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-2xl text-sm font-semibold transition ${
        active
          ? "bg-indigo-500 text-white shadow-md shadow-indigo-500/20"
          : "text-slate-300 hover:bg-white/5"
      }`}
    >
      <span className="text-lg shrink-0">{peer.avatar_emoji}</span>
      <span className="truncate flex-1 text-left">{peer.name}</span>
      {unreadCount > 0 && (
        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold inline-flex items-center justify-center shrink-0">
          {unreadCount}
        </span>
      )}
    </button>
  );
}
