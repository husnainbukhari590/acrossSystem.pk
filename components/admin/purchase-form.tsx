"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { previewPurchaseAction, recordPurchaseAction } from "@/app/admin/purchases/actions";
import { ItemsSection } from "@/components/admin/purchase-items";
import { Field, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { addProduct, buildPayload, emptyForm, mapErrors, totals, variantLabel, type FormState, type RowErrors } from "@/lib/admin/purchase-form-model";
import { PURCHASE_LIMITS } from "@/lib/admin/purchase-schema";
import type { BookedPurchase, PurchasePreview, PurchaseProduct } from "@/lib/admin/purchase-types";
import type { CostingMethod } from "@/lib/purchase-costing";
import { cn, formatPrice } from "@/lib/utils";

type Step = "edit" | "review" | "done";

const FIELD_LABEL: Record<string, string> = {
  lotTitle: "Lot title",
  supplierName: "Supplier",
  invoiceNumber: "Invoice number",
  purchaseDate: "Purchase date",
  notes: "Notes",
  costing: "Cost price method",
  items: "Items",
  requestId: "Form",
  form: "Form",
};

const COSTING: { value: CostingMethod; label: string; hint: string }[] = [
  { value: "WEIGHTED_AVERAGE", label: "Weighted average (recommended)", hint: "Blends this lot's price with the units already in stock, so profit figures stay honest." },
  { value: "LATEST", label: "Latest price", hint: "Sets each variant's cost price to this lot's unit cost, whatever is already on the shelf." },
];
const COSTING_LABEL: Record<CostingMethod, string> = { WEIGHTED_AVERAGE: "Weighted average", LATEST: "Latest price" };

// A plain "YYYY-MM-DD" shown in Pakistan time ("10 Dec 2026").
const dayFmt = new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
const showDay = (ymd: string) => dayFmt.format(new Date(`${ymd}T12:00:00+05:00`));

/** Flat list for the error summary; each row problem names the product and variant it belongs to. */
function summaryLines(top: Record<string, string>, rows: Record<string, RowErrors>, s: FormState): string[] {
  const out = Object.entries(top).map(([key, message]) => `${FIELD_LABEL[key] ?? key}: ${message}`);
  for (const b of s.blocks) {
    for (const v of b.product.variants) {
      const e = rows[v.id];
      if (!e) continue;
      for (const m of [e.qty, e.unitCost, e.variant]) if (m) out.push(`${b.product.title}, ${variantLabel(v)} — ${m}`);
    }
  }
  return out;
}

export function PurchaseForm({
  today,
  minDate,
  suppliers,
  prefill,
}: {
  /** Pakistan "today" and the earliest allowed date, both from the server so the page hydrates identically. */
  today: string;
  minDate: string;
  suppliers: string[];
  /** From a dashboard "Restock" link: the product to start with and the variant to focus. */
  prefill: { product: PurchaseProduct; variantId: string } | null;
}) {
  const [state, setState] = useState<FormState>(() => {
    const s = emptyForm({ today });
    return prefill ? addProduct(s, prefill.product) : s;
  });
  const [baseline, setBaseline] = useState(() => JSON.stringify(state));
  const [step, setStep] = useState<Step>("edit");
  const [preview, setPreview] = useState<PurchasePreview | null>(null);
  const [booked, setBooked] = useState<BookedPurchase | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, RowErrors>>({});
  const [lines, setLines] = useState<string[]>([]);
  const [failureSeq, setFailureSeq] = useState(0);
  const [pending, startTransition] = useTransition();
  const summaryRef = useRef<HTMLDivElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const submitting = useRef(false); // synchronous lock: a double-click lands before React re-renders

  const dirty = step !== "done" && JSON.stringify(state) !== baseline;
  const t = totals(state);
  const focusVariantId = prefill?.variantId;

  // From a dashboard "Restock" link (also when only the ?variant= changes): make sure the product is on the lot and
  // put the cursor in that variant's quantity box. Keyed on ids, so a data refresh never steals focus again.
  const prefillProductId = prefill?.product.id;
  useEffect(() => {
    if (!prefill) return;
    setState((s) => addProduct(s, prefill.product));
    const raf = requestAnimationFrame(() => {
      const el = document.getElementById(`qty-${prefill.variantId}`);
      el?.focus();
      el?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillProductId, focusVariantId]);

  // Move focus to whatever just appeared (a React commit must happen first, hence effects, not rAF).
  useEffect(() => {
    if (failureSeq > 0) summaryRef.current?.focus();
  }, [failureSeq]);
  useEffect(() => {
    if (step === "review") reviewRef.current?.focus();
    if (step === "done") doneRef.current?.focus();
  }, [step]);

  // Guard against losing a half-typed lot to an accidental reload / tab close.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (patch: Partial<FormState>) => setState((s) => ({ ...s, ...patch }));

  function clearFailure() {
    setFailure(null);
    setErrors({});
    setRowErrors({});
    setLines([]);
  }

  /** Shows a server failure. Field problems send the admin back to the form; anything else stays where it was. */
  function fail(message: string, fieldErrors: Record<string, string> | undefined, variantAt: string[]) {
    const mapped = mapErrors(fieldErrors ?? {}, variantAt);
    setFailure(message);
    setErrors(mapped.top);
    setRowErrors(mapped.rows);
    setLines(summaryLines(mapped.top, mapped.rows, state));
    if (fieldErrors && Object.keys(fieldErrors).length > 0) {
      setPreview(null);
      setStep("edit");
    }
    setFailureSeq((n) => n + 1);
  }

  function onReview() {
    if (pending || submitting.current) return;
    clearFailure();
    const { payload, variantAt } = buildPayload(state);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof previewPurchaseAction>>;
      try {
        res = await previewPurchaseAction(payload);
      } catch {
        res = { ok: false, message: "We couldn't reach the server. Check your connection and try again — nothing has been recorded." };
      }
      if (res.ok) {
        setPreview(res.preview);
        setStep("review");
      } else {
        fail(res.message, res.fieldErrors, variantAt);
      }
    });
  }

  function onRecord() {
    if (pending || submitting.current) return;
    submitting.current = true;
    clearFailure();
    const { payload, variantAt } = buildPayload(state);
    startTransition(async () => {
      let res: Awaited<ReturnType<typeof recordPurchaseAction>>;
      try {
        res = await recordPurchaseAction(payload);
      } catch {
        res = { ok: false, message: "The connection dropped, so we can't tell whether this was recorded. Press “Record purchase” again — the same lot can't be added twice — or check the ledger below." };
      }
      if (res.ok) {
        setBooked(res.booked);
        setStep("done"); // the lock stays on until "Record another purchase": this request id is spent
        return;
      }
      submitting.current = false; // nothing was recorded; the admin may fix things and retry
      fail(res.message, res.fieldErrors, variantAt);
    });
  }

  function reset() {
    submitting.current = false;
    const next = emptyForm({ today, supplierName: state.supplierName }); // fresh request id; same supplier is likely
    setState(next);
    setBaseline(JSON.stringify(next));
    setBooked(null);
    setPreview(null);
    clearFailure();
    setStep("edit");
  }

  const errorBox = failure && (
    <div ref={summaryRef} tabIndex={-1} role="alert" className="border border-sale p-4 text-sm outline-none!">
      <p className="font-semibold text-sale">{failure}</p>
      {lines.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ul>
      )}
    </div>
  );

  // ───────────────────────────── done ─────────────────────────────
  if (step === "done" && booked) {
    return (
      <div ref={doneRef} tabIndex={-1} className="space-y-6 outline-none!">
        <Panel title={booked.replayed ? "Already recorded" : "Purchase recorded"}>
          <p role="status" className="flex items-start gap-2 text-sm font-medium">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
            {booked.replayed
              ? `“${booked.lotTitle}” had already been recorded — nothing was added a second time.`
              : `“${booked.lotTitle}” from ${booked.supplierName}: ${booked.units.toLocaleString("en-PK")} units, ${formatPrice(booked.totalCost)}. Stock and cost prices are updated.`}
          </p>
          <div className="relative mt-4 overflow-x-auto border border-hairline">
            <table className="w-full min-w-160 border-collapse text-sm">
              <caption className="sr-only">Variants updated by this purchase</caption>
              <thead className="bg-surface text-left text-xs uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Variant</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Added</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Unit cost</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Stock now</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Cost price now</th>
                </tr>
              </thead>
              <tbody>
                {booked.lines.map((l) => (
                  <tr key={l.variantId} className="border-t border-hairline">
                    <th scope="row" className="px-3 py-2 text-left font-medium">{l.label}</th>
                    <td className="px-3 py-2 text-right tabular-nums">+{l.qtyAdded.toLocaleString("en-PK")}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatPrice(l.unitCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.stockNow === null ? "—" : l.stockNow.toLocaleString("en-PK")}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{l.costNow === null ? "—" : formatPrice(l.costNow)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={reset}>Record another purchase</Button>
            <Button variant="outline" asChild>
              <a href="#ledger">View in the ledger</a>
            </Button>
          </div>
        </Panel>
      </div>
    );
  }

  // ───────────────────────────── review ─────────────────────────────
  if (step === "review" && preview) {
    const flagged = preview.lines.filter((l) => l.warnings.length > 0).length;
    return (
      <div ref={reviewRef} tabIndex={-1} className="space-y-6 outline-none!">
        {errorBox}
        <Panel title="Check before recording" description="Nothing has been saved yet. These figures use the stock and cost prices as they are right now.">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Lot", state.lotTitle.trim()],
              ["Supplier", state.supplierName.trim()],
              ["Invoice", state.invoiceNumber.trim() || "—"],
              ["Date", showDay(state.purchaseDate)],
              ["Cost price method", COSTING_LABEL[state.costing]],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{k}</dt>
                <dd className="mt-0.5 wrap-break-word font-medium">{v}</dd>
              </div>
            ))}
            {state.notes.trim() && (
              <div className="sm:col-span-2 lg:col-span-4">
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">Notes</dt>
                <dd className="mt-0.5 whitespace-pre-line">{state.notes.trim()}</dd>
              </div>
            )}
          </dl>
        </Panel>

        <Panel title="Lines">
          {flagged > 0 && (
            <p role="status" className="mb-4 flex items-start gap-2 border border-ink p-3 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {flagged} line{flagged === 1 ? " has" : "s have"} a unit cost that looks unusual. Check {flagged === 1 ? "it" : "them"} below — you can still record the purchase if it's right.
            </p>
          )}
          <div className="relative overflow-x-auto border border-hairline">
            <table className="w-full min-w-200 border-collapse text-sm">
              <caption className="sr-only">Lines in this purchase, with stock and cost price before and after</caption>
              <thead className="bg-surface text-left text-xs uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Variant</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Qty</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Unit cost</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Line total</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Stock</th>
                  <th scope="col" className="px-3 py-2 text-right font-semibold">Cost price</th>
                </tr>
              </thead>
              <tbody>
                {preview.lines.map((l) => (
                  <tr key={l.variantId} className="border-t border-hairline align-top">
                    <th scope="row" className="px-3 py-2 text-left font-medium">
                      {l.label}
                      <span className="block font-mono text-xs font-normal text-muted">{l.sku}</span>
                      {l.warnings.map((w) => (
                        <span key={w} className="mt-1 flex items-start gap-1.5 text-xs font-semibold">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {w}
                        </span>
                      ))}
                    </th>
                    <td className="px-3 py-2 text-right tabular-nums">{l.qtyAdded.toLocaleString("en-PK")}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatPrice(l.unitCost)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatPrice(l.lineTotal)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {l.stockBefore.toLocaleString("en-PK")} → <span className="font-semibold">{l.stockAfter.toLocaleString("en-PK")}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {l.costAfter === l.costBefore ? (
                        formatPrice(l.costAfter)
                      ) : (
                        <>
                          {formatPrice(l.costBefore)} → <span className="font-semibold">{formatPrice(l.costAfter)}</span>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-hairline bg-surface font-semibold">
                  <th scope="row" className="px-3 py-2 text-left">Total</th>
                  <td className="px-3 py-2 text-right tabular-nums">{preview.units.toLocaleString("en-PK")}</td>
                  <td />
                  <td className="px-3 py-2 text-right tabular-nums">{formatPrice(preview.totalCost)}</td>
                  <td />
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </Panel>

        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-hairline bg-white px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <Button onClick={onRecord} disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            {pending ? "Recording…" : "Record purchase"}
          </Button>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              clearFailure();
              setPreview(null);
              setStep("edit");
            }}
          >
            Back to edit
          </Button>
          <p className="text-sm text-muted">Adds the stock and updates cost prices straight away. It can't be edited afterwards.</p>
        </div>
      </div>
    );
  }

  // ───────────────────────────── edit ─────────────────────────────
  return (
    <form
      noValidate
      aria-label="Record a purchase"
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        onReview();
      }}
      // Enter in a text box must never submit mid-typing; the grid uses it to move down a column.
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
    >
      {errorBox}

      <Panel title="Lot details" description="Who it came from and what you're calling it.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Lot title" htmlFor="lot-title" error={errors.lotTitle} className="sm:col-span-2" hint="e.g. Eid collection — lot 12">
            <Input id="lot-title" value={state.lotTitle} maxLength={PURCHASE_LIMITS.titleMax} aria-invalid={!!errors.lotTitle} onChange={(e) => set({ lotTitle: e.target.value })} />
          </Field>
          <Field label="Supplier" htmlFor="supplier" error={errors.supplierName}>
            <Input id="supplier" list="supplier-options" autoComplete="off" value={state.supplierName} maxLength={PURCHASE_LIMITS.titleMax} aria-invalid={!!errors.supplierName} onChange={(e) => set({ supplierName: e.target.value })} />
            <datalist id="supplier-options">
              {suppliers.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
          <Field label="Invoice number (optional)" htmlFor="invoice" error={errors.invoiceNumber}>
            <Input id="invoice" value={state.invoiceNumber} maxLength={PURCHASE_LIMITS.invoiceMax} aria-invalid={!!errors.invoiceNumber} onChange={(e) => set({ invoiceNumber: e.target.value })} />
          </Field>
          <Field label="Purchase date" htmlFor="purchase-date" error={errors.purchaseDate} hint="Today unless the goods arrived earlier.">
            <Input id="purchase-date" type="date" min={minDate} max={today} value={state.purchaseDate} aria-invalid={!!errors.purchaseDate} onChange={(e) => set({ purchaseDate: e.target.value })} />
          </Field>
          <Field label="Notes (optional)" htmlFor="notes" error={errors.notes} className="sm:col-span-2">
            <Textarea id="notes" value={state.notes} maxLength={PURCHASE_LIMITS.notesMax} aria-invalid={!!errors.notes} onChange={(e) => set({ notes: e.target.value })} className="min-h-20" />
          </Field>
        </div>
      </Panel>

      <ItemsSection state={state} setState={setState} rowErrors={rowErrors} error={errors.items} focusVariantId={focusVariantId} />

      <Panel title="Cost price" description="How should each variant's cost price change when this lot is recorded?">
        <fieldset className="space-y-3">
          <legend className="sr-only">Cost price method</legend>
          {COSTING.map((c) => (
            <label key={c.value} className="flex cursor-pointer items-start gap-3">
              <input type="radio" name="costing" value={c.value} checked={state.costing === c.value} onChange={() => set({ costing: c.value })} className="mt-1 size-4 shrink-0 accent-ink" />
              <span>
                <span className="block text-sm font-semibold">{c.label}</span>
                <span className="block text-xs text-muted">{c.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </Panel>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-hairline bg-white px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {pending ? "Checking…" : "Review purchase"}
        </Button>
        <p className={cn("text-sm tabular-nums", t.lines === 0 && "text-muted")}>
          <span className="font-semibold">{t.lines}</span> line{t.lines === 1 ? "" : "s"} · <span className="font-semibold">{t.units.toLocaleString("en-PK")}</span> unit{t.units === 1 ? "" : "s"} ·{" "}
          <span className="font-semibold">{formatPrice(t.cost)}</span>
        </p>
        {dirty && <p className="text-xs text-muted">Unsaved changes</p>}
      </div>
    </form>
  );
}
