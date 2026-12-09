// Client-side model of the product form: plain state in, plain state out. All the fiddly
// behaviour (matrix generation, colour rename/remove, SKU defaults, payload building) lives here
// as pure functions so it can be unit-tested (scripts/verify-product-form.ts) instead of being
// buried in React handlers. Numbers are kept as strings while editing so partial input is legal.

import { discountPercent } from "../pricing";
import type { Category } from "../types";
import type { ProductInput } from "./product-schema";
import type { ProductFormData } from "./product-types";
import { SIZES } from "../constants";
import { SIZE_GUIDES_FOR, colourKey, compareSizes, defaultSizeGuide, normalizeHex, skuFor, slugify, type SizeGuideType } from "./product-utils";

export type ImageDraft = { key: string; url: string; colorName: string; isPrimary: boolean }; // colorName "" = shared by all colours

export type VariantDraft = {
  key: string;
  /** Present for variants that already exist in the database. */
  id?: string;
  colorName: string;
  colorHex: string;
  size: string;
  sku: string;
  /** false → the SKU follows title/colour/size until the admin types one. Existing variants are always "touched". */
  skuTouched: boolean;
  costPrice: string;
  priceOverride: string;
  stockQty: string;
  lowStockThreshold: string;
  /** Orders + purchase lines referencing this variant (existing variants only). */
  usage: number;
};

export type FormState = {
  id?: string;
  title: string;
  slug: string;
  slugTouched: boolean;
  description: string;
  category: Category;
  subCategory: string;
  fabricDetails: string;
  careInstructions: string;
  sizeGuideType: SizeGuideType;
  basePrice: string;
  salePrice: string;
  fabricVideoUrl: string;
  isFeatured: boolean;
  isActive: boolean;
  images: ImageDraft[];
  variants: VariantDraft[];
};

export type Defaults = { costPrice: string; stockQty: string; lowStockThreshold: string };
export const ROW_DEFAULTS: Defaults = { costPrice: "", stockQty: "0", lowStockThreshold: "5" };

export const COLOUR_PRESETS: readonly { name: string; hex: string }[] = [
  { name: "Black", hex: "#111111" },
  { name: "White", hex: "#f4f4f4" },
  { name: "Navy", hex: "#1f2a44" },
  { name: "Grey", hex: "#8a8d91" },
  { name: "Olive", hex: "#6b705c" },
  { name: "Maroon", hex: "#7b1e2b" },
  { name: "Sky Blue", hex: "#8ec5ff" },
  { name: "Pink", hex: "#f6b6c8" },
  { name: "Beige", hex: "#d9c8a9" },
];

let counter = 0;
/** Only call from event handlers / initial state — never during render. */
export const newKey = (): string => `k${Date.now().toString(36)}${(counter++).toString(36)}`;

export type Change = { state: FormState; error?: string; note?: string };

// ───────────────────────────── construction ─────────────────────────────

export function emptyForm(category: Category = "MEN"): FormState {
  return {
    title: "",
    slug: "",
    slugTouched: false,
    description: "",
    category,
    subCategory: "",
    fabricDetails: "",
    careInstructions: "",
    sizeGuideType: defaultSizeGuide(category),
    basePrice: "",
    salePrice: "",
    fabricVideoUrl: "",
    isFeatured: false,
    isActive: true,
    images: [],
    variants: [],
  };
}

export function fromProduct(d: ProductFormData): FormState {
  return {
    id: d.id,
    title: d.title,
    slug: d.slug,
    slugTouched: true,
    description: d.description,
    category: d.category,
    subCategory: d.subCategory,
    fabricDetails: d.fabricDetails,
    careInstructions: d.careInstructions,
    sizeGuideType: d.sizeGuideType as SizeGuideType,
    basePrice: String(d.basePrice),
    salePrice: d.salePrice === null ? "" : String(d.salePrice),
    fabricVideoUrl: d.fabricVideoUrl ?? "",
    isFeatured: d.isFeatured,
    isActive: d.isActive,
    images: d.images.map((i) => ({ key: newKey(), url: i.url, colorName: i.colorName ?? "", isPrimary: i.isPrimary })),
    variants: sortVariants(
      d.variants.map((v) => ({
        key: v.id,
        id: v.id,
        colorName: v.colorName,
        colorHex: v.colorHex,
        size: v.size,
        sku: v.sku,
        skuTouched: true,
        costPrice: String(v.costPrice),
        priceOverride: v.priceOverride === null ? "" : String(v.priceOverride),
        stockQty: String(v.stockQty),
        lowStockThreshold: String(v.lowStockThreshold),
        usage: v.usage,
      })),
    ),
  };
}

