"use client";

import { create } from "zustand";

type Toast = { id: number; message: string; tone: "success" | "error" | "info" };

type UIStore = {
  cartOpen: boolean;
  searchOpen: boolean;
  mobileNavOpen: boolean;
  toasts: Toast[];
  openCart: () => void;
  closeCart: () => void;
  openSearch: () => void;
  closeSearch: () => void;
  setMobileNavOpen: (open: boolean) => void;
  toast: (message: string, tone?: Toast["tone"]) => void;
  dismissToast: (id: number) => void;
};

let toastId = 0;

export const useUIStore = create<UIStore>((set) => ({
  cartOpen: false,
  searchOpen: false,
  mobileNavOpen: false,
  toasts: [],
  openCart: () => set({ cartOpen: true, mobileNavOpen: false }),
  closeCart: () => set({ cartOpen: false }),
  openSearch: () => set({ searchOpen: true, mobileNavOpen: false }),
  closeSearch: () => set({ searchOpen: false }),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
  toast: (message, tone = "success") => {
    const id = ++toastId;
    set((state) => ({ toasts: [...state.toasts, { id, message, tone }] }));
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        set((state) => ({ toasts: state.toasts.filter((entry) => entry.id !== id) }));
      }, 4200);
    }
  },
  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((entry) => entry.id !== id) })),
}));
