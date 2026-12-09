"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { CldImage } from "next-cloudinary";
import { AlertTriangle, Loader2, Plus, Search, Trash2, XCircle } from "lucide-react";
import { searchPurchaseProductsAction } from "@/app/admin/purchases/actions";
import { Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { addProduct, applyUnitCost, previewLine, removeProduct, setRow, variantLabel, type Block, type FormState, type RowErrors } from "@/lib/admin/purchase-form-model";
import type { PurchaseProduct, PurchaseVariantRow } from "@/lib/admin/purchase-types";
import { CATEGORY_LABEL } from "@/lib/constants";
import { cn, formatPrice } from "@/lib/utils";

const numberProps = { type: "text", inputMode: "numeric", autoComplete: "off", pattern: "[0-9]*" } as const;

/** Row cells draw the top hairline themselves; the first column stays put while the rest scrolls sideways. */
const CELL = "border-t border-hairline px-3 py-1.5";
const STICKY = "sticky left-0 z-10 border-r border-hairline";

/** Enter moves down the column (like a spreadsheet) instead of submitting the form. */
function onGridKey(e: React.KeyboardEvent<HTMLInputElement>, col: "qty" | "cost") {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const cells = Array.from(e.currentTarget.form?.querySelectorAll<HTMLInputElement>(`input[data-col="${col}"]`) ?? []);
  const next = cells[cells.indexOf(e.currentTarget) + 1];
  next?.focus();
  next?.select();
}

function StockCell({ v }: { v: PurchaseVariantRow }) {
  return (
    <span className="inline-flex flex-col items-end tabular-nums">
      {v.stockQty}
      {v.stockQty === 0 ? (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-sale">
          <XCircle className="size-3" aria-hidden /> Out
        </span>
      ) : v.stockQty <= v.lowStockThreshold ? (
        <span className="inline-flex items-center gap-1 text-xs font-semibold">
          <AlertTriangle className="size-3" aria-hidden /> Low
        </span>
      ) : null}
    </span>
  );
}

function ProductBlock({
  block,
  state,
  setState,
  rowErrors,
  focusVariantId,
}: {
  block: Block;
  state: FormState;
  setState: Dispatch<SetStateAction<FormState>>;
  rowErrors: Record<string, RowErrors>;
  focusVariantId?: string;
}) {
  const p = block.product;
  const [all, setAll] = useState("");
  const rowFor = (id: string) => block.rows[id] ?? { qty: "", unitCost: "" };

  return (
    <section aria-label={`${p.title} — quantities`} className="border border-hairline">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline bg-surface px-3 py-2.5">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-bold">{p.title}</h3>
          <p className="text-xs text-muted">
            {CATEGORY_LABEL[p.category]} · {p.variants.length} variant{p.variants.length === 1 ? "" : "s"}
            {!p.isActive && " · Hidden on the storefront"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={`all-${p.id}`} className="mb-0">
            Same unit cost for all
          </Label>
          <Input
            {...numberProps}
            id={`all-${p.id}`}
            value={all}
            placeholder="Rs."
            onChange={(e) => setAll(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                setState((s) => applyUnitCost(s, p.id, all));
              }
            }}
            className="h-8 w-24 px-2 tabular-nums"
          />
          <Button size="sm" variant="outline" onClick={() => setState((s) => applyUnitCost(s, p.id, all))} disabled={all.trim() === ""}>
            Apply
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setState((s) => removeProduct(s, p.id))} aria-label={`Remove ${p.title} from this purchase`}>
            <Trash2 aria-hidden /> Remove
          </Button>
        </div>
      </header>

      {/* `relative` keeps visually-hidden text inside the scroll box on phones. The Variant column is sticky so
          you can always see which colour and size you're typing into; the scroll-padding stops the browser from
          scrolling a focused box underneath it (left) or clipping its focus ring (right). Cells carry the
          borders (separate-borders table) because collapsed borders don't travel with sticky cells. */}
      <div className="relative scroll-pl-36 scroll-pr-2 overflow-x-auto md:scroll-pl-64">
        <table className="w-full min-w-190 border-separate border-spacing-0 text-sm">
          <caption className="sr-only">Quantity and unit cost for each colour and size of {p.title}</caption>
          <thead className="text-left text-xs uppercase tracking-wide">
            <tr>
              <th scope="col" className={cn(STICKY, "bg-background px-3 py-2 font-semibold")}>Variant</th>
              <th scope="col" className="px-3 py-2 font-semibold">SKU</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold">In stock</th>
              <th scope="col" className="px-3 py-2 font-semibold">Qty received</th>
              <th scope="col" className="px-3 py-2 font-semibold">Unit cost (Rs.)</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold" title="Estimated from the figures loaded with this page — the review step uses live ones">Stock after</th>
              <th scope="col" className="px-3 py-2 text-right font-semibold" title="Estimated from the figures loaded with this page — the review step uses live ones">Cost price after</th>
            </tr>
          </thead>
          <tbody>
            {p.variants.map((v) => {
              const row = rowFor(v.id);
              const err = rowErrors[v.id] ?? {};
              const pv = previewLine(v, row, state.costing);
              const label = `${p.title}, ${variantLabel(v)}`;
              return (
                <tr key={v.id} className={focusVariantId === v.id ? "bg-surface" : "bg-background"}>
                  <th scope="row" className={cn(STICKY, CELL, "bg-inherit text-left font-medium")}>
                    <span className="flex w-28 items-center gap-2 md:w-auto md:max-w-52">
                      <span aria-hidden className="size-3.5 shrink-0 rounded-full border border-hairline" style={{ backgroundColor: v.colorHex }} />
                      {variantLabel(v)}
                    </span>
                  </th>
                  <td className={cn(CELL, "font-mono text-xs text-muted")}>{v.sku}</td>
                  <td className={cn(CELL, "text-right")}>
                    <StockCell v={v} />
                  </td>
                  <td className={CELL}>
                    <Input
                      {...numberProps}
                      id={`qty-${v.id}`}
                      data-col="qty"
                      aria-label={`Quantity received — ${label}`}
                      aria-invalid={!!(err.qty || err.variant)}
                      title={err.qty ?? err.variant}
                      value={row.qty}
                      placeholder="0"
                      onChange={(e) => setState((s) => setRow(s, p.id, v.id, { qty: e.target.value }))}
                      onKeyDown={(e) => onGridKey(e, "qty")}
                      className="h-9 w-24 px-2 tabular-nums"
                    />
                  </td>
                  <td className={CELL}>
                    <Input
                      {...numberProps}
                      id={`cost-${v.id}`}
                      data-col="cost"
                      aria-label={`Unit cost — ${label}`}
                      aria-invalid={!!err.unitCost}
                      title={err.unitCost}
                      value={row.unitCost}
                      onChange={(e) => setState((s) => setRow(s, p.id, v.id, { unitCost: e.target.value }))}
                      onKeyDown={(e) => onGridKey(e, "cost")}
                      className="h-9 w-28 px-2 tabular-nums"
                    />
                  </td>
                  <td className={cn(CELL, "text-right tabular-nums")}>{pv ? pv.stockAfter.toLocaleString("en-PK") : <span className="text-muted">—</span>}</td>
                  <td className={cn(CELL, "text-right tabular-nums")}>
                    {pv ? (
                      <>
                        {formatPrice(pv.costAfter)}
                        {pv.costAfter !== v.costPrice && <span className="block text-xs text-muted">was {formatPrice(v.costPrice)}</span>}
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ItemsSection({
  state,
  setState,
  rowErrors,
  error,
  focusVariantId,
}: {
  state: FormState;
  setState: Dispatch<SetStateAction<FormState>>;
  rowErrors: Record<string, RowErrors>;
  error?: string;
  focusVariantId?: string;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PurchaseProduct[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const seq = useRef(0); // the latest search wins; slower, older answers are dropped
  const justAdded = useRef<string | null>(null);

  // Debounced server search (needs 2+ characters).
  useEffect(() => {
    const q = query.trim();
    const mine = ++seq.current;
    if (q.length < 2) {
      setResults(null);
      setSearching(false);
      setSearchError(null);
      return;
    }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await searchPurchaseProductsAction(q);
        if (mine !== seq.current) return;
        if (res.ok) {
          setResults(res.products);
          setSearchError(null);
        } else {
          setSearchError(res.message);
        }
      } catch {
        if (mine === seq.current) setSearchError("Search failed — check your connection and try again.");
      } finally {
        if (mine === seq.current) setSearching(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  // After adding a product, jump to its first quantity box.
  useEffect(() => {
    if (!justAdded.current) return;
    const el = document.getElementById(`qty-${justAdded.current}`);
    justAdded.current = null;
    el?.focus();
    el?.scrollIntoView({ block: "center" });
  }, [state.blocks.length]);

  function add(p: PurchaseProduct) {
    justAdded.current = p.variants[0]?.id ?? null;
    setState((s) => addProduct(s, p));
    setQuery("");
    setResults(null);
  }

  const hasBlocks = state.blocks.length > 0;
  const q = query.trim();

  return (
    <Panel title="What arrived" description="Search for a product, then type the quantity received for each colour and size. Leave the rows you didn't receive empty.">
      <div className="space-y-5">
        <div>
          <Label htmlFor="product-search">Add a product</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input id="product-search" type="search" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} placeholder="Search by product name or SKU…" className="pl-9" />
            {searching && <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted" aria-hidden />}
          </div>
          <div aria-live="polite" className="mt-2 text-sm">
            {searchError && (
              <p role="alert" className="text-sale">
                {searchError}
              </p>
            )}
            {!searchError && q.length >= 2 && results && !searching && (
              <p className="text-muted">{results.length === 0 ? `No products match “${q}”.` : `${results.length} product${results.length === 1 ? "" : "s"} found.`}</p>
            )}
            {!searchError && q.length === 1 && <p className="text-muted">Type at least 2 characters.</p>}
          </div>

          {results && results.length > 0 && (
            <ul aria-label="Search results" className="mt-2 divide-y divide-hairline border border-hairline">
              {results.map((p) => {
                const added = state.blocks.some((b) => b.product.id === p.id);
                const units = p.variants.reduce((sum, v) => sum + v.stockQty, 0);
                return (
                  <li key={p.id} className="flex items-center gap-3 p-3">
                    <div className="relative h-12 w-10 shrink-0 bg-surface">{p.image && <CldImage src={p.image} alt="" fill sizes="40px" className="object-cover" />}</div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{p.title}</p>
                      <p className="text-xs text-muted">
                        {CATEGORY_LABEL[p.category]} · {p.variants.length} variant{p.variants.length === 1 ? "" : "s"} · {units.toLocaleString("en-PK")} in stock
                        {!p.isActive && " · Hidden"}
                      </p>
                    </div>
                    <Button size="sm" variant="outline" disabled={added} onClick={() => add(p)} aria-label={added ? `${p.title} is already on this purchase` : `Add ${p.title} to this purchase`}>
                      {added ? (
                        "Added"
                      ) : (
                        <>
                          <Plus aria-hidden /> Add
                        </>
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {error && (
          <p role="alert" className="text-sm font-medium text-sale">
            {error}
          </p>
        )}

        {hasBlocks ? (
          state.blocks.map((b) => <ProductBlock key={b.product.id} block={b} state={state} setState={setState} rowErrors={rowErrors} focusVariantId={focusVariantId} />)
        ) : (
          <p className="border border-dashed border-hairline px-4 py-10 text-center text-sm text-muted">No products on this purchase yet. Search above to add the ones that arrived.</p>
        )}
      </div>
    </Panel>
  );
}
