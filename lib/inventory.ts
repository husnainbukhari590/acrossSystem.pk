// Atomic inventory transactions. This is the ONLY module allowed to mutate the stock of an
// EXISTING ProductVariant (the sole exception: lib/admin/products.ts writes *opening* stock on
// variants it is creating in that same transaction — a row nobody else can reach yet):
//
//   placeOrder          — checkout: decrement stock + create order (all-or-nothing)
//   recordPurchase      — factory stock-in: increment stock + roll the cost price
//   updateOrder         — status machine + courier/payment/WhatsApp edits; RTO restocks exactly once
//   updateOrderStatus   — the same, status-first (kept for callers that only move the status)
//
// Concurrency model (PostgreSQL, default READ COMMITTED):
//   • Decrements are a *guarded* UPDATE (`WHERE stockQty >= qty`) — the check and the
//     write are one statement, so two buyers can never both take the last unit.
//   • Status changes are compare-and-set on the previous status, so a double-clicked
//     "RTO" can never restock twice.
//   • Purchases lock the variant rows (`FOR UPDATE`) before reading stock/cost so the
//     weighted-average cost is never computed from a stale read.
//   • Rows are always touched in `id` order, which avoids deadlocks between
//     concurrent multi-item transactions.

import { Prisma, type OrderStatus, type PaymentMethod, type PaymentStatus, type PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { STALE_ORDER_MESSAGE, transitionError } from "./order-flow";
import { computeTotals, effectiveUnitPrice, type CartTotals } from "./pricing";
import { nextCostPrice, type CostingMethod } from "./purchase-costing";
import type { BundleRuleDTO, Category } from "./types";
import { formatPrice } from "./utils";

type Db = PrismaClient | Prisma.TransactionClient;

const TX_OPTIONS = { maxWait: 5_000, timeout: 15_000 } as const;

export type InventoryErrorCode =
  | "EMPTY_ORDER"
  | "INVALID_QUANTITY"
  | "VARIANT_NOT_FOUND"
  | "PRODUCT_INACTIVE"
  | "OUT_OF_STOCK"
  | "COUPON_INVALID"
  | "COUPON_EXHAUSTED"
  | "ORDER_NOT_FOUND"
  | "INVALID_TRANSITION"
  | "CONFLICT";

/** Expected, user-presentable failures. Anything else is a bug and should surface as a 500. */
export class InventoryError extends Error {
  constructor(
    public readonly code: InventoryErrorCode,
    message: string,
    public readonly meta?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "InventoryError";
  }
}

const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

// ───────────────────────────── Promotions lookup ─────────────────────────────

/** Bundle rules currently in force. Also used by the storefront layout to hydrate the cart. */
export async function getActiveBundleRules(db: Db = prisma): Promise<BundleRuleDTO[]> {
  const now = new Date();
  const rules = await db.bundleRule.findMany({
    where: {
      isActive: true,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      ],
    },
    select: { id: true, name: true, category: true, minQty: true, bundlePrice: true },
  });
  return rules;
}

// ───────────────────────────── Checkout ─────────────────────────────

export type OrderLineInput = { variantId: string; quantity: number };

export type PlaceOrderInput = {
  customer: { name: string; phone: string; email?: string; city: string; address: string; notes?: string };
  paymentMethod: PaymentMethod;
  items: OrderLineInput[];
  couponCode?: string;
  whatsappVerified?: boolean;
};

function newOrderNumber(): string {
  // e.g. AS-LX9K2F-4Q7Z — time-sortable prefix + random suffix; @unique is the backstop.
  const time = Date.now().toString(36).toUpperCase().slice(-6);
  const rand = randomBytes(3).toString("base64url").replace(/[-_]/g, "X").slice(0, 4).toUpperCase();
  return `AS-${time}-${rand}`;
}