// ───────────────────────────── derived values ─────────────────────────────

/** Rows grouped by colour (in order of first appearance), sizes in display order within each colour. */
export function sortVariants(variants: VariantDraft[]): VariantDraft[] {
  const order = new Map<string, number>();
  for (const v of variants) if (!order.has(colourKey(v.colorName))) order.set(colourKey(v.colorName), order.size);
  return [...variants].sort((a, b) => (order.get(colourKey(a.colorName)) ?? 0) - (order.get(colourKey(b.colorName)) ?? 0) || compareSizes(a.size, b.size));
}

export type ColourInfo = { name: string; hex: string; count: number; usage: number };

export function coloursOf(state: FormState): ColourInfo[] {
  const out = new Map<string, ColourInfo>();
  for (const v of state.variants) {
    const k = colourKey(v.colorName);
    const cur = out.get(k);
    if (cur) {
      cur.count++;
      cur.usage += v.usage;
    } else out.set(k, { name: v.colorName, hex: v.colorHex, count: 1, usage: v.usage });
  }
  return [...out.values()];
}

/** The SKU that will be sent: typed/stored value, or a generated one for untouched new rows. */
export function skuOf(state: FormState, v: VariantDraft): string {
  return v.id !== undefined || v.skuTouched ? v.sku : skuFor(state.title, v.colorName, v.size);
}

export const autoSlug = (state: FormState): string => slugify(state.title);

const num = (s: string): number | null => (s.trim() === "" ? null : Number(s));

export function discountPreview(basePrice: string, salePrice: string): { percent: number; sale: number; base: number } | null {
  const base = num(basePrice);
  const sale = num(salePrice);
  if (base === null || sale === null || !Number.isFinite(base) || !Number.isFinite(sale) || sale <= 0 || sale >= base) return null;
  const percent = discountPercent(base, sale);
  return percent > 0 ? { percent, sale, base } : null;
}

/** Existing variants the admin has removed from the table (they are deleted on save). */
export function removedExisting(initial: readonly { id: string; stockQty: number }[], state: FormState): { count: number; units: number } {
  const keep = new Set(state.variants.flatMap((v) => (v.id ? [v.id] : [])));
  const gone = initial.filter((v) => !keep.has(v.id));
  return { count: gone.length, units: gone.reduce((n, v) => n + v.stockQty, 0) };
}

// ───────────────────────────── transitions ─────────────────────────────

export function setCategory(state: FormState, category: Category): FormState {
  if (state.category === category) return state;
  return {
    ...state,
    category,
    sizeGuideType: SIZE_GUIDES_FOR[category].includes(state.sizeGuideType) ? state.sizeGuideType : defaultSizeGuide(category),
    // Unsaved rows were built from the other category's sizes; saved rows can't be here (category is locked on edit).
    variants: state.variants.filter((v) => v.id !== undefined),
    images: state.images.map((i) => (state.variants.some((v) => v.id !== undefined && colourKey(v.colorName) === colourKey(i.colorName)) ? i : { ...i, colorName: "" })),
  };
}

function newRow(state: FormState, colour: { name: string; hex: string }, size: string, d: Defaults): VariantDraft {
  return {
    key: newKey(),
    colorName: colour.name,
    colorHex: colour.hex,
    size,
    sku: "",
    skuTouched: false,
    costPrice: d.costPrice,
    priceOverride: "",
    stockQty: d.stockQty,
    lowStockThreshold: d.lowStockThreshold,
    usage: 0,
  };
}

