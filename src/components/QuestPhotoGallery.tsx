"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Images,
  MessageSquareText,
  XCircle,
} from "lucide-react";
import Modal from "@/components/Modal";
import type { PhotoGalleryItem, PhotoGalleryResponse, QuestLogStatus } from "@/db/types";
import { formatCompletedDateTime } from "@/lib/client-types";
import { playSound } from "@/lib/sounds";

type GalleryStatusFilter = "CREDITED" | "ALL" | "PENDING_APPROVAL" | "REJECTED";

const STATUS_PILLS: { value: GalleryStatusFilter; label: string }[] = [
  { value: "CREDITED", label: "Approved" },
  { value: "ALL", label: "All" },
  { value: "PENDING_APPROVAL", label: "Pending" },
  { value: "REJECTED", label: "Rejected" },
];

const PAGE_SIZE = 18;

function statusBadge(status: QuestLogStatus) {
  if (status === "CREDITED") {
    return {
      label: "Approved",
      cls: "bg-emerald-500/20 text-emerald-200 border-emerald-400/35",
      Icon: CheckCircle2,
    };
  }
  if (status === "PENDING_APPROVAL") {
    return {
      label: "Pending",
      cls: "bg-amber-500/20 text-amber-200 border-amber-400/35",
      Icon: Clock,
    };
  }
  return {
    label: status === "REVOKED" ? "Revoked" : "Rejected",
    cls: "bg-rose-500/20 text-rose-200 border-rose-400/35",
    Icon: XCircle,
  };
}

interface QuestPhotoGalleryProps {
  kidFilter: number | "ALL";
  showKidNames?: boolean;
  timezone?: string;
}

