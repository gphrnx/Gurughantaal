"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useHydrated } from "@/hooks/use-hydrated";
import { cn } from "@/lib/utils";

type PanelPosition = "left" | "right" | "center";

export function OverlayPanel({
  open,
  onClose,
  title,
  children,
  position = "right",
  widthClass = "max-w-md",
  hideClose = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  position?: PanelPosition;
  widthClass?: string;
  hideClose?: boolean;
}) {
  const mounted = useHydrated();
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement as HTMLElement;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      const target = panelRef.current?.querySelector<HTMLElement>(
        "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])",
      );
      target?.focus();
    }, 40);

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          "button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])",
        ),
      ).filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = originalOverflow;
      document.removeEventListener("keydown", onKeyDown);
      previouslyFocused.current?.focus();
    };
  }, [open, onClose]);

  if (!mounted || !open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100]">
      <button
        type="button"
        className="absolute inset-0 h-full w-full cursor-default bg-[#020912]/72 backdrop-blur-[3px]"
        aria-label="Close panel"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "absolute bg-[#fbf3e2] text-[#1b2430] shadow-2xl overscroll-contain",
          position === "right" &&
            "inset-y-0 right-0 w-[min(94vw,440px)] animate-[slideInRight_260ms_cubic-bezier(.22,1,.36,1)]",
          position === "left" &&
            "inset-y-0 left-0 w-[min(90vw,400px)] animate-[slideInLeft_260ms_cubic-bezier(.22,1,.36,1)]",
          position === "center" &&
            "left-1/2 top-1/2 w-[min(92vw,680px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[#c99a42]/50 animate-[fadeScale_180ms_ease-out]",
          widthClass,
        )}
      >
        {!hideClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title.toLowerCase()}`}
            className="absolute right-3 top-3 z-10 grid h-11 w-11 touch-manipulation place-items-center rounded-full border border-[#c99a42]/40 bg-[#fff9ec] text-[#061322] transition hover:border-[#c99a42] hover:bg-white"
          >
            <X size={18} />
          </button>
        )}
        {children}
      </div>
      <style>{`
        @keyframes slideInRight { from { transform: translateX(100%); } to { transform: translateX(0); } }
        @keyframes slideInLeft { from { transform: translateX(-100%); } to { transform: translateX(0); } }
        @keyframes fadeScale { from { opacity: 0; transform: translate(-50%, -48%) scale(.98); } to { opacity: 1; transform: translate(-50%, -50%) scale(1); } }
      `}</style>
    </div>,
    document.body,
  );
}
