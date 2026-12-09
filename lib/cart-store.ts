"use client";

import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { getSafeStorage } from "./safe-storage";
import { computeTotals, type CartTotals } from "./pricing";
import type { BundleRuleDTO, Category } from "./types";

/**
 * Display snapshot of a bag line. Prices here are for UX only — the server
 * re-prices every line from the database at checkout (see lib/inventory.ts).
 */
export type CartItem = {
  variantId: string;
  productId: string;
  slug: string;
  title: string;
  category: Category;
  colorName: string;
  size: string;
  image: string | null; // Cloudinary public ID / URL
  unitPrice: number; // effective price at time of adding
  compareAtPrice: number; // base price, for strike-through
  qty: number;
  maxQty: number; // stock at time of adding; caps the stepper
};

type CartState = {
  items: CartItem[];
  isOpen: boolean;
  bundleRules: BundleRuleDTO[];
  addItem: (item: Omit<CartItem, "qty">, qty?: number) => void;
  setQty: (variantId: string, qty: number) => void;
  removeItem: (variantId: string) => void;
  clear: () => void;
  openCart: () => void;
  closeCart: () => void;
  setBundleRules: (rules: BundleRuleDTO[]) => void;
};

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      isOpen: false,
      bundleRules: [],

      addItem: (item, qty = 1) =>
        set((s) => {
          const existing = s.items.find((i) => i.variantId === item.variantId);
          if (!existing) {
            return { items: [...s.items, { ...item, qty: Math.min(qty, item.maxQty) }], isOpen: true };
          }
          return {
            isOpen: true,
            items: s.items.map((i) =>
              i.variantId === item.variantId
                ? // refresh price/stock snapshot, keep quantity within stock
                  { ...i, ...item, qty: Math.min(i.qty + qty, item.maxQty) }
                : i,
            ),
          };
        }),

      setQty: (variantId, qty) =>
        set((s) => ({
          items: s.items
            .map((i) => (i.variantId === variantId ? { ...i, qty: Math.min(qty, i.maxQty) } : i))
            .filter((i) => i.qty > 0),
        })),

      removeItem: (variantId) => set((s) => ({ items: s.items.filter((i) => i.variantId !== variantId) })),
      clear: () => set({ items: [] }),
      openCart: () => set({ isOpen: true }),
      closeCart: () => set({ isOpen: false }),
      setBundleRules: (bundleRules) => set({ bundleRules }),
    }),
    {
      name: "across-cart-v1",
      storage: createJSONStorage(getSafeStorage),
      // Only the bag persists; drawer state and server-provided rules are transient.
      partialize: (s) => ({ items: s.items }),
      // Hydrated manually in <CartProvider> after mount to avoid SSR/CSR markup mismatch.
      skipHydration: true,
    },
  ),
);

/** Derived totals (bundle discount, shipping progress). Recomputes only when inputs change. */
export function useCartTotals(): CartTotals {
  const items = useCartStore((s) => s.items);
  const rules = useCartStore((s) => s.bundleRules);
  return useMemo(
    () => computeTotals(items.map((i) => ({ category: i.category, unitPrice: i.unitPrice, qty: i.qty })), rules),
    [items, rules],
  );
}

/** True once the persisted bag has been loaded from localStorage (false during SSR / first paint). */
export function useCartHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const unsubscribe = useCartStore.persist.onFinishHydration(() => setHydrated(true));
    if (useCartStore.persist.hasHydrated()) setHydrated(true);
    return unsubscribe;
  }, []);
  return hydrated;
}
