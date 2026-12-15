"use client";

import React, { useState } from "react";
import { Camera } from "lucide-react";
import Modal from "@/components/Modal";
import { playSound } from "@/lib/sounds";

interface PhotoAttachmentsProps {
  photos: string[];
  label?: string;
  compact?: boolean;
}

/**
 * Renders clickable check-in photo thumbnails with an interactive full-size
 * preview modal.
 */
export default function PhotoAttachments({
  photos,
  label = "Check-in photo",
  compact = false,
}: PhotoAttachmentsProps) {
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);

  if (photos.length === 0) return null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        {photos.map((src, idx) => (
          <button
            key={`${idx}-${src.slice(0, 32)}`}
            type="button"
            onClick={() => {
              playSound("tap");
              setPreviewSrc(src);
            }}
            title={`View ${label} ${idx + 1}`}
            aria-label={`View ${label} ${idx + 1}`}
            className={`ui-press group relative overflow-hidden rounded-xl border border-white/15 bg-slate-900 hover:border-amber-400/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              compact ? "w-12 h-12" : "w-16 h-16"
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`${label} ${idx + 1}`}
              className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
            />
            <span className="pointer-events-none absolute bottom-0.5 right-0.5 rounded-md bg-slate-950/75 p-0.5 text-amber-300 opacity-85">
              <Camera className="w-2.5 h-2.5" />
            </span>
          </button>
        ))}
      </div>

      <Modal
        open={previewSrc !== null}
        onClose={() => setPreviewSrc(null)}
        title={label}
        maxWidthClass="max-w-2xl"
      >
        {previewSrc && (
          <div className="space-y-3">
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-950 flex items-center justify-center max-h-[70vh]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewSrc}
                alt={label}
                className="max-w-full max-h-[70vh] object-contain"
              />
            </div>
            <button
              type="button"
              onClick={() => setPreviewSrc(null)}
              className="w-full py-2.5 rounded-xl border border-white/15 bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white transition"
            >
              Close Preview
            </button>
          </div>
        )}
      </Modal>
    </>
  );
}
