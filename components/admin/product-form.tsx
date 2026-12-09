"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { saveProductAction } from "@/app/admin/products/actions";
import { MediaSection } from "@/components/admin/product-media";
import { VariantsSection } from "@/components/admin/product-variants";
import { CheckField, Field, Panel } from "@/components/admin/ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import {
  autoSlug,
  buildPayload,
  discountPreview,
  emptyForm,
  fromProduct,
  removedExisting,
  setCategory,
  type FormState,
} from "@/lib/admin/product-form-model";
import type { ProductFormData } from "@/lib/admin/product-types";
import { SIZE_GUIDES_FOR, SIZE_GUIDE_LABEL, salePriceFromPercent } from "@/lib/admin/product-utils";
import { CATEGORY_LABEL } from "@/lib/constants";
import type { Category } from "@/lib/types";
import { formatPrice } from "@/lib/utils";

const FIELD_LABEL: Record<string, string> = {
  title: "Title",
  slug: "Product URL",
  description: "Description",
  category: "Category",
  subCategory: "Sub-category",
  fabricDetails: "Fabric details",
  careInstructions: "Care instructions",
  sizeGuideType: "Size guide",
  basePrice: "Regular price",
  salePrice: "Sale price",
  fabricVideoUrl: "Fabric video",
  images: "Photos",
  variants: "Variants",
  form: "Form",
};

/** "variants.3.sku" → "Navy / M — <message>", so each problem points at a row the admin can see. */
function describe(key: string, message: string, s: FormState): string {
  const variant = /^variants\.(\d+)\./.exec(key);
  if (variant) {
    const v = s.variants[Number(variant[1])];
    return `${v ? `${v.colorName || "Variant"} / ${v.size}` : `Variant ${Number(variant[1]) + 1}`} — ${message}`;
  }
  const image = /^images\.(\d+)\./.exec(key);
  if (image) return `Photo ${Number(image[1]) + 1} — ${message}`;
  return `${FIELD_LABEL[key] ?? key}: ${message}`;
}

const percentOf = (base: string, sale: string): string => {
  const d = discountPreview(base, sale);
  return d ? String(d.percent) : "";
};

