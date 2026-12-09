"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";
import {
  COLOUR_PRESETS,
  ROW_DEFAULTS,
  addColour,
  coloursOf,
  fillMissing,
  patchVariant,
  removeColour,
  removeVariant,
  renameColour,
  setColourHex,
  skuOf,
  type ColourInfo,
  type Defaults,
  type FormState,
  type VariantDraft,
} from "@/lib/admin/product-form-model";
import { colourKey } from "@/lib/admin/product-utils";
import { SIZES } from "@/lib/constants";
import { cn } from "@/lib/utils";

type Message = { kind: "ok" | "error"; text: string } | null;

const numberProps = { type: "number", inputMode: "numeric", min: 0, step: 1 } as const;

function ColourHeader({
  colour,
  state,
  setState,
  onMessage,
}: {
  colour: ColourInfo;
  state: FormState;
  setState: Dispatch<SetStateAction<FormState>>;
  onMessage: (m: Message) => void;
}) {
  // Keyed by the colour's exact spelling in the parent, so a rename remounts this with fresh text.
  const [text, setText] = useState(colour.name);

  function commit() {
    if (text.trim().replace(/\s+/g, " ") === colour.name) return setText(colour.name);
    const r = renameColour(state, colour.name, text);
    if (r.error) {
      onMessage({ kind: "error", text: r.error });
      setText(colour.name);
    } else {
      onMessage(null);
      setState(r.state);
    }
  }

  const blocked = colour.usage > 0;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <input
        type="color"
        value={colour.hex}
        onChange={(e) => setState((s) => setColourHex(s, colour.name, e.target.value))}
        aria-label={`Swatch colour for ${colour.name}`}
        className="size-9 shrink-0 cursor-pointer border border-hairline bg-white p-0.5"
      />
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
        maxLength={30}
        aria-label={`Name of colour ${colour.name}`}
        className="h-9 w-44 font-semibold"
      />
      <span className="text-xs text-muted">
        {colour.count} size{colour.count === 1 ? "" : "s"}
      </span>
      <button
        type="button"
        onClick={() => {
          const r = removeColour(state, colour.name);
          if (r.error) onMessage({ kind: "error", text: r.error });
          else {
            onMessage(null);
            setState(r.state);
          }
        }}
        disabled={blocked}
        title={blocked ? "Some of these variants are used by past orders or purchases" : `Remove ${colour.name} and all its sizes`}
        className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold underline underline-offset-4 hover:no-underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-40"
      >
        <Trash2 className="size-3.5" aria-hidden /> Remove colour
      </button>
    </div>
  );
}

