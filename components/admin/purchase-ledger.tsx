import Form from "next/form";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import type { LedgerFilter } from "@/lib/admin/purchase-schema";
import type { LedgerLot, LedgerPage } from "@/lib/admin/purchase-types";
import { formatPrice } from "@/lib/utils";

// Fixed zone so the server-rendered date is the shop's calendar day, wherever the server happens to run.
const dateFmt = new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-PK")} ${n === 1 ? one : many}`;

function href(f: LedgerFilter, page: number): string {
  const q = new URLSearchParams();
  if (f.q) q.set("q", f.q);
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  if (page > 1) q.set("page", String(page));
  const s = q.toString();
  return `/admin/purchases${s ? `?${s}` : ""}`;
}

function Lot({ lot }: { lot: LedgerLot }) {
  const variants = lot.lines.length;
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 hover:bg-surface [&::-webkit-details-marker]:hidden">
          <span className="w-24 shrink-0 text-xs text-muted">{dateFmt.format(new Date(lot.purchaseDate))}</span>
          <span className="min-w-48 flex-1">
            <span className="block font-semibold">{lot.lotTitle}</span>
            <span className="block text-xs text-muted">
              {lot.supplierName}
              {lot.invoiceNumber && ` · Invoice ${lot.invoiceNumber}`}
            </span>
          </span>
          <span className="text-xs tabular-nums text-muted">
            {plural(variants, "variant")} · {plural(lot.units, "unit")}
          </span>
          <span className="w-28 text-right font-semibold tabular-nums">{formatPrice(lot.totalCost)}</span>
          <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
          <span className="sr-only">Show lines</span>
        </summary>
        <div className="border-t border-hairline bg-surface/40 px-4 py-3">
          {lot.notes && <p className="mb-3 whitespace-pre-line text-sm">{lot.notes}</p>}
          <div className="relative overflow-x-auto border border-hairline bg-white">
            <table className="w-full min-w-160 border-collapse text-sm">
              <caption className="sr-only">Lines in {lot.lotTitle}</caption>
              <thead className="bg-surface text-left text-xs uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Variant</th>
                  <th scope="col" className="px-3 py-2 font-semibold">SKU</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Qty</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Unit cost</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Line total</th>
                </tr>
              </thead>
              <tbody>
                {lot.lines.map((l) => (
                  <tr key={l.id} className="border-t border-hairline">
                    <th scope="row" className="px-3 py-2 text-left font-medium">
                      <Link href={`/admin/products/${l.productId}`} className="underline-offset-4 hover:underline">
                        {l.productTitle}
                      </Link>
                      <span className="block text-xs font-normal text-muted">
                        {l.colorName} / {l.size}
                      </span>
                    </th>
                    <td className="px-3 py-2 font-mono text-xs text-muted">{l.sku}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.qtyAdded.toLocaleString("en-PK")}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatPrice(l.unitCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatPrice(l.qtyAdded * l.unitCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </li>
  );
}

export function PurchaseLedger({ ledger, filter }: { ledger: LedgerPage; filter: LedgerFilter }) {
  const filtered = Boolean(filter.q || filter.from || filter.to);

  return (
    <div id="ledger" className="scroll-mt-4">
      <Panel
        title="Ledger"
        description="Every lot ever recorded, newest first. Entries are the audit trail behind stock and cost prices, so they can't be edited here."
      >
        {/* next/form: a GET that navigates client-side, so a half-filled purchase form above is not lost. */}
        <Form action="/admin/purchases" scroll={false} className="mb-5 flex flex-wrap items-end gap-3">
          <div className="min-w-52 flex-1">
            <Label htmlFor="ledger-q">Search</Label>
            <Input id="ledger-q" name="q" type="search" defaultValue={filter.q} maxLength={80} placeholder="Lot, supplier, invoice, product or SKU" />
          </div>
          <div>
            <Label htmlFor="ledger-from">From</Label>
            <Input id="ledger-from" name="from" type="date" defaultValue={filter.from} />
          </div>
          <div>
            <Label htmlFor="ledger-to">To</Label>
            <Input id="ledger-to" name="to" type="date" defaultValue={filter.to} />
          </div>
          <Button type="submit" variant="outline">
            Apply
          </Button>
          {filtered && (
            <Button variant="ghost" asChild>
              <Link href="/admin/purchases" scroll={false}>
                Clear
              </Link>
            </Button>
          )}
        </Form>

        <p role="status" className="mb-3 text-sm text-muted">
          {ledger.lotCount === 0 ? (
            filtered ? (
              "No purchases match these filters."
            ) : (
              "No purchases yet. Record your first lot above."
            )
          ) : (
            <>
              <span className="font-semibold text-ink">{plural(ledger.lotCount, "lot")}</span> · {plural(ledger.units, "unit")} · <span className="font-semibold text-ink">{formatPrice(ledger.cost)}</span>
              {filtered && " (matching the filters)"}
            </>
          )}
        </p>

        {ledger.lots.length > 0 && (
          <ol aria-label="Purchases" className="divide-y divide-hairline border border-hairline">
            {ledger.lots.map((lot) => (
              <Lot key={lot.id} lot={lot} />
            ))}
          </ol>
        )}

        {ledger.pageCount > 1 && (
          <nav aria-label="Ledger pages" className="mt-4 flex items-center justify-between gap-3 text-sm">
            <p className="text-muted">
              Page {ledger.page} of {ledger.pageCount}
            </p>
            <div className="flex gap-2">
              {ledger.page > 1 ? (
                <Button variant="outline" size="sm" asChild>
                  <Link href={href(filter, ledger.page - 1)} scroll={false}>
                    Previous
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" size="sm" disabled>
                  Previous
                </Button>
              )}
              {ledger.page < ledger.pageCount ? (
                <Button variant="outline" size="sm" asChild>
                  <Link href={href(filter, ledger.page + 1)} scroll={false}>
                    Next
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" size="sm" disabled>
                  Next
                </Button>
              )}
            </div>
          </nav>
        )}
      </Panel>
    </div>
  );
}