/** Add a colour (or top up an existing one) with a row for each requested size that is missing. */
export function addColour(state: FormState, input: { name: string; hex: string; sizes: readonly string[]; defaults: Defaults }): Change {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) return { state, error: "Enter a colour name." };
  if (name.length > 30) return { state, error: "Colour names can be up to 30 characters." };
  const hex = normalizeHex(input.hex);
  if (!hex) return { state, error: "Pick a swatch colour." };
  const sizes = input.sizes.filter((s) => (SIZES[state.category] as readonly string[]).includes(s));
  if (sizes.length === 0) return { state, error: "Select at least one size." };

  const existing = coloursOf(state).find((c) => colourKey(c.name) === colourKey(name));
  if (existing && existing.hex.toLowerCase() !== hex) {
    return { state, error: `"${existing.name}" already exists with a different swatch. Change its swatch in the table instead.` };
  }
  const colour = { name: existing?.name ?? name, hex: existing?.hex ?? hex };
  const have = new Set(state.variants.filter((v) => colourKey(v.colorName) === colourKey(colour.name)).map((v) => v.size));
  const additions = sizes.filter((s) => !have.has(s)).map((s) => newRow(state, colour, s, input.defaults));
  if (additions.length === 0) return { state, error: `"${colour.name}" already has every selected size.` };
  return {
    state: { ...state, variants: sortVariants([...state.variants, ...additions]) },
    note: `Added ${additions.length} variant${additions.length === 1 ? "" : "s"} for ${colour.name}.`,
  };
}

/** Make sure every colour in the table has a row for each given size. */
export function fillMissing(state: FormState, sizes: readonly string[], defaults: Defaults): Change {
  const valid = sizes.filter((s) => (SIZES[state.category] as readonly string[]).includes(s));
  const additions: VariantDraft[] = [];
  for (const c of coloursOf(state)) {
    const have = new Set(state.variants.filter((v) => colourKey(v.colorName) === colourKey(c.name)).map((v) => v.size));
    for (const s of valid) if (!have.has(s)) additions.push(newRow(state, c, s, defaults));
  }
  if (additions.length === 0) return { state, note: "Every colour already has every selected size." };
  return { state: { ...state, variants: sortVariants([...state.variants, ...additions]) }, note: `Added ${additions.length} missing variant${additions.length === 1 ? "" : "s"}.` };
}

export function renameColour(state: FormState, from: string, to: string): Change {
  const next = to.trim().replace(/\s+/g, " ");
  if (!next) return { state, error: "A colour needs a name." };
  if (next.length > 30) return { state, error: "Colour names can be up to 30 characters." };
  if (next === from) return { state };
  if (colourKey(next) !== colourKey(from) && coloursOf(state).some((c) => colourKey(c.name) === colourKey(next))) {
    return { state, error: `"${next}" is already a colour on this product.` };
  }
  const same = (n: string) => colourKey(n) === colourKey(from);
  return {
    state: {
      ...state,
      variants: state.variants.map((v) => (same(v.colorName) ? { ...v, colorName: next } : v)),
      images: state.images.map((i) => (same(i.colorName) ? { ...i, colorName: next } : i)),
    },
  };
}

export function setColourHex(state: FormState, name: string, hex: string): FormState {
  const h = normalizeHex(hex);
  if (!h) return state;
  return { ...state, variants: state.variants.map((v) => (colourKey(v.colorName) === colourKey(name) ? { ...v, colorHex: h } : v)) };
}

export function removeColour(state: FormState, name: string): Change {
  const rows = state.variants.filter((v) => colourKey(v.colorName) === colourKey(name));
  if (rows.some((v) => v.usage > 0)) return { state, error: `${name} has variants used by past orders or purchases, so it can't be removed.` };
  return {
    state: {
      ...state,
      variants: state.variants.filter((v) => colourKey(v.colorName) !== colourKey(name)),
      images: state.images.map((i) => (colourKey(i.colorName) === colourKey(name) ? { ...i, colorName: "" } : i)),
    },
  };
}