function VariantRow({
  v,
  index,
  state,
  setState,
  errors,
}: {
  v: VariantDraft;
  index: number;
  state: FormState;
  setState: Dispatch<SetStateAction<FormState>>;
  errors: Record<string, string>;
}) {
  const label = `${v.colorName} / ${v.size}`;
  const err = (field: string) => errors[`variants.${index}.${field}`];
  const patch = (p: Partial<VariantDraft>) => setState((s) => patchVariant(s, v.key, p));
  const isNew = v.id === undefined;

  return (
    <tr className="border-t border-hairline">
      <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left font-medium">
        {v.size}
      </th>
      <td className="px-3 py-1.5">
        <Input
          aria-label={`SKU for ${label}`}
          value={skuOf(state, v)}
          onChange={(e) => patch({ sku: e.target.value.toUpperCase().replace(/\s+/g, "-"), skuTouched: true })}
          maxLength={40}
          aria-invalid={!!err("sku")}
          title={err("sku")}
          className="h-9 min-w-40 px-2 font-mono text-xs"
        />
      </td>
      <td className="px-3 py-1.5">
        <Input {...numberProps} aria-label={`Cost price for ${label}`} value={v.costPrice} onChange={(e) => patch({ costPrice: e.target.value })} aria-invalid={!!err("costPrice")} title={err("costPrice")} className="h-9 w-24 px-2 tabular-nums" />
      </td>
      <td className="px-3 py-1.5">
        <Input {...numberProps} aria-label={`Override price for ${label}`} placeholder="—" value={v.priceOverride} onChange={(e) => patch({ priceOverride: e.target.value })} aria-invalid={!!err("priceOverride")} title={err("priceOverride")} className="h-9 w-24 px-2 tabular-nums" />
      </td>
      <td className="px-3 py-1.5">
        <Input {...numberProps} aria-label={`Low-stock threshold for ${label}`} value={v.lowStockThreshold} onChange={(e) => patch({ lowStockThreshold: e.target.value })} aria-invalid={!!err("lowStockThreshold")} title={err("lowStockThreshold")} className="h-9 w-20 px-2 tabular-nums" />
      </td>
      <td className="px-3 py-1.5">
        {isNew ? (
          <Input {...numberProps} aria-label={`Opening stock for ${label}`} value={v.stockQty} onChange={(e) => patch({ stockQty: e.target.value })} aria-invalid={!!err("stockQty")} title={err("stockQty")} className="h-9 w-20 px-2 tabular-nums" />
        ) : (
          <span className="tabular-nums" title="Live stock — it changes through Purchases and Orders, not here">
            {v.stockQty}
          </span>
        )}
      </td>
      <td className="px-3 py-1.5 text-right">
        <button
          type="button"
          aria-label={`Remove ${label}`}
          title={v.usage > 0 ? `Used by ${v.usage} order/purchase line${v.usage === 1 ? "" : "s"} — it can't be removed` : `Remove ${label}`}
          disabled={v.usage > 0}
          onClick={() => setState((s) => removeVariant(s, v.key))}
          className="grid size-8 place-items-center border border-hairline hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </td>
    </tr>
  );
}

