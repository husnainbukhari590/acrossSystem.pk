"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useReducedMotion } from "framer-motion";
import { BarChart3, Table2 } from "lucide-react";
import { formatPrice } from "@/lib/utils";

export type Point = { key: string; label: string; longLabel: string; sales: number; purchases: number };

// Categorical slots 1–2 of the validated palette (scripts/validate_palette.js: all hard gates
// pass; orange's 2.88:1 contrast is relieved by the legend, tooltip and table view below).
const SERIES = [
  { key: "sales", name: "Sales", color: "#257de0" },
  { key: "purchases", name: "Purchases", color: "#f47230" },
] as const;

const INK_SECONDARY = "#6b6b6b";
const GRID = "#e5e5e5";
const BASELINE = "#c2c2c2";

function axisFormatter(max: number) {
  // One style per axis: full numbers while they stay short, compact once the axis reaches 10K.
  return max >= 10_000
    ? (v: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(v)
    : (v: number) => v.toLocaleString("en-PK");
}

export function SalesPurchaseChart({ data, rangeLabel }: { data: Point[]; rangeLabel: string }) {
  const reduce = useReducedMotion();
  const [view, setView] = useState<"chart" | "table">("chart");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const totals = useMemo(
    () => ({ sales: data.reduce((s, d) => s + d.sales, 0), purchases: data.reduce((s, d) => s + d.purchases, 0) }),
    [data],
  );
  const max = useMemo(() => Math.max(0, ...data.flatMap((d) => [d.sales, d.purchases])), [data]);
  const empty = max === 0;

  return (
    <figure aria-label={`Sales versus purchases, ${rangeLabel}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <figcaption className="text-sm font-bold uppercase tracking-wide">Sales vs purchases</figcaption>
          <p className="mt-0.5 text-xs text-muted">
            {rangeLabel} · Sales {formatPrice(totals.sales)} · Purchases {formatPrice(totals.purchases)}
          </p>
        </div>
        <div className="flex items-center gap-4">
          {/* Legend: rect swatches mirror the bar marks; text stays in the ink tokens. */}
          <ul className="flex items-center gap-4 text-xs" aria-label="Legend">
            {SERIES.map((s) => (
              <li key={s.key} className="flex items-center gap-2">
                <span aria-hidden className="size-2.5 rounded-xs" style={{ backgroundColor: s.color }} />
                {s.name}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setView((v) => (v === "chart" ? "table" : "chart"))}
            className="inline-flex items-center gap-1.5 border border-hairline px-2.5 py-1.5 text-xs font-medium hover:border-ink"
            aria-pressed={view === "table"}
          >
            {view === "chart" ? <Table2 className="size-3.5" aria-hidden /> : <BarChart3 className="size-3.5" aria-hidden />}
            {view === "chart" ? "Table view" : "Chart view"}
          </button>
        </div>
      </div>

      {view === "table" ? (
        <div className="relative max-h-88 overflow-auto border border-hairline">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">Sales and purchases by period, {rangeLabel}</caption>
            <thead className="sticky top-0 bg-surface text-left text-xs uppercase tracking-wide">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Period</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Sales</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Purchases</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {data.map((d) => (
                <tr key={d.key} className="border-t border-hairline">
                  <th scope="row" className="px-3 py-2 text-left font-normal">{d.longLabel}</th>
                  <td className="px-3 py-2 text-right">{formatPrice(d.sales)}</td>
                  <td className="px-3 py-2 text-right">{formatPrice(d.purchases)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="tabular-nums">
              <tr className="border-t border-ink font-semibold">
                <th scope="row" className="px-3 py-2 text-left">Total</th>
                <td className="px-3 py-2 text-right">{formatPrice(totals.sales)}</td>
                <td className="px-3 py-2 text-right">{formatPrice(totals.purchases)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <div className="relative h-80 w-full">
          {empty && (
            <p className="absolute inset-0 z-10 grid place-items-center text-sm text-muted">No sales or purchases in this period.</p>
          )}
          {mounted && (
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} barCategoryGap="22%">
                <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: BASELINE }}
                  tick={{ fill: INK_SECONDARY, fontSize: 12 }}
                  interval="preserveStartEnd"
                  minTickGap={14}
                  tickMargin={8}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  tick={{ fill: INK_SECONDARY, fontSize: 12 }}
                  tickFormatter={axisFormatter(max)}
                  allowDecimals={false}
                  domain={[0, empty ? 1000 : "auto"]}
                />
                <Tooltip cursor={{ fill: "#f5f5f5" }} content={<ChartTooltip />} isAnimationActive={false} />
                {SERIES.map((s) => (
                  <Bar
                    key={s.key}
                    dataKey={s.key}
                    name={s.name}
                    fill={s.color}
                    maxBarSize={24}
                    radius={[4, 4, 0, 0]} // 4px rounded data-end, square at the baseline
                    isAnimationActive={!reduce}
                    animationDuration={450} // Recharts' 1500ms default is sluggish for an admin chart
                    animationEasing="ease-out"
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      )}
    </figure>
  );
}

type TooltipProps = { active?: boolean; payload?: ReadonlyArray<{ payload?: Point }> };

/** Value leads (strong), series name follows; line keys, not boxes. Text only via textContent-safe JSX. */
function ChartTooltip({ active, payload }: TooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="border border-hairline bg-white px-3 py-2 text-xs">
      <p className="mb-1.5 text-muted">{point.longLabel}</p>
      {SERIES.map((s) => (
        <div key={s.key} className="flex items-center justify-between gap-6 py-0.5">
          <span className="flex items-center gap-2 text-muted">
            <span aria-hidden className="h-0.5 w-3" style={{ backgroundColor: s.color }} />
            {s.name}
          </span>
          <strong className="text-sm font-semibold">{formatPrice(point[s.key])}</strong>
        </div>
      ))}
    </div>
  );
}
