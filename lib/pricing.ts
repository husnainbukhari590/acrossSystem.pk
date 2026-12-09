// Pure pricing logic shared by the cart (client, for display) and lib/inventory.ts
// (server, authoritative). Same function on both sides ⇒ the total the customer sees
// is the total the server charges. No I/O, no framework imports.

import { FREE_SHIPPING_THRESHOLD, SHIPPING_FEE } from "./constants";
import type { BundleRuleDTO, DiscountType, PricingLine } from "./types";

/** Variant clearance price → product sale price → base price. */
export function effectiveUnitPrice(p: {
  basePrice: number;
  salePrice?: number | null;
  priceOverride?: number | null;
}): number {
  return p.priceOverride ?? p.salePrice ?? p.basePrice;
}

/** Whole-number percent off, 0 when not discounted. */
export function discountPercent(basePrice: number, price: number): number {
  if (basePrice <= 0 || price >= basePrice) return 0;
  return Math.round(((basePrice - price) / basePrice) * 100);
}

// ───────────────────────────── Bundles ─────────────────────────────

export type AppliedBundle = { ruleId: string; name: string; times: number; saving: number };
export type BundleHint = { ruleId: string; name: string; need: number; bundlePrice: number };

export type BundleResult = {
  discount: number;
  applied: AppliedBundle[];
  /** Closest unlocked-able bundle, for the "add 1 more to save" nudge. */
  hint: BundleHint | null;
};

/**
 * Greedy, customer-favourable bundle matching.
 *  - Each unit belongs to at most one bundle.
 *  - Larger bundles are evaluated first; within a rule the most expensive eligible
 *    units are bundled first (largest saving for the customer).
 *  - A bundle is only applied if it actually saves money (never raises a price).
 */
export function computeBundleDiscount(
  lines: readonly PricingLine[],
  rules: readonly BundleRuleDTO[],
): BundleResult {
  const units = lines
    .flatMap((l) => Array.from({ length: Math.max(0, l.qty) }, () => ({ category: l.category, price: l.unitPrice })))
    .sort((a, b) => b.price - a.price);
  const consumed = new Array<boolean>(units.length).fill(false);

  const ordered = [...rules]
    .filter((r) => r.minQty > 0)
    .sort((a, b) => b.minQty - a.minQty || a.bundlePrice / a.minQty - b.bundlePrice / b.minQty);

  const applied: AppliedBundle[] = [];
  let hint: BundleHint | null = null;

  for (const rule of ordered) {
    const eligible: number[] = [];
    units.forEach((u, i) => {
      if (!consumed[i] && (rule.category === null || rule.category === u.category)) eligible.push(i);
    });

    let times = 0;
    let saving = 0;
    for (let start = 0; start + rule.minQty <= eligible.length; start += rule.minQty) {
      const group = eligible.slice(start, start + rule.minQty);
      const groupTotal = group.reduce((sum, i) => sum + units[i]!.price, 0);
      const groupSaving = groupTotal - rule.bundlePrice;
      if (groupSaving <= 0) break; // later (cheaper) groups can only save less
      group.forEach((i) => (consumed[i] = true));
      times += 1;
      saving += groupSaving;
    }
    if (times > 0) applied.push({ ruleId: rule.id, name: rule.name, times, saving });

    // Nudge: how many more units would complete another bundle of this rule?
    const leftover = eligible.filter((i) => !consumed[i]).length;
    if (leftover > 0 && leftover < rule.minQty) {
      const need = rule.minQty - leftover;
      if (!hint || need < hint.need) {
        hint = { ruleId: rule.id, name: rule.name, need, bundlePrice: rule.bundlePrice };
      }
    }
  }

  return { discount: applied.reduce((s, a) => s + a.saving, 0), applied, hint };
}

// ───────────────────────────── Coupons ─────────────────────────────

export function couponDiscount(
  coupon: { discountType: DiscountType; value: number; maxDiscount?: number | null },
  amount: number,
): number {
  const raw = coupon.discountType === "PERCENT" ? Math.floor((amount * coupon.value) / 100) : coupon.value;
  const capped = coupon.maxDiscount != null ? Math.min(raw, coupon.maxDiscount) : raw;
  return Math.max(0, Math.min(capped, amount)); // never exceed the amount being discounted
}

// ───────────────────────────── Totals ─────────────────────────────

export type CartTotals = {
  itemCount: number;
  subtotal: number;
  bundleDiscount: number;
  couponDiscount: number;
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
  freeShippingThreshold: number;
  /** Rupees still needed for free shipping (0 once unlocked). */
  amountToFreeShipping: number;
  bundle: BundleResult;
};

export function computeTotals(
  lines: readonly PricingLine[],
  rules: readonly BundleRuleDTO[],
  opts: {
    coupon?: { discountType: DiscountType; value: number; maxDiscount?: number | null } | null;
    freeShippingThreshold?: number;
    shippingFee?: number;
  } = {},
): CartTotals {
  const threshold = opts.freeShippingThreshold ?? FREE_SHIPPING_THRESHOLD;
  const flatFee = opts.shippingFee ?? SHIPPING_FEE;

  const itemCount = lines.reduce((n, l) => n + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.qty, 0);
  const bundle = computeBundleDiscount(lines, rules);
  const afterBundle = subtotal - bundle.discount;
  const coupon = opts.coupon ? couponDiscount(opts.coupon, afterBundle) : 0;
  const payable = afterBundle - coupon;

  const shippingFee = itemCount === 0 || payable >= threshold ? 0 : flatFee;
  return {
    itemCount,
    subtotal,
    bundleDiscount: bundle.discount,
    couponDiscount: coupon,
    discountAmount: bundle.discount + coupon,
    shippingFee,
    totalAmount: payable + shippingFee,
    freeShippingThreshold: threshold,
    amountToFreeShipping: itemCount === 0 ? threshold : Math.max(0, threshold - payable),
    bundle,
  };
}
