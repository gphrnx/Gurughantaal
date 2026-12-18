"use client";

import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { useUIStore } from "@/store/ui-store";

export function ToastRegion() {
  const toasts = useUIStore((state) => state.toasts);
  const dismiss = useUIStore((state) => state.dismissToast);

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-5 left-1/2 z-[120] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="pointer-events-auto flex items-center gap-3 rounded-lg border border-theme-border/40 bg-theme-surface-dark px-4 py-3 text-sm text-theme-header-text shadow-xl"
        >
          {toast.tone === "success" ? (
            <CheckCircle2 size={18} className="shrink-0 text-[#e7b65a]" />
          ) : toast.tone === "error" ? (
            <XCircle size={18} className="shrink-0 text-[#e9948d]" />
          ) : (
            <Info size={18} className="shrink-0 text-[#e7b65a]" />
          )}
          <p className="flex-1">{toast.message}</p>
          <button
            type="button"
            onClick={() => dismiss(toast.id)}
            aria-label="Dismiss notification"
            className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/10"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
