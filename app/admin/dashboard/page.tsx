import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Check, XCircle } from "lucide-react";
import { PageHeader, Panel } from "@/components/admin/ui";
import { SalesPurchaseChart } from "@/components/admin/sales-purchase-chart";
import { StatTile, type Delta } from "@/components/admin/stat-tile";
import { getDashboard } from "@/lib/admin/dashboard";
import { parseRange, RANGE_KEYS, RANGES } from "@/lib/admin/time-range";
import { cn, formatPrice, formatPriceCompact } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

const pctChange = (cur: number, prev: number): number | null => (prev === 0 ? null : (cur - prev) / prev);

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const key = parseRange((await searchParams).range);
  const { range, current, previous, series, valuation, lowStock } = await getDashboard(key);
  const versus = `vs previous ${range.label.replace("Last ", "").toLowerCase()}`;
  const delta = (cur: number, prev: number): Delta => ({ pct: pctChange(cur, prev), versus });

  return (
    <>
      <PageHeader title="Dashboard" description="Sales, profit and stock at a glance. Figures follow the selected period (except stock)." />

      {/* One filter row above everything it scopes. */}
      <nav aria-label="Date range" className="mb-6 flex flex-wrap gap-2">
        {RANGE_KEYS.map((k) => {
          const active = k === range.key;
          return (
            <Link
              key={k}
              href={`/admin/dashboard?range=${k}`}
              aria-current={active ? "true" : undefined}
              className={cn(
                "inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold transition-colors",
                active ? "border-ink bg-ink text-white" : "border-hairline hover:border-ink",
              )}
            >
              {active && <Check className="size-3.5" aria-hidden />}
              {RANGES[k].label}
            </Link>
          );
        })}
      </nav>

      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Revenue"
          value={formatPriceCompact(current.revenue)}
          exact={formatPrice(current.revenue)}
          delta={delta(current.revenue, previous.revenue)}
          note="After discounts · excl. shipping & RTO"
        />
        <StatTile
          label="Net profit"
          value={formatPriceCompact(current.profit)}
          exact={formatPrice(current.profit)}
          delta={delta(current.profit, previous.profit)}
          note="Revenue − cost of goods"
        />
        <StatTile
          label="Orders"
          value={current.orders.toLocaleString("en-PK")}
          delta={delta(current.orders, previous.orders)}
          note={`${current.rto} returned (RTO)`}
        />
        <StatTile
          label="Stock valuation"
          value={formatPriceCompact(valuation.value)}
          exact={formatPrice(valuation.value)}
          note={`${valuation.units.toLocaleString("en-PK")} units · ${valuation.variants} variants, at cost`}
        />
      </section>

      <Panel className="mt-6">
        <SalesPurchaseChart data={series} rangeLabel={range.label} />
      </Panel>

      <Panel
        className="mt-6"
        title="Low-stock alerts"
        description={lowStock.total ? `${lowStock.total} variant${lowStock.total === 1 ? "" : "s"} at or below their threshold` : undefined}
      >
        {lowStock.rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">All variants are comfortably stocked.</p>
        ) : (
          <div className="relative -m-4 overflow-x-auto">
            <table className="w-full min-w-140 border-collapse text-sm">
              <caption className="sr-only">Variants at or below their low-stock threshold</caption>
              <thead className="bg-surface text-left text-xs uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-4 py-2 font-semibold">Product</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Variant</th>
                  <th scope="col" className="px-4 py-2 text-right font-semibold">Stock</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-2"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                {lowStock.rows.map((r) => (
                  <tr key={r.variantId} className="border-t border-hairline">
                    <td className="px-4 py-2.5 font-medium">
                      <Link href={`/admin/products/${r.productId}`} className="hover:underline">{r.title}</Link>
                    </td>
                    <td className="px-4 py-2.5 text-muted">
                      {r.colorName} · {r.size} <span className="ml-1 text-xs">({r.sku})</span>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {r.stockQty} <span className="text-muted">/ {r.lowStockThreshold}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      {r.stockQty === 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sale"><XCircle className="size-4" aria-hidden />Out of stock</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold"><AlertTriangle className="size-4" aria-hidden />Low</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Link href={`/admin/purchases?variant=${r.variantId}`} className="text-xs font-semibold underline underline-offset-4 hover:no-underline">
                        Restock
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
