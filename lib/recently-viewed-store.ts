"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getSafeStorage } from "./safe-storage";
import type { Category } from "./types";

export type RecentItem = {
  slug: string;
  title: string;
  category: Category;
  image: string | null;
  price: number;
  compareAt: number;
};

const MAX_ITEMS = 12;

type RecentState = {
  items: RecentItem[];
  add: (item: RecentItem) => void;
};

export const useRecentlyViewedStore = create<RecentState>()(
  persist(
    (set) => ({
      items: [],
      // Most-recent first, de-duplicated by slug, capped.
      add: (item) => set((s) => ({ items: [item, ...s.items.filter((i) => i.slug !== item.slug)].slice(0, MAX_ITEMS) })),
    }),
    {
      name: "across-recent-v1",
      storage: createJSONStorage(getSafeStorage),
      partialize: (s) => ({ items: s.items }),
      skipHydration: true, // rehydrated after mount by <RecentlyViewed/> (avoids SSR mismatch)
    },
  ),
);