export default function QuestPhotoGallery({
  kidFilter,
  showKidNames = false,
  timezone,
}: QuestPhotoGalleryProps) {
  const [statusFilter, setStatusFilter] =
    useState<GalleryStatusFilter>("CREDITED");
  const [questFilter, setQuestFilter] = useState<string>("ALL");
  const [items, setItems] = useState<PhotoGalleryItem[]>([]);
  const [quests, setQuests] = useState<{ id: number; title: string; icon: string }[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<{
    item: PhotoGalleryItem;
    photoIdx: number;
  } | null>(null);

  const fetchGallery = useCallback(
    async (offset: number, append: boolean, signal?: AbortSignal) => {
      try {
        if (append) setLoadingMore(true);
        else setLoading(true);
        setError(null);

        const qs = new URLSearchParams({
          kidId: kidFilter === "ALL" ? "ALL" : String(kidFilter),
          questId: questFilter,
          status: statusFilter,
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });
        const res = await fetch(`/api/photo-gallery?${qs.toString()}`, {
          cache: "no-store",
          signal,
        });
        if (signal?.aborted) return;
        if (!res.ok) {
          throw new Error("Could not load photo gallery");
        }
        const json = (await res.json()) as PhotoGalleryResponse;
        if (signal?.aborted) return;
        setItems((prev) => (append ? [...prev, ...json.items] : json.items));
        setTotal(json.total);
        setHasMore(json.hasMore);
        setQuests(json.quests);
      } catch (err) {
        if (signal?.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load photos");
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [kidFilter, questFilter, statusFilter]
  );

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const qs = new URLSearchParams({
      kidId: kidFilter === "ALL" ? "ALL" : String(kidFilter),
      questId: questFilter,
      status: statusFilter,
      limit: String(PAGE_SIZE),
      offset: "0",
    });
    fetch(`/api/photo-gallery?${qs.toString()}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error("Could not load photo gallery");
        return res.json() as Promise<PhotoGalleryResponse>;
      })
      .then((json) => {
        if (cancelled) return;
        setItems(json.items);
        setTotal(json.total);
        setHasMore(json.hasMore);
        setQuests(json.quests);
        setError(null);
      })
      .catch((err) => {
        if (cancelled || controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load photos");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [kidFilter, questFilter, statusFilter]);

  const handleLoadMore = useCallback(async () => {
    await fetchGallery(items.length, true);
  }, [fetchGallery, items.length]);

  const activeBadge = active ? statusBadge(active.item.status) : null;

  return (
    <div className="space-y-3">
      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Filter gallery by status"
          className="inline-flex flex-wrap items-center gap-1 bg-slate-950/80 border border-white/10 rounded-xl p-0.5"
        >
          {STATUS_PILLS.map((pill) => (
            <button
              key={pill.value}
              type="button"
              onClick={() => {
                playSound("tap");
                setLoading(true);
                setStatusFilter(pill.value);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap ${
                statusFilter === pill.value
                  ? "bg-indigo-500 text-white shadow-xs"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 min-w-0">
          {quests.length > 0 && (
            <select
              aria-label="Filter gallery by quest"
              value={questFilter}
              onChange={(e) => {
                playSound("tap");
                setLoading(true);
                setQuestFilter(e.target.value);
              }}
              className="rounded-xl bg-slate-950/90 border border-white/15 px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold text-white max-w-[190px] focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">All Quests</option>
              {quests.map((q) => (
                <option key={q.id} value={String(q.id)}>
                  {q.icon} {q.title}
                </option>
              ))}
            </select>
          )}
          <span className="text-[11px] font-semibold text-slate-400 tabular-nums shrink-0">
            {total} {total === 1 ? "log" : "logs"}
          </span>
        </div>
      </div>

      <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
        <Clock className="w-3 h-3 text-slate-500 shrink-0" />
        <span>Showing photos from the last 5 days — older photos are automatically deleted.</span>
      </p>

      {/* Content */}
      {error ? (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-400/30 p-5 text-center text-xs text-rose-200">
          {error}
        </div>
      ) : loading ? (
        <div className="rounded-2xl bg-slate-950/65 border border-white/10 p-8 text-center text-xs text-slate-400">
          Loading check-in photos...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl bg-slate-950/65 border border-white/10 p-8 text-center space-y-1.5">
          <Images className="w-7 h-7 text-slate-500 mx-auto" />
          <div className="text-sm font-bold text-slate-200">
            No {statusFilter === "CREDITED" ? "approved " : ""}check-in photos yet
          </div>
          <p className="text-xs text-slate-400">
            {statusFilter === "CREDITED"
              ? "Switch status to All or complete a photo check-in quest to see shots here."
              : "Photo check-in quests submitted by kids will appear here."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {items.map((item) => {
              const badge = statusBadge(item.status);
              const thumb = item.photos[0];
              return (
                <button
                  key={item.log_id}
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    setActive({ item, photoIdx: 0 });
                  }}
                  className="ui-press group relative aspect-square rounded-2xl overflow-hidden border border-white/10 bg-slate-950 hover:border-indigo-400/60 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={thumb}
                    alt={`${item.quest_title} check-in`}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                  />

                  {/* Top badges */}
                  <div className="absolute top-1.5 inset-x-1.5 flex items-center justify-between gap-1 pointer-events-none">
                    <span
                      className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded-full border backdrop-blur-xs ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    {item.photos.length > 1 && (
                      <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold px-1.5 py-0.5 rounded-full bg-slate-950/80 text-white border border-white/15 tabular-nums">
                        <Camera className="w-2.5 h-2.5" />
                        {item.photos.length}
                      </span>
                    )}
                  </div>

                  {/* Bottom gradient metadata */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/95 via-slate-950/70 to-transparent p-2 pt-6">
                    <div className="text-[11px] font-bold text-white truncate flex items-center gap-1">
                      <span className="shrink-0">{item.quest_icon}</span>
                      <span className="truncate">{item.quest_title}</span>
                    </div>
                    <div className="text-[9.5px] text-slate-300 flex items-center justify-between gap-1 mt-0.5 truncate">
                      <span className="truncate">
                        {showKidNames ? `${item.kid_avatar} ${item.kid_name} · ` : ""}
                        {formatCompletedDateTime(item.completed_at, timezone).split(",")[0]}
                      </span>
                      {item.status === "CREDITED" && item.credits_awarded > 0 && (
                        <span className="text-amber-300 font-bold shrink-0 tabular-nums">
                          +{item.credits_awarded}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {hasMore && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => {
                  playSound("tap");
                  void handleLoadMore();
                }}
                className="px-4 py-2 rounded-xl border border-white/15 bg-slate-950/80 hover:bg-white/5 disabled:opacity-50 text-xs font-bold text-slate-200 transition"
              >
                {loadingMore ? "Loading..." : `Load More (${total - items.length} left)`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Lightbox Modal */}
      <Modal
        open={active !== null}
        onClose={() => setActive(null)}
        maxWidthClass="max-w-2xl"
        title={
          active ? (
            <span className="inline-flex items-center gap-2 truncate">
              <span>{active.item.quest_icon}</span>
              <span className="truncate">{active.item.quest_title}</span>
            </span>
          ) : (
            "Check-In Photo"
          )
        }
      >
        {active && activeBadge && (
          <div className="space-y-3">
            <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-slate-950 flex items-center justify-center max-h-[62vh]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={active.item.photos[active.photoIdx]}
                alt={`${active.item.quest_title} photo ${active.photoIdx + 1}`}
                className="w-full max-h-[62vh] object-contain"
              />
              {active.item.photos.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() => {
                      playSound("tap");
                      setActive({
                        item: active.item,
                        photoIdx:
                          (active.photoIdx - 1 + active.item.photos.length) %
                          active.item.photos.length,
                      });
                    }}
                    className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-white/20 flex items-center justify-center text-white"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() => {
                      playSound("tap");
                      setActive({
                        item: active.item,
                        photoIdx: (active.photoIdx + 1) % active.item.photos.length,
                      });
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-950/80 hover:bg-slate-900 border border-white/20 flex items-center justify-center text-white"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                  <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-slate-950/85 border border-white/15 text-[11px] font-bold text-white tabular-nums">
                    {active.photoIdx + 1} / {active.item.photos.length}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold border ${activeBadge.cls}`}
                >
                  <activeBadge.Icon className="w-3 h-3" />
                  {activeBadge.label}
                </span>
                <span className="text-slate-300 font-semibold">
                  {active.item.kid_avatar} {active.item.kid_name}
                </span>
                {active.item.status === "CREDITED" && active.item.credits_awarded > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/30 text-amber-300 font-bold tabular-nums">
                    +{active.item.credits_awarded} cr
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-400 inline-flex items-center gap-1 tabular-nums">
                <Clock className="w-3 h-3" />
                {formatCompletedDateTime(active.item.completed_at, timezone)}
              </span>
            </div>

            {(active.item.note || active.item.parent_note) && (
              <div className="space-y-1.5 text-xs">
                {active.item.note && (
                  <div className="rounded-xl bg-slate-950/75 border border-white/10 px-3 py-2 text-slate-200 flex items-start gap-2">
                    <MessageSquareText className="w-3.5 h-3.5 text-indigo-300 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-slate-300">Note:</strong>{" "}
                      {active.item.note}
                    </span>
                  </div>
                )}
                {active.item.parent_note && (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-400/25 px-3 py-2 text-rose-100">
                    <strong>Parent note:</strong> {active.item.parent_note}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setActive(null)}
              className="w-full py-2.5 rounded-xl border border-white/15 bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white transition"
            >
              Close
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}
