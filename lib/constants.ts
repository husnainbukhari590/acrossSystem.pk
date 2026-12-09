import type { Category } from "./types";

export const SIZES = {
  MEN: ["S", "M", "L", "XL", "XXL"],
  BABIES: ["0-6M", "6-12M", "1-2Y", "2-4Y", "4-6Y"],
} as const satisfies Record<Category, readonly string[]>;

/** Display order for any size label, regardless of category. */
export const SIZE_ORDER: readonly string[] = [...SIZES.MEN, ...SIZES.BABIES];

export function isValidSize(category: Category, size: string): boolean {
  return (SIZES[category] as readonly string[]).includes(size);
}

export const SIZE_GUIDE_TYPES = ["MEN_TOPS", "MEN_BOTTOMS", "BABY_WEAR"] as const;

/** Orders at/above this (after discounts) ship free. */
export const FREE_SHIPPING_THRESHOLD = 3000;
/** Flat fee below the threshold. */
export const SHIPPING_FEE = 250;

export const CURRENCY_LABEL = "Rs.";

export const SITE_NAME = "Across Factory Outlet";
export const SITE_TAGLINE = "Factory-direct Men's & Babies' wear";

export const NAV_LINKS = [
  { href: "/new-arrivals", label: "New Arrivals" },
  { href: "/men", label: "Men" },
  { href: "/babies", label: "Babies" },
  { href: "/bundle-deals", label: "Bundle Deals" },
  { href: "/track-order", label: "Track Order" },
] as const;

export const CATEGORY_LABEL: Record<Category, string> = { MEN: "Men", BABIES: "Babies" };

export const ORDER_FLOW = ["PENDING", "CONFIRMED", "PACKED", "DISPATCHED", "DELIVERED"] as const;
export const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING: "Order placed",
  CONFIRMED: "Confirmed",
  PACKED: "Packed",
  DISPATCHED: "Dispatched",
  DELIVERED: "Delivered",
  RTO: "Returned to origin",
};
export const PAYMENT_METHOD_LABEL: Record<string, string> = { COD: "Cash on Delivery", ONLINE: "Online payment" };
export const PAYMENT_STATUS_LABEL: Record<string, string> = { PENDING: "Pending", PAID: "Paid", FAILED: "Failed", REFUNDED: "Refunded" };
