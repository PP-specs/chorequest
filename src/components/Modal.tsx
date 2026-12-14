"use client";

import React, { useEffect, useId } from "react";
import { X } from "lucide-react";
import { useDeviceProfile } from "@/lib/device";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export default function Modal({
  open,
  onClose,
  title,
  maxWidthClass = "max-w-md",
  children,
}: ModalProps) {
  const titleId = useId();
  const { isPhone } = useDeviceProfile();

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
      className={`fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex justify-center ${
        isPhone ? "items-end p-0" : "items-center p-4"
      }`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-slate-900 border border-white/15 w-full shadow-2xl space-y-4 animate-fade-slide-up overflow-y-auto ${
          isPhone
            ? "max-w-none rounded-t-3xl rounded-b-none px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] max-h-[90dvh]"
            : `rounded-3xl ${maxWidthClass} p-5 sm:p-6 max-h-[90dvh]`
        }`}
      >
        {isPhone && (
          <div className="flex justify-center pb-0.5" aria-hidden="true">
            <span className="w-10 h-1 rounded-full bg-white/20" />
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <h3
            id={titleId}
            className="text-base sm:text-lg font-bold text-white flex items-center gap-2 min-w-0"
          >
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
