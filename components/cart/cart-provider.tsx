"use client";

import { useEffect } from "react";
import { useCartStore } from "@/lib/cart-store";
import type { BundleRuleDTO } from "@/lib/types";
import { CartDrawer } from "./cart-drawer";

/**
 * Mount once in app/(store)/layout.tsx:
 *   const rules = await getActiveBundleRules();   // server, from lib/inventory.ts
 *   <CartProvider bundleRules={rules} />
 *
 * Rehydrates the persisted bag after mount (the store uses skipHydration so the
 * server and first client render match) and feeds in the live bundle rules.
 */
export function CartProvider({ bundleRules }: { bundleRules: BundleRuleDTO[] }) {
  useEffect(() => {
    void useCartStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    useCartStore.getState().setBundleRules(bundleRules);
  }, [bundleRules]);

  return <CartDrawer />;
}