export function removeVariant(state: FormState, key: string): FormState {
  const row = state.variants.find((v) => v.key === key);
  if (!row || row.usage > 0) return state;
  const variants = state.variants.filter((v) => v.key !== key);
  const stillThere = variants.some((v) => colourKey(v.colorName) === colourKey(row.colorName));
  return {
    ...state,
    variants,
    images: stillThere ? state.images : state.images.map((i) => (colourKey(i.colorName) === colourKey(row.colorName) ? { ...i, colorName: "" } : i)),
  };
}

export function patchVariant(state: FormState, key: string, patch: Partial<VariantDraft>): FormState {
  return { ...state, variants: state.variants.map((v) => (v.key === key ? { ...v, ...patch } : v)) };
}

// images ----------------------------------------------------------------------------------------

export function addImages(state: FormState, urls: readonly string[]): FormState {
  // De-duplicate against what's already there AND within this batch (the widget can report a file twice).
  const seen = new Set(state.images.map((i) => i.url));
  const fresh: string[] = [];
  for (const raw of urls) {
    const u = raw.trim();
    if (u && !seen.has(u)) {
      seen.add(u);
      fresh.push(u);
    }
  }
  if (fresh.length === 0) return state;
  const images = [...state.images, ...fresh.map((url) => ({ key: newKey(), url, colorName: "", isPrimary: false }))];
  if (!images.some((i) => i.isPrimary)) images[0] = { ...images[0]!, isPrimary: true };
  return { ...state, images };
}

export function removeImage(state: FormState, key: string): FormState {
  const images = state.images.filter((i) => i.key !== key);
  if (images.length > 0 && !images.some((i) => i.isPrimary)) images[0] = { ...images[0]!, isPrimary: true };
  return { ...state, images };
}

export function setPrimaryImage(state: FormState, key: string): FormState {
  return { ...state, images: state.images.map((i) => ({ ...i, isPrimary: i.key === key })) };
}

export function moveImage(state: FormState, key: string, delta: -1 | 1): FormState {
  const from = state.images.findIndex((i) => i.key === key);
  const to = from + delta;
  if (from === -1 || to < 0 || to >= state.images.length) return state;
  const images = [...state.images];
  [images[from], images[to]] = [images[to]!, images[from]!];
  return { ...state, images };
}

export function setImageColour(state: FormState, key: string, colorName: string): FormState {
  return { ...state, images: state.images.map((i) => (i.key === key ? { ...i, colorName } : i)) };
}

// ───────────────────────────── payload ─────────────────────────────

/** Exactly what the server action receives. Anything wrong (blank required number, …) is reported by the server schema. */
export function buildPayload(state: FormState): ProductInput {
  return {
    id: state.id,
    title: state.title,
    // New product with an untouched slug: send blank so the server derives AND de-duplicates it.
    slug: state.id !== undefined || state.slugTouched ? state.slug : "",
    description: state.description,
    category: state.category,
    subCategory: state.subCategory,
    fabricDetails: state.fabricDetails,
    careInstructions: state.careInstructions,
    sizeGuideType: state.sizeGuideType,
    basePrice: num(state.basePrice) as unknown as number, // null → "enter a whole number" from the schema
    salePrice: num(state.salePrice),
    fabricVideoUrl: state.fabricVideoUrl.trim() || null,
    isFeatured: state.isFeatured,
    isActive: state.isActive,
    images: state.images.map((i) => ({ url: i.url, colorName: i.colorName || null, isPrimary: i.isPrimary })),
    variants: state.variants.map((v) => ({
      ...(v.id !== undefined ? { id: v.id } : {}),
      sku: skuOf(state, v),
      colorName: v.colorName,
      colorHex: v.colorHex,
      size: v.size,
      costPrice: num(v.costPrice) as unknown as number,
      priceOverride: num(v.priceOverride),
      stockQty: num(v.stockQty) ?? 0,
      lowStockThreshold: num(v.lowStockThreshold) ?? 5,
    })),
  };
}
