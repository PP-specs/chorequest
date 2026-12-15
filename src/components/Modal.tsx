"use client";

import React, { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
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
  const isClient = useIsClient();
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        playSound("modalClose");
      }
      return;
    }

    wasOpenRef.current = true;
    playSound("modalOpen");
    const scrollY = window.scrollY;
    const body = document.body;
    const html = document.documentElement;
    const prev = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
    };

    // Freeze underlying scroll position so iOS Safari cannot jump to bottom
    // when opening a photo preview or focusing a PIN input inside the modal.
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = "0";
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onCloseRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      body.style.position = prev.position;
      body.style.top = prev.top;
      body.style.left = prev.left;
      body.style.right = prev.right;
      body.style.width = prev.width;
      body.style.overflow = prev.overflow;
      const prevScrollBehavior = html.style.scrollBehavior;
      html.style.scrollBehavior = "auto";
      window.scrollTo(0, scrollY);
      html.style.scrollBehavior = prevScrollBehavior;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!open || !isClient) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
      className={`fixed inset-0 z-50 bg-black/80 animate-fade-in ${
        isPhone ? "" : "backdrop-blur-sm"
      } flex items-center justify-center p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] overscroll-contain`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`bg-slate-900 border border-white/15 w-full shadow-2xl space-y-4 overflow-y-auto overscroll-contain animate-pop-in ${
          isPhone
            ? "rounded-3xl max-w-md px-4 py-4 max-h-[82dvh]"
            : `rounded-3xl ${maxWidthClass} p-5 sm:p-6 max-h-[88dvh]`
        }`}
      >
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
    </div>,
    document.body
  );
}