/** Validates quantities and merges duplicate lines for the same variant. */
function mergeItems(items: readonly OrderLineInput[]): Map<string, number> {
  const wanted = new Map<string, number>();
  for (const { variantId, quantity } of items) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      throw new InventoryError("INVALID_QUANTITY", "Quantity must be a whole number between 1 and 50.", { variantId });
    }
    wanted.set(variantId, (wanted.get(variantId) ?? 0) + quantity);
  }
  if (wanted.size === 0) throw new InventoryError("EMPTY_ORDER", "Your bag is empty.");
  return wanted;
}

type PricedVariant = Prisma.ProductVariantGetPayload<{
  include: { product: { select: { title: true; category: true; basePrice: true; salePrice: true; isActive: true } } };
}>;

async function loadVariants(db: Db, ids: Iterable<string>): Promise<PricedVariant[]> {
  const variants = await db.productVariant.findMany({
    where: { id: { in: [...ids] } },
    include: { product: { select: { title: true, category: true, basePrice: true, salePrice: true, isActive: true } } },
  });
  return variants.sort(byId);
}

const unitPriceOf = (v: PricedVariant) =>
  effectiveUnitPrice({ basePrice: v.product.basePrice, salePrice: v.product.salePrice, priceOverride: v.priceOverride });

/** Read-only coupon validation against the post-bundle amount (usage is claimed separately, atomically). */
async function findValidCoupon(db: Db, rawCode: string, amountAfterBundle: number) {
  const code = rawCode.trim().toUpperCase();
  const coupon = await db.coupon.findUnique({ where: { code } });
  const now = new Date();
  if (!coupon || !coupon.isActive || (coupon.startsAt && coupon.startsAt > now) || (coupon.expiresAt && coupon.expiresAt < now)) {
    throw new InventoryError("COUPON_INVALID", "This coupon code isn't valid.", { code });
  }
  if (amountAfterBundle < coupon.minOrderAmount) {
    throw new InventoryError("COUPON_INVALID", `This coupon needs a minimum order of ${formatPrice(coupon.minOrderAmount)}.`, { code });
  }
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    throw new InventoryError("COUPON_EXHAUSTED", "This coupon has been fully redeemed.", { code });
  }
  return coupon;
}

export type Quote = {
  lines: { variantId: string; unitPrice: number; qty: number; available: number }[];
  totals: CartTotals;
  coupon: { code: string; discount: number } | null;
  couponError: string | null;
  /** Lines that can't be fulfilled as requested (removed, inactive, short on stock). */
  issues: { variantId: string; message: string }[];
};

/**
 * Authoritative, read-only price quote for the checkout screen: DB prices, active bundle
 * rules, coupon preview and stock availability. Never mutates anything.
 */
export async function quoteOrder(input: { items: OrderLineInput[]; couponCode?: string }, db: Db = prisma): Promise<Quote> {
  const wanted = mergeItems(input.items);
  const variants = await loadVariants(db, wanted.keys());

  const issues: Quote["issues"] = [];
  const found = new Set(variants.map((v) => v.id));
  for (const id of wanted.keys()) {
    if (!found.has(id)) issues.push({ variantId: id, message: "This item is no longer available. Please remove it from your bag." });
  }
  const live = variants.filter((v) => {
    if (!v.product.isActive) {
      issues.push({ variantId: v.id, message: `${v.product.title} is no longer available. Please remove it from your bag.` });
      return false;
    }
    return true;
  });
  for (const v of live) {
    const qty = wanted.get(v.id)!;
    if (v.stockQty < qty) {
      issues.push({
        variantId: v.id,
        message: v.stockQty === 0
          ? `${v.product.title} (${v.colorName}, ${v.size}) is sold out.`
          : `Only ${v.stockQty} left of ${v.product.title} (${v.colorName}, ${v.size}).`,
      });
    }
  }

  const lines = live.map((v) => ({
    category: v.product.category as Category,
    unitPrice: unitPriceOf(v),
    qty: wanted.get(v.id)!,
  }));
  const rules = await getActiveBundleRules(db);

  let coupon: Quote["coupon"] = null;
  let couponError: string | null = null;
  let couponRule: { discountType: "PERCENT" | "FIXED"; value: number; maxDiscount: number | null } | null = null;
  if (input.couponCode?.trim()) {
    const preview = computeTotals(lines, rules);
    try {
      const c = await findValidCoupon(db, input.couponCode, preview.subtotal - preview.bundleDiscount);
      couponRule = { discountType: c.discountType, value: c.value, maxDiscount: c.maxDiscount };
      coupon = { code: c.code, discount: 0 };
    } catch (e) {
      if (!(e instanceof InventoryError)) throw e;
      couponError = e.message;
    }
  }

  const totals = computeTotals(lines, rules, { coupon: couponRule });
  if (coupon) coupon.discount = totals.couponDiscount;

  return {
    lines: live.map((v) => ({ variantId: v.id, unitPrice: unitPriceOf(v), qty: wanted.get(v.id)!, available: v.stockQty })),
    totals,
    coupon,
    couponError,
    issues,
  };
}

