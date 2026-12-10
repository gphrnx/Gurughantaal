"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ProductType } from "@/lib/types";

export type CartItem = {
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  hindiName: string;
  variantLabel: string;
  image: string;
  unitPricePaise: number;
  mrpPaise: number;
  taxRateBps: number;
  maxQuantity: number;
  quantity: number;
  productType: ProductType;
};

type CartStore = {
  items: CartItem[];
  hasHydrated: boolean;
  addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => { ok: boolean; message: string };
  removeItem: (variantId: string) => void;
  setQuantity: (variantId: string, quantity: number) => void;
  syncItems: (
    updates: Array<{ variantId: string; unitPricePaise: number; mrpPaise: number; maxQuantity: number }>,
  ) => void;
  clear: () => void;
  replaceItems: (items: CartItem[]) => void;
  setHasHydrated: (value: boolean) => void;
};

export const useCartStore = create<CartStore>()(
  persist(
    (set, get) => ({
      items: [],
      hasHydrated: false,
      addItem: (incoming, quantity = 1) => {
        if (incoming.unitPricePaise <= 0 || incoming.maxQuantity <= 0) {
          return { ok: false, message: "This product is not currently available to purchase." };
        }
        const existing = get().items.find((item) => item.variantId === incoming.variantId);
        if (existing) {
          const nextQuantity = Math.min(existing.maxQuantity, existing.quantity + quantity);
          if (nextQuantity === existing.quantity) {
            return { ok: false, message: "You already have the available quantity in your cart." };
          }
          set({
            items: get().items.map((item) =>
              item.variantId === incoming.variantId ? { ...item, quantity: nextQuantity } : item,
            ),
          });
          return { ok: true, message: "Quantity updated in your cart." };
        }
        set({
          items: [...get().items, { ...incoming, quantity: Math.min(quantity, incoming.maxQuantity) }],
        });
        return { ok: true, message: "Added to your cart." };
      },
      removeItem: (variantId) =>
        set({ items: get().items.filter((item) => item.variantId !== variantId) }),
      setQuantity: (variantId, quantity) => {
        if (quantity <= 0) {
          set({ items: get().items.filter((item) => item.variantId !== variantId) });
          return;
        }
        set({
          items: get().items.map((item) =>
            item.variantId === variantId
              ? { ...item, quantity: Math.min(quantity, item.maxQuantity) }
              : item,
          ),
        });
      },
      clear: () => set({ items: [] }),
      syncItems: (updates) => {
        if (updates.length === 0) return;
        const map = new Map(updates.map((u) => [u.variantId, u]));
        set({
          items: get().items.map((item) => {
            const next = map.get(item.variantId);
            if (!next) return item;
            return {
              ...item,
              unitPricePaise: next.unitPricePaise > 0 ? next.unitPricePaise : item.unitPricePaise,
              mrpPaise: next.mrpPaise >= 0 ? next.mrpPaise : item.mrpPaise,
              maxQuantity: next.maxQuantity,
            };
          }),
        });
      },
      replaceItems: (items) => set({ items }),
      setHasHydrated: (value) => set({ hasHydrated: value }),
    }),
    {
      name: "vasudhaiva-cart-v1",
      partialize: (state) => ({ items: state.items }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);

export const selectCartCount = (state: CartStore) =>
  state.items.reduce((count, item) => count + item.quantity, 0);
