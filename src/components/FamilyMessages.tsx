"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Home, MessageCircle, Send } from "lucide-react";
import { useDeviceProfile } from "@/lib/device";
import { playSound } from "@/lib/sounds";
import type { PublicProfile, UnreadMessageSummary } from "@/db/types";
import type { ThreadMessage } from "@/lib/client-types";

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
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const onUnreadChangeRef = useRef(onUnreadChange);

  useEffect(() => {
    onUnreadChangeRef.current = onUnreadChange;
  }, [onUnreadChange]);

  const fetchThread = useCallback(async () => {
    try {
      const qs =
        channelType === "GROUP"
          ? "channel=GROUP"
          : `channel=DIRECT&peerId=${selectedPeerId}`;
      const res = await fetch(`/api/messages?${qs}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Could not load messages");
        return;
      }
      setMessages((json.messages || []) as ThreadMessage[]);
      if (json.unread && onUnreadChangeRef.current) {
        onUnreadChangeRef.current(json.unread as UnreadMessageSummary);
      }
      setError(null);
    } catch {
      setError("Network error loading messages");
    } finally {
      setLoading(false);
    }
  }, [channelType, selectedPeerId]);

  useEffect(() => {
    if (channelType === "DIRECT" && !selectedPeerId) return;
    let active = true;
    const qs =
      channelType === "GROUP"
        ? "channel=GROUP"
        : `channel=DIRECT&peerId=${selectedPeerId}`;

    const runFetch = () =>
      fetch(`/api/messages?${qs}`, { cache: "no-store" })
        .then(async (res) => {
          const json = await res.json();
          if (!active) return;
          if (!res.ok) {
            setError(json.error || "Could not load messages");
            return;
          }
          setMessages((json.messages || []) as ThreadMessage[]);
          if (json.unread && onUnreadChangeRef.current) {
            onUnreadChangeRef.current(json.unread as UnreadMessageSummary);
          }
          setError(null);
        })
        .catch(() => {
          if (active) setError("Network error loading messages");
        })
        .finally(() => {
          if (active) setLoading(false);
        });

    void runFetch();
    const timer = setInterval(() => {
      void runFetch();
    }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [channelType, selectedPeerId]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, channelType, selectedPeerId]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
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
      className={`bg-slate-900/75 backdrop-blur-xl rounded-3xl border border-white/10 shadow-2xl overflow-hidden grid grid-cols-1 ${
        isPhone ? "" : "md:grid-cols-12"
      }`}
    >
      {/* Compact horizontal channel strip on phone, vertical sidebar on laptop */}
      <aside
        className={`${
          isPhone
            ? "border-b border-white/10 p-3"
            : "md:col-span-4 lg:col-span-3 border-b md:border-b-0 md:border-r border-white/10 p-3 sm:p-3.5 space-y-3 md:space-y-4"
        } bg-slate-950/50`}
      >
        <div
          className={`flex gap-2 overflow-x-auto no-scrollbar ${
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
          isPhone ? "h-[54dvh] min-h-[300px]" : "md:col-span-8 lg:col-span-9 h-[380px] sm:h-[480px]"
        } flex flex-col`}
      >
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 bg-slate-900/60">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl">
              {channelType === "GROUP" ? "🏠" : activePeer?.avatar_emoji || "💬"}
            </span>
            <div>
              <div className="font-bold text-slate-100 text-sm">
                {channelType === "GROUP"
                  ? "Family Group Chat"
                  : `Direct Chat with ${activePeer?.name ?? ""}`}
              </div>
              <div className="text-[11px] text-slate-400">
                {channelType === "GROUP"
                  ? "Everyone in the household can see & reply here"
                  : activePeer?.role === "PARENT"
                    ? "Private 1-on-1 message"
                    : "Private chat with child"}
              </div>
            </div>
          </div>
          <MessageCircle className="w-4 h-4 text-slate-400" />
        </div>

        {error && (
          <div className="mx-4 mt-3 rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div
          ref={listRef}
          className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-950/30"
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
            messages.map((m) => {
              const mine = m.sender_id === currentProfile.id;
              return (
                <div
                  key={m.id}
                  className={`flex flex-col animate-pop-in ${
                    mine ? "items-end" : "items-start"
                  }`}
                >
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
                  <div
                    className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-4 py-2.5 text-sm shadow-sm whitespace-pre-wrap break-words ${
                      mine
                        ? "bg-indigo-600 text-white rounded-br-sm"
                        : "bg-slate-800/90 border border-white/10 text-slate-100 rounded-bl-sm"
                    }`}
                  >
                    {m.body}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <form
          onSubmit={handleSend}
          className="p-3 border-t border-white/10 bg-slate-900/70 flex items-center gap-2"
        >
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
            className="flex-1 rounded-2xl bg-slate-950 border border-white/15 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-400 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            aria-label="Send message"
            className="min-h-[44px] min-w-[44px] px-4 py-2.5 rounded-2xl bg-indigo-500 hover:bg-indigo-400 disabled:opacity-40 text-white text-sm font-bold flex items-center justify-center gap-1.5 transition shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className={isPhone ? "sr-only" : "hidden sm:inline"}>Send</span>
          </button>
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