/**
 * Validates, prices, reserves stock and writes the order in ONE transaction.
 * Prices, costs, bundle and coupon discounts are all re-derived from the database;
 * nothing monetary from the client is trusted.
 */
export async function placeOrder(input: PlaceOrderInput) {
  const wanted = mergeItems(input.items);

  return prisma.$transaction(async (tx) => {
    const variants = await loadVariants(tx, wanted.keys());
    if (variants.length !== wanted.size) {
      throw new InventoryError("VARIANT_NOT_FOUND", "One of the items in your bag is no longer available.");
    }

    // 1) Reserve stock with a guarded decrement (rows in id order). Any shortfall throws → full rollback.
    for (const v of variants) {
      const qty = wanted.get(v.id)!;
      if (!v.product.isActive) {
        throw new InventoryError("PRODUCT_INACTIVE", `${v.product.title} is no longer available.`, { sku: v.sku });
      }
      const { count } = await tx.productVariant.updateMany({
        where: { id: v.id, stockQty: { gte: qty } },
        data: { stockQty: { decrement: qty } },
      });
      if (count !== 1) {
        throw new InventoryError("OUT_OF_STOCK", `Only limited stock left for ${v.product.title} (${v.colorName}, ${v.size}).`, {
          sku: v.sku,
          requested: qty,
        });
      }
    }

    // 2) Price from DB truth.
    const lines = variants.map((v) => ({
      category: v.product.category as Category,
      unitPrice: unitPriceOf(v),
      qty: wanted.get(v.id)!,
    }));
    const rules = await getActiveBundleRules(tx);

    // 3) Coupon: validated against the post-bundle amount, usage claimed atomically.
    let couponCode: string | undefined;
    let couponRule: { discountType: "PERCENT" | "FIXED"; value: number; maxDiscount: number | null } | null = null;
    if (input.couponCode?.trim()) {
      const preview = computeTotals(lines, rules);
      const found = await findValidCoupon(tx, input.couponCode, preview.subtotal - preview.bundleDiscount);
      if (found.usageLimit !== null) {
        const claimed = await tx.coupon.updateMany({
          where: { id: found.id, usedCount: { lt: found.usageLimit } },
          data: { usedCount: { increment: 1 } },
        });
        if (claimed.count !== 1) throw new InventoryError("COUPON_EXHAUSTED", "This coupon has been fully redeemed.", { code: found.code });
      } else {
        await tx.coupon.update({ where: { id: found.id }, data: { usedCount: { increment: 1 } } });
      }
      couponRule = { discountType: found.discountType, value: found.value, maxDiscount: found.maxDiscount };
      couponCode = found.code;
    }

    const totals = computeTotals(lines, rules, { coupon: couponRule });

    // 4) Write the order with immutable price/cost snapshots.
    return tx.order.create({
      data: {
        orderNumber: newOrderNumber(),
        name: input.customer.name,
        phone: input.customer.phone,
        email: input.customer.email,
        city: input.customer.city,
        address: input.customer.address,
        notes: input.customer.notes,
        paymentMethod: input.paymentMethod,
        whatsappVerified: input.whatsappVerified ?? false,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        shippingFee: totals.shippingFee,
        totalAmount: totals.totalAmount,
        couponCode,
        items: {
          create: variants.map((v, i) => ({
            variantId: v.id,
            productTitle: v.product.title,
            sku: v.sku,
            colorName: v.colorName,
            size: v.size,
            quantity: lines[i]!.qty,
            unitSellingPrice: lines[i]!.unitPrice,
            unitCostPrice: v.costPrice,
          })),
        },
      },
      include: { items: true },
    });
  }, TX_OPTIONS);
}