export function VariantsSection({
  state,
  setState,
  errors,
}: {
  state: FormState;
  setState: Dispatch<SetStateAction<FormState>>;
  errors: Record<string, string>;
}) {
  const options = SIZES[state.category];
  const [name, setName] = useState("");
  const [hex, setHex] = useState("#1f2a44");
  // Remember the ticked sizes per category so switching category and back doesn't lose the choice.
  const [picked, setPicked] = useState<Record<string, string[]>>({ MEN: [...SIZES.MEN], BABIES: [...SIZES.BABIES] });
  const [defaults, setDefaults] = useState<Defaults>({ ...ROW_DEFAULTS });
  const [message, setMessage] = useState<Message>(null);

  const sizes = picked[state.category] ?? [];
  const groups = coloursOf(state);

  function onAddColour(input: { name: string; hex: string }) {
    const r = addColour(state, { ...input, sizes, defaults });
    if (r.error) return setMessage({ kind: "error", text: r.error });
    setState(r.state);
    setMessage({ kind: "ok", text: r.note ?? "Added." });
    setName("");
  }

  return (
    <Panel
      title="Variants & stock"
      description="One row per colour and size. Add a colour and tick the sizes you make it in — the table fills itself in. Stock of existing variants changes through Purchases and Orders, so it is read-only here."
    >
      <div className="space-y-5">
        {/* ── generator ── */}
        <div className="space-y-4 border border-hairline bg-surface/50 p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-48 flex-1">
              <Label htmlFor="colour-name">Colour name</Label>
              <Input
                id="colour-name"
                value={name}
                maxLength={30}
                placeholder="e.g. Navy"
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault(); // add the colour, never submit the whole product form
                    onAddColour({ name, hex });
                  }
                }}
              />
            </div>
            <div>
              <Label htmlFor="colour-hex">Swatch</Label>
              <input id="colour-hex" type="color" value={hex} onChange={(e) => setHex(e.target.value)} className="block h-11 w-14 cursor-pointer border border-hairline bg-white p-1" />
            </div>
            <Button onClick={() => onAddColour({ name, hex })}>
              <Plus aria-hidden /> Add colour
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Quick colours">
            <span className="text-xs text-muted">Quick pick:</span>
            {COLOUR_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => onAddColour(p)}
                className="inline-flex items-center gap-1.5 border border-hairline bg-white px-2 py-1 text-xs font-medium hover:border-ink"
              >
                <span aria-hidden className="size-3 border border-hairline" style={{ backgroundColor: p.hex }} />
                {p.name}
              </button>
            ))}
          </div>

          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide">Sizes to create</legend>
            <div className="flex flex-wrap gap-2">
              {options.map((size) => {
                const on = sizes.includes(size);
                return (
                  <label
                    key={size}
                    className={cn("cursor-pointer select-none border px-3 py-1.5 text-xs font-semibold", on ? "border-ink bg-ink text-white" : "border-hairline bg-white hover:border-ink")}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      onChange={() => setPicked((p) => ({ ...p, [state.category]: on ? sizes.filter((x) => x !== size) : [...sizes, size] }))}
                    />
                    {size}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <Label htmlFor="default-cost">Default cost (Rs.)</Label>
              <Input id="default-cost" {...numberProps} value={defaults.costPrice} onChange={(e) => setDefaults((d) => ({ ...d, costPrice: e.target.value }))} placeholder="e.g. 780" className="w-32" />
            </div>
            <div>
              <Label htmlFor="default-stock">Opening stock</Label>
              <Input id="default-stock" {...numberProps} value={defaults.stockQty} onChange={(e) => setDefaults((d) => ({ ...d, stockQty: e.target.value }))} className="w-28" />
            </div>
            <div>
              <Label htmlFor="default-threshold">Low-stock at</Label>
              <Input id="default-threshold" {...numberProps} value={defaults.lowStockThreshold} onChange={(e) => setDefaults((d) => ({ ...d, lowStockThreshold: e.target.value }))} className="w-28" />
            </div>
            <Button
              variant="outline"
              disabled={groups.length === 0}
              onClick={() => {
                const r = fillMissing(state, sizes, defaults);
                setState(r.state);
                setMessage(r.note ? { kind: "ok", text: r.note } : null);
              }}
            >
              Fill missing sizes
            </Button>
          </div>
          <p className="text-xs text-muted">These defaults apply to rows the generator creates; you can edit every cell afterwards. Opening stock is recorded once, when a variant is first created.</p>
          <div aria-live="polite">
            {message && (
              <p role={message.kind === "error" ? "alert" : "status"} className={cn("text-sm", message.kind === "error" ? "text-sale" : "text-ink")}>
                {message.text}
              </p>
            )}
          </div>
        </div>

        <FieldError message={errors.variants} />

        {/* ── matrix ── */}
        {groups.length === 0 ? (
          <p className="border border-dashed border-hairline px-4 py-10 text-center text-sm text-muted">No variants yet. Add a colour above to create its sizes.</p>
        ) : (
          <div className="relative overflow-x-auto border border-hairline">
            <table className="w-full min-w-220 border-collapse text-sm">
              <caption className="sr-only">Variants: one row per colour and size</caption>
              <thead className="bg-surface text-left text-xs uppercase tracking-wide">
                <tr>
                  <th scope="col" className="px-3 py-2 font-semibold">Size</th>
                  <th scope="col" className="px-3 py-2 font-semibold">SKU</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Cost (Rs.)</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Override (Rs.)</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Low-stock at</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Stock</th>
                  <th scope="col" className="px-3 py-2"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              {groups.map((g) => (
                <tbody key={colourKey(g.name)} className="border-t-2 border-hairline">
                  <tr className="bg-surface/60">
                    <td colSpan={7} className="px-3 py-2">
                      <ColourHeader key={g.name} colour={g} state={state} setState={setState} onMessage={setMessage} />
                    </td>
                  </tr>
                  {state.variants.map((v, index) =>
                    colourKey(v.colorName) === colourKey(g.name) ? <VariantRow key={v.key} v={v} index={index} state={state} setState={setState} errors={errors} /> : null,
                  )}
                </tbody>
              ))}
            </table>
          </div>
        )}
        <p className="text-xs text-muted">
          <strong className="font-semibold">Override</strong> is a clearance price for that single variant — it beats the product's sale price. Leave it empty for the normal price. SKUs
          must be unique across the whole catalogue.
        </p>
      </div>
    </Panel>
  );
}