export function ProductForm({
  initial,
  subCategories,
  uploadsEnabled,
}: {
  initial: ProductFormData | null;
  subCategories: string[];
  uploadsEnabled: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<FormState>(() => (initial ? fromProduct(initial) : emptyForm("MEN")));
  const [baseline] = useState(() => JSON.stringify(state));
  const [pct, setPct] = useState(() => percentOf(state.basePrice, state.salePrice));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState(false); // save succeeded and we're navigating — keep the button locked
  const [pending, startTransition] = useTransition();
  const summaryRef = useRef<HTMLDivElement>(null);
  const submitting = useRef(false); // synchronous lock: state updates lag a tick behind a rapid double-submit
  const [failureSeq, setFailureSeq] = useState(0);

  const isEdit = state.id !== undefined;
  const dirty = !done && JSON.stringify(state) !== baseline;
  const removed = removedExisting(initial?.variants ?? [], state);
  const preview = discountPreview(state.basePrice, state.salePrice);
  const entries = useMemo(() => Object.entries(errors).map(([key, message]) => ({ key, text: describe(key, message, state) })), [errors, state]);

  // Move focus to the error summary once it is on screen (a rAF can fire before React has committed it).
  useEffect(() => {
    if (failureSeq > 0) summaryRef.current?.focus();
  }, [failureSeq]);

  // Guard against losing a long form to an accidental reload / tab close.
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

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || done || submitting.current) return;
    submitting.current = true;
    setFailure(null);
    setErrors({});

    startTransition(async () => {
      let res: Awaited<ReturnType<typeof saveProductAction>>;
      try {
        res = await saveProductAction(buildPayload(state));
      } catch {
        res = { ok: false, message: "We couldn't reach the server. Check your connection and try again — your changes are still on this page." };
      }
      if (res.ok) {
        setDone(true);
        const target = `/admin/products/${res.id}?saved=${Date.now()}`;
        if (isEdit) router.replace(target);
        else router.push(target);
        return;
      }
      submitting.current = false; // failed: the admin can fix things and try again
      setFailure(res.message);
      setErrors(res.fieldErrors ?? {});
      setFailureSeq((n) => n + 1);
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={isEdit ? "Edit product" : "New product"} className="space-y-6">
      {failure && (
        <div ref={summaryRef} tabIndex={-1} role="alert" className="border border-sale p-4 text-sm outline-none!">
          <p className="font-semibold text-sale">{failure}</p>
          {entries.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {entries.map((e) => (
                <li key={e.key}>{e.text}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Panel title="Basic details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" htmlFor="title" error={errors.title} className="sm:col-span-2">
            <Input id="title" name="title" value={state.title} maxLength={120} required aria-invalid={!!errors.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Classic Cotton Tee" />
          </Field>

          <Field
            label="Product URL"
            htmlFor="slug"
            error={errors.slug}
            className="sm:col-span-2"
            hint={isEdit ? "Changing this breaks links people may already have saved or shared." : "Created from the title unless you type your own."}
          >
            <div className="flex">
              <span className="grid place-items-center border border-r-0 border-hairline bg-surface px-3 text-sm text-muted">/product/</span>
              <Input
                id="slug"
                name="slug"
                value={isEdit || state.slugTouched ? state.slug : autoSlug(state)}
                aria-invalid={!!errors.slug}
                onChange={(e) => {
                  const v = e.target.value.toLowerCase().replace(/\s+/g, "-");
                  set({ slug: v, slugTouched: v !== "" });
                }}
                placeholder="created from the title"
              />
            </div>
          </Field>

          <Field label="Category" htmlFor="category" error={errors.category} hint={isEdit ? "Fixed once a product exists: it decides the sizes, size guide and bundle deals." : state.variants.length > 0 ? "Changing the category clears the variant table below." : undefined}>
            <Select id="category" name="category" value={state.category} disabled={isEdit} onChange={(e) => setState((s) => setCategory(s, e.target.value as Category))}>
              {(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Sub-category" htmlFor="subCategory" error={errors.subCategory}>
            <Input id="subCategory" name="subCategory" list="subcategory-options" value={state.subCategory} maxLength={60} required aria-invalid={!!errors.subCategory} onChange={(e) => set({ subCategory: e.target.value })} placeholder="e.g. T-Shirts" />
            <datalist id="subcategory-options">
              {subCategories.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>

          <Field label="Description" htmlFor="description" error={errors.description} className="sm:col-span-2">
            <Textarea id="description" name="description" value={state.description} maxLength={5000} required aria-invalid={!!errors.description} onChange={(e) => set({ description: e.target.value })} className="min-h-32" />
          </Field>

          <Field label="Fabric details" htmlFor="fabricDetails" error={errors.fabricDetails}>
            <Textarea id="fabricDetails" name="fabricDetails" value={state.fabricDetails} maxLength={1000} aria-invalid={!!errors.fabricDetails} onChange={(e) => set({ fabricDetails: e.target.value })} className="min-h-20" placeholder="e.g. 100% combed cotton, 180 gsm" />
          </Field>
          <Field label="Care instructions" htmlFor="careInstructions" error={errors.careInstructions}>
            <Textarea id="careInstructions" name="careInstructions" value={state.careInstructions} maxLength={1000} aria-invalid={!!errors.careInstructions} onChange={(e) => set({ careInstructions: e.target.value })} className="min-h-20" placeholder="e.g. Machine wash cold. Do not bleach." />
          </Field>

          <Field label="Size guide" htmlFor="sizeGuideType" error={errors.sizeGuideType} hint="The chart shoppers see in the “Size guide” drawer.">
            <Select id="sizeGuideType" name="sizeGuideType" value={state.sizeGuideType} onChange={(e) => set({ sizeGuideType: e.target.value as FormState["sizeGuideType"] })}>
              {SIZE_GUIDES_FOR[state.category].map((g) => (
                <option key={g} value={g}>
                  {SIZE_GUIDE_LABEL[g]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Panel>

      <Panel title="Pricing & discount" description="Whole rupees. A sale price applies to every variant unless a variant has its own override price (set in the variants table).">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Regular price (Rs.)" htmlFor="basePrice" error={errors.basePrice}>
            <Input
              id="basePrice"
              name="basePrice"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={state.basePrice}
              required
              aria-invalid={!!errors.basePrice}
              onChange={(e) => {
                set({ basePrice: e.target.value });
                setPct(percentOf(e.target.value, state.salePrice));
              }}
            />
          </Field>
          <Field label="Sale price (Rs.)" htmlFor="salePrice" error={errors.salePrice} hint="Leave empty for no discount.">
            <Input
              id="salePrice"
              name="salePrice"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={state.salePrice}
              aria-invalid={!!errors.salePrice}
              onChange={(e) => {
                set({ salePrice: e.target.value });
                setPct(percentOf(state.basePrice, e.target.value));
              }}
            />
          </Field>
          <Field label="…or % off" htmlFor="percentOff" hint="Works out the sale price for you.">
            <Input
              id="percentOff"
              type="number"
              inputMode="numeric"
              min={1}
              max={99}
              step={1}
              value={pct}
              placeholder="e.g. 20"
              onChange={(e) => {
                const v = e.target.value;
                setPct(v);
                if (v === "") return set({ salePrice: "" });
                const sale = salePriceFromPercent(Number(state.basePrice), Number(v));
                if (sale !== null) set({ salePrice: String(sale) });
              }}
            />
          </Field>
        </div>
        {preview && (
          <p className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <span className="text-muted">Shoppers see</span>
            <span className="text-muted line-through">{formatPrice(preview.base)}</span>
            <span className="font-bold">{formatPrice(preview.sale)}</span>
            <Badge variant="sale">-{preview.percent}% OFF</Badge>
          </p>
        )}
      </Panel>

      <MediaSection state={state} setState={setState} uploadsEnabled={uploadsEnabled} errors={errors} />

      <VariantsSection state={state} setState={setState} errors={errors} />

      <Panel title="Visibility">
        <div className="space-y-4">
          <CheckField id="isActive" checked={state.isActive} onChange={(isActive) => set({ isActive })} label="Active" hint="Visible on the storefront and in search. Untick to hide it (existing orders are unaffected)." />
          <CheckField id="isFeatured" checked={state.isFeatured} onChange={(isFeatured) => set({ isFeatured })} label="Featured" hint="Eligible for featured rows on the homepage." />
        </div>
      </Panel>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-hairline bg-white px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <Button type="submit" disabled={pending || done}>
          {(pending || done) && <Loader2 className="animate-spin" aria-hidden />}
          {pending ? "Saving…" : done ? "Saved" : isEdit ? "Save changes" : "Create product"}
        </Button>
        <Button variant="outline" asChild>
          <Link href="/admin/products">Cancel</Link>
        </Button>
        {removed.count > 0 && (
          <p role="status" className="text-sm font-medium text-sale">
            Saving will delete {removed.count} variant{removed.count === 1 ? "" : "s"}
            {removed.units > 0 ? ` holding ${removed.units} unit${removed.units === 1 ? "" : "s"} of stock` : ""}.
          </p>
        )}
        {dirty && removed.count === 0 && <p className="text-xs text-muted">Unsaved changes</p>}
      </div>
    </form>
  );
}