// ───────────────────────────── Purchasing ─────────────────────────────

export type RecordPurchaseInput = {
  lotTitle: string;
  supplierName: string;
  invoiceNumber?: string;
  purchaseDate?: Date;
  notes?: string;
  items: { variantId: string; qtyAdded: number; unitCost: number }[];
  /**
   * How the variant's `costPrice` is updated:
   *  - WEIGHTED_AVERAGE (default): blends existing stock with the new lot → honest margins.
   *  - LATEST: costPrice = this lot's unitCost.
   */
  costing?: CostingMethod;
  /**
   * Optional idempotency key. It is written with the ledger row inside the same transaction, so a second
   * attempt with the same key fails on the unique index and rolls back its stock increments (Prisma P2002).
   */
  requestId?: string;
};

/** Books a factory lot: ledger rows + stock increment + cost update, atomically. */
export async function recordPurchase(input: RecordPurchaseInput) {
  if (input.items.length === 0) throw new InventoryError("EMPTY_ORDER", "A purchase needs at least one item.");
  for (const it of input.items) {
    if (!Number.isInteger(it.qtyAdded) || it.qtyAdded < 1 || !Number.isInteger(it.unitCost) || it.unitCost < 0) {
      throw new InventoryError("INVALID_QUANTITY", "Quantity must be ≥ 1 and unit cost a non-negative whole number.", {
        variantId: it.variantId,
      });
    }
  }
  const method = input.costing ?? "WEIGHTED_AVERAGE";
  const ids = [...new Set(input.items.map((i) => i.variantId))].sort();

  return prisma.$transaction(async (tx) => {
    // Lock rows in id order, then read current stock/cost from the locked snapshot.
    const rows = await tx.$queryRaw<{ id: string; stockQty: number; costPrice: number }[]>(
      Prisma.sql`SELECT "id", "stockQty", "costPrice" FROM "ProductVariant"
                 WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`,
    );
    if (rows.length !== ids.length) {
      throw new InventoryError("VARIANT_NOT_FOUND", "One of the purchased variants no longer exists.");
    }

    const state = new Map(rows.map((r) => [r.id, { stock: r.stockQty, cost: r.costPrice, added: 0 }]));
    for (const it of input.items) {
      const s = state.get(it.variantId)!;
      s.cost = nextCostPrice(method, s.stock, s.cost, it.qtyAdded, it.unitCost);
      s.stock += it.qtyAdded;
      s.added += it.qtyAdded;
    }

    for (const id of ids) {
      const s = state.get(id)!;
      await tx.productVariant.update({
        where: { id },
        data: { stockQty: { increment: s.added }, costPrice: s.cost },
      });
    }

    return tx.purchaseRecord.create({
      data: {
        lotTitle: input.lotTitle,
        supplierName: input.supplierName,
        invoiceNumber: input.invoiceNumber,
        purchaseDate: input.purchaseDate ?? new Date(),
        notes: input.notes,
        requestId: input.requestId,
        totalCost: input.items.reduce((sum, i) => sum + i.qtyAdded * i.unitCost, 0),
        items: { create: input.items.map(({ variantId, qtyAdded, unitCost }) => ({ variantId, qtyAdded, unitCost })) },
      },
      include: { items: true },
    });
  }, TX_OPTIONS);
}

// ───────────────────────────── Order lifecycle ─────────────────────────────

