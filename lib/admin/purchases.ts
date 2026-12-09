// Admin → Purchases data layer. Deliberately NOT `server-only` so verification scripts can import it.
// All stock and cost changes go through lib/inventory.ts `recordPurchase` (atomic); this file adds the
// product lookup the form needs, the filtered ledger, and a thin booking wrapper (idempotent retries,
// friendly errors).

import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { InventoryError, recordPurchase } from "../inventory";
import { costWarning, nextCostPrice } from "../purchase-costing";
import { cleanSearchText, escapeLike } from "../search-text";
import { compareSizes } from "./product-utils";
import { LEDGER_PAGE_SIZE, parsePktDate, purchaseTimestamp, type LedgerFilter, type PurchaseInput } from "./purchase-schema";
import type { BookedLine, BookedPurchase, LedgerLot, LedgerPage, PurchasePreview, PurchaseProduct } from "./purchase-types";

const DAY_MS = 86_400_000;

/** An expected, user-presentable failure (shown as-is in the form). */
export class PurchaseError extends Error {
  constructor(
    message: string,
    public readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "PurchaseError";
  }
}

// ───────────────────────────── Product lookup for the form ─────────────────────────────

const productSelect = {
  id: true,
  title: true,
  slug: true,
  category: true,
  isActive: true,
  images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { url: true } },
  variants: { select: { id: true, sku: true, colorName: true, colorHex: true, size: true, stockQty: true, costPrice: true, lowStockThreshold: true } },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

function toPurchaseProduct(p: ProductRow): PurchaseProduct {
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    category: p.category,
    isActive: p.isActive,
    image: p.images[0]?.url ?? null,
    variants: [...p.variants].sort((a, b) => a.colorName.localeCompare(b.colorName) || compareSizes(a.size, b.size) || (a.id < b.id ? -1 : 1)),
  };
}

/** Products whose title, URL name or any variant SKU contains `query` (hidden products included — they can be restocked). */
export async function searchPurchaseProducts(query: string, limit = 8): Promise<PurchaseProduct[]> {
  const q = cleanSearchText(query, 60);
  if (q.length < 2) return [];
  const c = { contains: escapeLike(q), mode: "insensitive" as const };
  const rows = await prisma.product.findMany({
    where: { OR: [{ title: c }, { slug: c }, { variants: { some: { sku: c } } }] },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: limit,
    select: productSelect,
  });
  return rows.map(toPurchaseProduct);
}

/** For the dashboard's "Restock" links (`/admin/purchases?variant=<id>`). Null when the id is unknown. */
export async function getPurchaseProductByVariant(variantId: string): Promise<PurchaseProduct | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(variantId)) return null;
  const v = await prisma.productVariant.findUnique({ where: { id: variantId }, select: { product: { select: productSelect } } });
  return v ? toPurchaseProduct(v.product) : null;
}

/** Supplier names used before, most recently used first — feeds the form's suggestions. */
export async function listSuppliers(limit = 50): Promise<string[]> {
  const rows = await prisma.purchaseRecord.groupBy({
    by: ["supplierName"],
    _max: { purchaseDate: true },
    orderBy: { _max: { purchaseDate: "desc" } },
    take: limit,
  });
  return rows.map((r) => r.supplierName);
}

// ───────────────────────────── Ledger ─────────────────────────────

function ledgerWhere(f: LedgerFilter): Prisma.PurchaseRecordWhereInput {
  const and: Prisma.PurchaseRecordWhereInput[] = [];

  // The date inputs are Pakistan calendar days; `to` is inclusive, so the filter is [from 00:00, to+1d 00:00).
  const from = f.from ? parsePktDate(f.from) : null;
  const to = f.to ? parsePktDate(f.to) : null;
  if (from || to) {
    and.push({ purchaseDate: { ...(from ? { gte: from } : {}), ...(to ? { lt: new Date(to.getTime() + DAY_MS) } : {}) } });
  }

  if (f.q) {
    const c = { contains: escapeLike(f.q), mode: "insensitive" as const };
    and.push({
      OR: [{ lotTitle: c }, { supplierName: c }, { invoiceNumber: c }, { items: { some: { variant: { OR: [{ sku: c }, { product: { title: c } }] } } } }],
    });
  }
  return and.length ? { AND: and } : {};
}

