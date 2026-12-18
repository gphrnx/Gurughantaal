"use client";

import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { X } from "lucide-react";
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
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [open]);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    const dialog = dialogRef.current;
    if (!dialog || event.target !== dialog || event.detail === 0) return;
    const rect = dialog.getBoundingClientRect();
    const clickedOutside =
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom;
    if (clickedOutside) {
      onClose();
    }
  }

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={handleBackdropClick}
      className={cn(
        "overlay-dialog fixed z-[100] bg-theme-card-elevated p-0 text-theme-body-surface shadow-2xl overscroll-contain",
        position === "right" &&
          "inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-[min(94vw,440px)] max-w-none border-0 animate-[slideInRight_260ms_cubic-bezier(.22,1,.36,1)]",
        position === "left" &&
          "inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-[min(90vw,400px)] max-w-none border-0 animate-[slideInLeft_260ms_cubic-bezier(.22,1,.36,1)]",
        position === "center" &&
          "m-auto w-[min(92vw,680px)] max-w-none rounded-2xl border border-theme-border/50 animate-[fadeScale_180ms_ease-out]",
        widthClass,
      )}
    >
      {!hideClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${title.toLowerCase()}`}
          className="absolute right-3 top-3 z-10 grid h-11 w-11 touch-manipulation place-items-center rounded-full border border-theme-border/40 bg-theme-card-elevated text-theme-heading-surface transition hover:border-theme-border hover:bg-theme-card-subtle"
        >
          <X size={18} />
        </button>
      )}
      {children}
    </dialog>
  );
}