function assertTransition(from: OrderStatus, to: OrderStatus) {
  const problem = transitionError(from, to);
  if (problem) throw new InventoryError("INVALID_TRANSITION", problem, { from, to });
}

/**
 * Everything an admin can change on an order. `undefined` leaves a field alone; `null` clears courier/tracking.
 * Only genuine changes are written, so a form that was loaded a while ago can't overwrite fields it didn't touch.
 */
export type OrderPatch = {
  status?: OrderStatus;
  courierName?: string | null;
  trackingNumber?: string | null;
  paymentStatus?: PaymentStatus;
  whatsappVerified?: boolean;
};

export type OrderStatusExtras = Pick<OrderPatch, "courierName" | "trackingNumber">;

export type OrderUpdateOptions = {
  /** The status the caller was looking at. A status *change* is refused if the order has moved since. */
  expectedStatus?: OrderStatus;
};

/**
 * Applies an admin edit to an order in ONE transaction. Moving into RTO returns every unit to stock —
 * exactly once, guaranteed by the compare-and-set on the previous status. `restocked` says whether THIS call did it.
 *
 *  - Status moves follow lib/order-flow.ts (forward only, RTO from any live state, RTO is final).
 *  - Repeating a move the order has already made is a harmless no-op, so a double click can't fail or double-restock.
 *  - Delivering a COD order marks it Paid (cash is collected at the door) unless the caller set the payment status.
 */
export async function updateOrder(orderId: string, patch: OrderPatch, opts: OrderUpdateOptions = {}) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
    if (!order) throw new InventoryError("ORDER_NOT_FOUND", "Order not found.");

    const next = patch.status ?? order.orderStatus;
    const moving = next !== order.orderStatus;
    if (moving) {
      if (opts.expectedStatus !== undefined && opts.expectedStatus !== order.orderStatus) {
        throw new InventoryError("CONFLICT", STALE_ORDER_MESSAGE, { expected: opts.expectedStatus, actual: order.orderStatus });
      }
      assertTransition(order.orderStatus, next);
    }

    const data: Prisma.OrderUpdateManyMutationInput = {};
    if (patch.courierName !== undefined) data.courierName = patch.courierName;
    if (patch.trackingNumber !== undefined) data.trackingNumber = patch.trackingNumber;
    if (patch.whatsappVerified !== undefined) data.whatsappVerified = patch.whatsappVerified;
    if (patch.paymentStatus !== undefined && patch.paymentStatus !== order.paymentStatus) data.paymentStatus = patch.paymentStatus;

    if (!moving) {
      if (Object.keys(data).length === 0) return { order, restocked: false };
      const updated = await tx.order.update({ where: { id: orderId }, data, include: { items: true } });
      return { order: updated, restocked: false };
    }

    const claimed = await tx.order.updateMany({
      where: { id: orderId, orderStatus: order.orderStatus },
      data: {
        ...data,
        orderStatus: next,
        // Cash is collected at the door: delivered COD orders are settled.
        ...(next === "DELIVERED" && order.paymentMethod === "COD" && data.paymentStatus === undefined ? { paymentStatus: "PAID" as const } : {}),
      },
    });
    if (claimed.count !== 1) throw new InventoryError("CONFLICT", STALE_ORDER_MESSAGE);

    if (next === "RTO") {
      const perVariant = new Map<string, number>();
      for (const it of order.items) perVariant.set(it.variantId, (perVariant.get(it.variantId) ?? 0) + it.quantity);
      for (const variantId of [...perVariant.keys()].sort()) {
        await tx.productVariant.update({
          where: { id: variantId },
          data: { stockQty: { increment: perVariant.get(variantId)! } },
        });
      }
    }

    const updated = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    return { order: updated, restocked: next === "RTO" };
  }, TX_OPTIONS);
}

/** Moves an order through its lifecycle (and optionally records courier details). See {@link updateOrder}. */
export async function updateOrderStatus(orderId: string, next: OrderStatus, extras: OrderStatusExtras = {}) {
  return (await updateOrder(orderId, { ...extras, status: next })).order;
}