export async function listPurchaseLedger(filter: LedgerFilter): Promise<LedgerPage> {
  const where = ledgerWhere(filter);
  const [count, sums, unitSums] = await Promise.all([
    prisma.purchaseRecord.count({ where }),
    prisma.purchaseRecord.aggregate({ where, _sum: { totalCost: true } }),
    prisma.purchaseItem.aggregate({ where: { purchase: where }, _sum: { qtyAdded: true } }),
  ]);

  const pageCount = Math.max(1, Math.ceil(count / LEDGER_PAGE_SIZE));
  const page = Math.min(filter.page, pageCount);
  const rows = await prisma.purchaseRecord.findMany({
    where,
    orderBy: [{ purchaseDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * LEDGER_PAGE_SIZE,
    take: LEDGER_PAGE_SIZE,
    include: {
      items: {
        orderBy: { id: "asc" },
        include: { variant: { select: { sku: true, colorName: true, size: true, product: { select: { id: true, title: true } } } } },
      },
    },
  });

  const lots: LedgerLot[] = rows.map((r) => {
    const lines = r.items
      .map((i) => ({
        id: i.id,
        productId: i.variant.product.id,
        productTitle: i.variant.product.title,
        sku: i.variant.sku,
        colorName: i.variant.colorName,
        size: i.variant.size,
        qtyAdded: i.qtyAdded,
        unitCost: i.unitCost,
      }))
      .sort((a, b) => a.productTitle.localeCompare(b.productTitle) || a.colorName.localeCompare(b.colorName) || compareSizes(a.size, b.size));
    return {
      id: r.id,
      lotTitle: r.lotTitle,
      supplierName: r.supplierName,
      invoiceNumber: r.invoiceNumber,
      purchaseDate: r.purchaseDate.toISOString(),
      totalCost: r.totalCost,
      notes: r.notes,
      units: lines.reduce((s, l) => s + l.qtyAdded, 0),
      lines,
    };
  });

  return { lots, lotCount: count, units: unitSums._sum.qtyAdded ?? 0, cost: sums._sum.totalCost ?? 0, page, pageCount };
}

// ───────────────────────────── Preview & booking ─────────────────────────────

const MISSING_VARIANT = "One of the variants on this lot no longer exists — it may have been deleted since you opened this page. Reload the page and try again.";

/**
 * Read-only "what would happen right now" for the review step: each variant's live stock and cost, and what
 * they would become. Writes nothing and takes no locks — recording recomputes under row locks.
 */
export async function previewPurchase(input: PurchaseInput): Promise<PurchasePreview> {
  const rows = await prisma.productVariant.findMany({
    where: { id: { in: input.items.map((i) => i.variantId) } },
    select: { id: true, sku: true, colorName: true, size: true, stockQty: true, costPrice: true, product: { select: { title: true } } },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));

  const lines = input.items.map((it) => {
    const v = byId.get(it.variantId);
    if (!v) throw new PurchaseError(MISSING_VARIANT);
    const warning = costWarning(it.unitCost, v.costPrice);
    return {
      variantId: v.id,
      label: `${v.product.title} — ${v.colorName} / ${v.size}`,
      sku: v.sku,
      qtyAdded: it.qtyAdded,
      unitCost: it.unitCost,
      lineTotal: it.qtyAdded * it.unitCost,
      stockBefore: v.stockQty,
      stockAfter: v.stockQty + it.qtyAdded,
      costBefore: v.costPrice,
      costAfter: nextCostPrice(input.costing, v.stockQty, v.costPrice, it.qtyAdded, it.unitCost),
      warnings: warning ? [warning] : [],
    };
  });
  return { lines, units: lines.reduce((s, l) => s + l.qtyAdded, 0), totalCost: lines.reduce((s, l) => s + l.lineTotal, 0) };
}

/** The unique-index hit that identifies "this request was already recorded". */
function isRequestIdConflict(e: unknown): boolean {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError &&
    e.code === "P2002" &&
    String((e.meta as { target?: unknown } | undefined)?.target ?? "").includes("requestId")
  );
}

function friendly(e: InventoryError): string {
  return e.code === "VARIANT_NOT_FOUND" ? MISSING_VARIANT : e.message;
}

/**
 * Records a validated lot atomically (stock up, cost price rolled, ledger row written — or nothing at all).
 * Safe to retry: the form's `requestId` is unique, so a repeat of an already-recorded request comes back as
 * `replayed: true` and adds nothing.
 */
export async function bookPurchase(input: PurchaseInput, now: Date = new Date()): Promise<BookedPurchase> {
  const existingByRequestId = () => prisma.purchaseRecord.findUnique({ where: { requestId: input.requestId }, include: { items: true } });

  // Fast path for the ordinary retry (the first attempt already finished): no failed insert, no error in the logs.
  // Two attempts running at the very same moment are still caught by the unique index below.
  const already = await existingByRequestId();
  if (already) return summarise(already, true);

  let record: SavedLot;
  try {
    record = await recordPurchase({
      lotTitle: input.lotTitle,
      supplierName: input.supplierName,
      invoiceNumber: input.invoiceNumber,
      purchaseDate: purchaseTimestamp(input.purchaseDate, now),
      notes: input.notes,
      items: input.items.map(({ variantId, qtyAdded, unitCost }) => ({ variantId, qtyAdded, unitCost })),
      costing: input.costing,
      requestId: input.requestId,
    });
  } catch (e) {
    if (isRequestIdConflict(e)) {
      // Lost a race against an identical request: the winner's transaction committed, ours rolled back whole.
      const winner = await existingByRequestId();
      if (!winner) throw e;
      return summarise(winner, true);
    }
    if (e instanceof InventoryError) throw new PurchaseError(friendly(e));
    throw e;
  }
  return summarise(record, false);
}

type SavedLot = { id: string; lotTitle: string; supplierName: string; totalCost: number; items: { variantId: string; qtyAdded: number; unitCost: number }[] };

/** Builds the success summary. The purchase is already committed, so nothing here may turn it into an error. */
async function summarise(record: SavedLot, replayed: boolean): Promise<BookedPurchase> {
  let current = new Map<string, { label: string; stockQty: number; costPrice: number }>();
  try {
    const variants = await prisma.productVariant.findMany({
      where: { id: { in: record.items.map((i) => i.variantId) } },
      select: { id: true, colorName: true, size: true, stockQty: true, costPrice: true, product: { select: { title: true } } },
    });
    current = new Map(variants.map((v) => [v.id, { label: `${v.product.title} — ${v.colorName} / ${v.size}`, stockQty: v.stockQty, costPrice: v.costPrice }]));
  } catch (e) {
    console.error("bookPurchase: post-commit read failed", e);
  }

  const lines: BookedLine[] = record.items.map((i) => {
    const c = current.get(i.variantId);
    return { variantId: i.variantId, label: c?.label ?? "Variant", qtyAdded: i.qtyAdded, unitCost: i.unitCost, stockNow: c?.stockQty ?? null, costNow: c?.costPrice ?? null };
  });
  return {
    id: record.id,
    lotTitle: record.lotTitle,
    supplierName: record.supplierName,
    totalCost: record.totalCost,
    units: lines.reduce((s, l) => s + l.qtyAdded, 0),
    replayed,
    lines,
  };
}
