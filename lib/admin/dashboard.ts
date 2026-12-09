import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { bucketLabel, bucketLongLabel, bucketStarts, resolveRange, type Bucket, type RangeKey, type ResolvedRange } from "./time-range";

const BUCKETS: readonly Bucket[] = ["day", "week", "month"];

type Totals = { revenue: number; profit: number; orders: number; rto: number };

/**
 * Definitions (shown to the owner in the UI):
 *  - Revenue = Σ(subtotal − discounts) of non-RTO orders; shipping fees are excluded.
 *  - Net profit = Revenue − cost of goods (unitCostPrice snapshot × qty). Courier cost and
 *    overheads are not tracked, so this is margin before those.
 *  - Orders = every order placed in the period; `rto` is the returned share of them.
 */
async function periodTotals(from: Date, to: Date): Promise<Totals> {
  const [agg, cogs, rto] = await Promise.all([
    prisma.order.aggregate({
      where: { createdAt: { gte: from, lt: to }, orderStatus: { not: "RTO" } },
      _sum: { subtotal: true, discountAmount: true },
      _count: { _all: true },
    }),
    prisma.$queryRaw<{ cogs: bigint }[]>`
      SELECT COALESCE(SUM(oi."quantity" * oi."unitCostPrice"), 0)::bigint AS cogs
      FROM "OrderItem" oi JOIN "Order" o ON o."id" = oi."orderId"
      WHERE o."createdAt" >= ${from} AND o."createdAt" < ${to} AND o."orderStatus" <> 'RTO'`,
    prisma.order.count({ where: { createdAt: { gte: from, lt: to }, orderStatus: "RTO" } }),
  ]);
  const revenue = (agg._sum.subtotal ?? 0) - (agg._sum.discountAmount ?? 0);
  return { revenue, profit: revenue - Number(cogs[0]?.cogs ?? 0), orders: agg._count._all + rto, rto };
}

async function bucketedSeries(range: ResolvedRange) {
  if (!BUCKETS.includes(range.bucket)) throw new Error("invalid bucket");
  const unit = Prisma.raw(`'${range.bucket}'`); // whitelisted above — never user input
  const local = (col: string) => Prisma.raw(`(${col} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Karachi'`);

  const [sales, purchases] = await Promise.all([
    prisma.$queryRaw<{ bucket: string; amount: bigint }[]>`
      SELECT to_char(date_trunc(${unit}, ${local('o."createdAt"')}), 'YYYY-MM-DD') AS bucket,
             COALESCE(SUM(o."subtotal" - o."discountAmount"), 0)::bigint AS amount
      FROM "Order" o
      WHERE o."createdAt" >= ${range.from} AND o."createdAt" < ${range.to} AND o."orderStatus" <> 'RTO'
      GROUP BY 1`,
    prisma.$queryRaw<{ bucket: string; amount: bigint }[]>`
      SELECT to_char(date_trunc(${unit}, ${local('p."purchaseDate"')}), 'YYYY-MM-DD') AS bucket,
             COALESCE(SUM(p."totalCost"), 0)::bigint AS amount
      FROM "PurchaseRecord" p
      WHERE p."purchaseDate" >= ${range.from} AND p."purchaseDate" < ${range.to}
      GROUP BY 1`,
  ]);

  const salesBy = new Map(sales.map((r) => [r.bucket, Number(r.amount)]));
  const purchasesBy = new Map(purchases.map((r) => [r.bucket, Number(r.amount)]));
  return bucketStarts(range).map((key) => ({
    key,
    label: bucketLabel(key, range.bucket),
    longLabel: bucketLongLabel(key, range.bucket),
    sales: salesBy.get(key) ?? 0,
    purchases: purchasesBy.get(key) ?? 0,
  }));
}

export type LowStockRow = {
  variantId: string;
  productId: string;
  title: string;
  sku: string;
  colorName: string;
  size: string;
  stockQty: number;
  lowStockThreshold: number;
};

async function lowStock() {
  const [rows, total] = await Promise.all([
    prisma.$queryRaw<LowStockRow[]>`
      SELECT v."id" AS "variantId", p."id" AS "productId", p."title", v."sku", v."colorName", v."size",
             v."stockQty", v."lowStockThreshold"
      FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
      WHERE p."isActive" = true AND v."stockQty" <= v."lowStockThreshold"
      ORDER BY v."stockQty" ASC, p."title" ASC, v."size" ASC
      LIMIT 25`,
    prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM "ProductVariant" v JOIN "Product" p ON p."id" = v."productId"
      WHERE p."isActive" = true AND v."stockQty" <= v."lowStockThreshold"`,
  ]);
  return { rows, total: total[0]?.n ?? 0 };
}

async function stockValuation() {
  const [r] = await prisma.$queryRaw<{ value: bigint; units: bigint; variants: number }[]>`
    SELECT COALESCE(SUM("stockQty"::bigint * "costPrice"), 0)::bigint AS value,
           COALESCE(SUM("stockQty"), 0)::bigint AS units,
           COUNT(*)::int AS variants
    FROM "ProductVariant"`;
  return { value: Number(r?.value ?? 0), units: Number(r?.units ?? 0), variants: r?.variants ?? 0 };
}

export async function getDashboard(key: RangeKey) {
  const range = resolveRange(key);
  const [current, previous, series, valuation, low] = await Promise.all([
    periodTotals(range.from, range.to),
    periodTotals(range.prevFrom, range.prevTo),
    bucketedSeries(range),
    stockValuation(),
    lowStock(),
  ]);
  return { range, current, previous, series, valuation, lowStock: low };
}
