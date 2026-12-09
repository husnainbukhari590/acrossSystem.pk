// CSV bulk upload — pure parsing / merging / validation (no DB, no framework).
//
// File format: ONE ROW PER VARIANT (colour × size). Rows sharing a `slug` form one product; product-level
// columns only need to be filled on the first row of a product (repeats are fine if identical).
// Import is ADDITIVE and safe: it never deletes variants, never changes stock of an existing variant
// (stock only moves via orders/purchases) and a blank cell on an existing product means "keep as is".

import Papa from "papaparse";
import { CSV_MAX_ROWS } from "./product-csv-limits";
import { productInputSchema, type ProductInput, type ProductWrite } from "./product-schema";
import { colourKey, defaultSizeGuide, normalizeHex, skuFor, slugify } from "./product-utils";

export const CSV_COLUMNS = [
  "slug",
  "title",
  "category",
  "subCategory",
  "description",
  "fabricDetails",
  "careInstructions",
  "sizeGuideType",
  "basePrice",
  "salePrice",
  "isActive",
  "isFeatured",
  "images",
  "fabricVideo",
  "colorName",
  "colorHex",
  "size",
  "sku",
  "costPrice",
  "priceOverride",
  "stockQty",
  "lowStockThreshold",
] as const;
export type CsvColumn = (typeof CSV_COLUMNS)[number];

const PRODUCT_COLUMNS = [
  "title",
  "category",
  "subCategory",
  "description",
  "fabricDetails",
  "careInstructions",
  "sizeGuideType",
  "basePrice",
  "salePrice",
  "isActive",
  "isFeatured",
  "images",
  "fabricVideo",
] as const satisfies readonly CsvColumn[];
type ProductColumn = (typeof PRODUCT_COLUMNS)[number];

/** Friendly header aliases: lower-cased, letters and digits only. */
const ALIASES: Record<string, CsvColumn> = {
  slug: "slug",
  handle: "slug",
  title: "title",
  name: "title",
  producttitle: "title",
  category: "category",
  subcategory: "subCategory",
  description: "description",
  fabricdetails: "fabricDetails",
  fabric: "fabricDetails",
  careinstructions: "careInstructions",
  care: "careInstructions",
  sizeguidetype: "sizeGuideType",
  sizeguide: "sizeGuideType",
  baseprice: "basePrice",
  regularprice: "basePrice",
  price: "basePrice",
  saleprice: "salePrice",
  isactive: "isActive",
  active: "isActive",
  isfeatured: "isFeatured",
  featured: "isFeatured",
  images: "images",
  image: "images",
  imageurls: "images",
  fabricvideo: "fabricVideo",
  video: "fabricVideo",
  colorname: "colorName",
  colourname: "colorName",
  color: "colorName",
  colour: "colorName",
  colorhex: "colorHex",
  colourhex: "colorHex",
  hex: "colorHex",
  size: "size",
  sku: "sku",
  costprice: "costPrice",
  cost: "costPrice",
  priceoverride: "priceOverride",
  overrideprice: "priceOverride",
  stockqty: "stockQty",
  stock: "stockQty",
  qty: "stockQty",
  lowstockthreshold: "lowStockThreshold",
  lowstock: "lowStockThreshold",
  threshold: "lowStockThreshold",
};

const headerKey = (h: string) => h.replace(/^﻿/, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export const PRODUCT_CSV_TEMPLATE = [
  CSV_COLUMNS.join(","),
  'classic-cotton-tee,Classic Cotton Tee,MEN,T-Shirts,"Soft 180gsm combed cotton tee with a relaxed fit.",100% combed cotton,Machine wash cold. Do not bleach.,MEN_TOPS,1499,1199,true,false,,,Navy,#1f2a44,M,,780,,20,5',
  "classic-cotton-tee,,,,,,,,,,,,,,Navy,#1f2a44,L,,780,,15,5",
  "classic-cotton-tee,,,,,,,,,,,,,,White,#f4f4f4,M,,780,,20,5",
  "classic-cotton-tee,,,,,,,,,,,,,,White,#f4f4f4,L,,780,1099,10,5",
  'soft-romper,Soft Romper,BABIES,Rompers,"Gentle interlock cotton romper with snap buttons.",100% interlock cotton,Wash separately in cold water.,BABY_WEAR,1299,,true,true,,,Sky Blue,#8ec5ff,0-6M,,520,,12,5',
  "soft-romper,,,,,,,,,,,,,,Sky Blue,#8ec5ff,6-12M,,520,,12,5",
].join("\n");

// ───────────────────────────── Parsing ─────────────────────────────

export type CsvIssue = {
  /** Spreadsheet row number (header = row 1). null = the whole file / not tied to a row. */
  row: number | null;
  slug: string | null;
  message: string;
};

export type CsvVariantRow = {
  row: number;
  colorName: string;
  colorHex: string;
  size: string;
  sku: string;
  costPrice: string;
  priceOverride: string;
  stockQty: string;
  lowStockThreshold: string;
};

export type CsvDraft = {
  slug: string;
  /** Spreadsheet rows that belong to this product (first is the "anchor" row). */
  rows: number[];
  /** First non-blank value per product-level column. */
  fields: Partial<Record<ProductColumn, string>>;
  variants: CsvVariantRow[];
};

export type ParsedCsv = {
  drafts: CsvDraft[];
  issues: CsvIssue[];
  warnings: string[];
  dataRows: number;
};

const REQUIRED_COLUMNS: readonly CsvColumn[] = ["colorName", "size", "costPrice"];

export function parseProductCsv(text: string): ParsedCsv {
  const out: ParsedCsv = { drafts: [], issues: [], warnings: [], dataRows: 0 };
  const fileIssue = (message: string) => out.issues.push({ row: null, slug: null, message });

  if (text.trim() === "") {
    fileIssue("The file is empty.");
    return out;
  }

  const parsed = Papa.parse<Record<string, string | undefined>>(text.replace(/^﻿/, ""), {
    header: true,
    skipEmptyLines: false, // keep row numbers aligned with the spreadsheet
    transformHeader: (h) => ALIASES[headerKey(h)] ?? `?${h.trim()}`,
  });

  const fields = (parsed.meta.fields ?? []) as string[];
  const unknown = fields.filter((f) => f.startsWith("?")).map((f) => f.slice(1));
  if (unknown.length) out.warnings.push(`Ignored unrecognised column${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}`);

  const missing: string[] = REQUIRED_COLUMNS.filter((c) => !fields.includes(c));
  if (!fields.includes("slug") && !fields.includes("title")) missing.push("slug (or title)");
  if (missing.length) {
    fileIssue(`Missing required column${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}. Download the template for the exact header.`);
    return out;
  }

  const rows = parsed.data;
  out.dataRows = rows.filter((r) => Object.values(r).some((v) => (v ?? "").trim() !== "")).length;
  if (out.dataRows > CSV_MAX_ROWS) {
    fileIssue(`Too many rows (limit ${CSV_MAX_ROWS.toLocaleString("en-PK")} per file). Split the file and import in batches.`);
    return out;
  }

  // Quote-less commas inside text push cells to the right and silently corrupt data — surface them.
  for (const e of parsed.errors) {
    if (e.code === "TooManyFields" && typeof e.row === "number") {
      out.issues.push({ row: e.row + 2, slug: null, message: "This row has more cells than the header. Wrap any text that contains a comma in double quotes." });
    }
  }

  const byKey = new Map<string, CsvDraft>();
  const conflicted = new Set<string>();

  rows.forEach((raw, index) => {
    const row = index + 2; // header is row 1
    const cell = (c: CsvColumn): string => (raw[c] ?? "").trim();
    if (Object.entries(raw).every(([, v]) => (v ?? "").trim() === "")) return; // blank line

    const slug = cell("slug") ? cell("slug").toLowerCase() : slugify(cell("title"));
    if (!slug) {
      out.issues.push({ row, slug: null, message: "Needs a slug or a title so it can be matched to a product." });
      return;
    }

    let draft = byKey.get(slug);
    if (!draft) {
      draft = { slug, rows: [], fields: {}, variants: [] };
      byKey.set(slug, draft);
      out.drafts.push(draft);
    }
    draft.rows.push(row);

    for (const col of PRODUCT_COLUMNS) {
      const v = cell(col);
      if (v === "") continue;
      const prev = draft.fields[col];
      if (prev === undefined) draft.fields[col] = v;
      else if (prev !== v) {
        conflicted.add(slug);
        out.issues.push({ row, slug, message: `${col} is "${v}" here but "${prev}" on an earlier row of "${slug}". Product-level columns must agree (or stay blank).` });
      }
    }

    draft.variants.push({
      row,
      colorName: cell("colorName"),
      colorHex: cell("colorHex"),
      size: cell("size"),
      sku: cell("sku"),
      costPrice: cell("costPrice"),
      priceOverride: cell("priceOverride"),
      stockQty: cell("stockQty"),
      lowStockThreshold: cell("lowStockThreshold"),
    });
  });

  // Products whose own rows contradict each other are dropped here (their issues are already listed).
  out.drafts = out.drafts.filter((d) => !conflicted.has(d.slug));
  return out;
}

// ───────────────────────────── Merging with the database ─────────────────────────────

/** Plain snapshot of a stored product (what the importer needs to merge against). */
export type ExistingProduct = {
  id: string;
  title: string;
  description: string;
  category: "MEN" | "BABIES";
  subCategory: string;
  fabricDetails: string | null;
  careInstructions: string | null;
  sizeGuideType: string;
  basePrice: number;
  salePrice: number | null;
  fabricVideoUrl: string | null;
  isFeatured: boolean;
  isActive: boolean;
  images: { url: string; colorName: string | null; isPrimary: boolean; sortOrder: number }[];
  variants: {
    id: string;
    sku: string;
    colorName: string;
    colorHex: string;
    size: string;
    costPrice: number;
    priceOverride: number | null;
    lowStockThreshold: number;
  }[];
};

const BOOL_TRUE = new Set(["true", "yes", "y", "1"]);
const BOOL_FALSE = new Set(["false", "no", "n", "0"]);

function parseBool(raw: string | undefined, fallback: boolean): boolean | "invalid" {
  if (raw === undefined || raw === "") return fallback;
  const v = raw.toLowerCase();
  if (BOOL_TRUE.has(v)) return true;
  if (BOOL_FALSE.has(v)) return false;
  return "invalid";
}

/** "1499" / "1,499" → 1499. Anything else (decimals, text) → NaN, which the schema reports. */
function parseWhole(raw: string): number {
  const v = raw.trim();
  if (/^\d+$/.test(v) || /^\d{1,3}(,\d{3})+$/.test(v)) return Number(v.replace(/,/g, ""));
  return Number.NaN;
}

function parseCategory(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (v.startsWith("m")) return "MEN";
  if (v.startsWith("b")) return "BABIES";
  return raw.trim();
}

function parseImages(raw: string): { url: string; colorName: string | null; isPrimary: boolean }[] {
  return raw
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry, i) => {
      const [ref = "", colour = ""] = entry.split("::");
      return { url: ref.trim(), colorName: colour.trim() || null, isPrimary: i === 0 };
    });
}

export type BuiltProduct = {
  input: ProductInput;
  /** Spreadsheet row per entry of input.variants (null = untouched existing variant). */
  variantRows: (number | null)[];
  /** Cell-level problems found while converting (booleans); reported alongside schema errors. */
  issues: CsvIssue[];
};

export function buildProductInput(draft: CsvDraft, existing: ExistingProduct | null): BuiltProduct {
  const issues: CsvIssue[] = [];
  const anchor = draft.rows[0] ?? null;
  const f = draft.fields;

  const isActive = parseBool(f.isActive, existing?.isActive ?? true);
  const isFeatured = parseBool(f.isFeatured, existing?.isFeatured ?? false);
  if (isActive === "invalid") issues.push({ row: anchor, slug: draft.slug, message: `isActive: use true or false (got "${f.isActive}")` });
  if (isFeatured === "invalid") issues.push({ row: anchor, slug: draft.slug, message: `isFeatured: use true or false (got "${f.isFeatured}")` });

  const category = f.category !== undefined ? parseCategory(f.category) : (existing?.category ?? "");

  // Existing variants carry over untouched; CSV rows then update or add on top.
  const merged: ProductInput["variants"] = (existing?.variants ?? []).map((v) => ({
    id: v.id,
    sku: v.sku,
    colorName: v.colorName,
    colorHex: v.colorHex,
    size: v.size,
    costPrice: v.costPrice,
    priceOverride: v.priceOverride,
    stockQty: 0, // ignored for existing variants
    lowStockThreshold: v.lowStockThreshold,
  }));
  const variantRows: (number | null)[] = merged.map(() => null);
  const indexOf = new Map<string, number>(merged.map((v, i) => [`${colourKey(v.colorName)}|${v.size}`, i]));

  for (const row of draft.variants) {
    const size = row.size.toUpperCase();
    const hex = row.colorHex === "" ? null : (normalizeHex(row.colorHex) ?? row.colorHex);
    const at = indexOf.get(`${colourKey(row.colorName)}|${size}`);
    if (at !== undefined && merged[at]?.id !== undefined) {
      // Existing variant: update cost / SKU / override / threshold; leave stock alone.
      const earlier = variantRows[at];
      if (earlier !== null && earlier !== undefined) {
        issues.push({ row: row.row, slug: draft.slug, message: `${row.colorName} / ${size} appears twice (also on row ${earlier}).` });
        continue;
      }
      const cur = merged[at]!;
      merged[at] = {
        ...cur,
        sku: row.sku || cur.sku,
        colorHex: hex ?? cur.colorHex,
        costPrice: row.costPrice === "" ? cur.costPrice : parseWhole(row.costPrice),
        priceOverride: row.priceOverride === "" ? cur.priceOverride : parseWhole(row.priceOverride),
        lowStockThreshold: row.lowStockThreshold === "" ? cur.lowStockThreshold : parseWhole(row.lowStockThreshold),
      };
      variantRows[at] = row.row;
    } else {
      const colour = row.colorName;
      // A brand-new colour with no swatch can't be shown on the storefront — require it (schema reports it).
      const sameColour = merged.find((v) => colourKey(v.colorName) === colourKey(colour));
      merged.push({
        sku: row.sku || skuFor(draft.slug, colour, size),
        colorName: colour,
        colorHex: hex ?? sameColour?.colorHex ?? "",
        size,
        costPrice: row.costPrice === "" ? Number.NaN : parseWhole(row.costPrice),
        priceOverride: row.priceOverride === "" ? null : parseWhole(row.priceOverride),
        stockQty: row.stockQty === "" ? 0 : parseWhole(row.stockQty),
        lowStockThreshold: row.lowStockThreshold === "" ? 5 : parseWhole(row.lowStockThreshold),
      });
      variantRows.push(row.row);
      indexOf.set(`${colourKey(colour)}|${size}`, merged.length - 1);
    }
  }

  const images =
    f.images !== undefined
      ? parseImages(f.images)
      : (existing?.images ?? []).map((i) => ({ url: i.url, colorName: i.colorName, isPrimary: i.isPrimary }));

  const sizeGuide = f.sizeGuideType?.toUpperCase() ?? existing?.sizeGuideType;
  const input: ProductInput = {
    id: existing?.id,
    title: f.title ?? existing?.title ?? "",
    slug: draft.slug,
    description: f.description ?? existing?.description ?? "",
    category: category as ProductInput["category"],
    subCategory: f.subCategory ?? existing?.subCategory ?? "",
    fabricDetails: f.fabricDetails ?? existing?.fabricDetails ?? null,
    careInstructions: f.careInstructions ?? existing?.careInstructions ?? null,
    sizeGuideType: (sizeGuide ?? (category === "MEN" || category === "BABIES" ? defaultSizeGuide(category) : "")) as ProductInput["sizeGuideType"],
    basePrice: f.basePrice !== undefined ? parseWhole(f.basePrice) : (existing?.basePrice ?? Number.NaN),
    salePrice: f.salePrice !== undefined ? parseWhole(f.salePrice) : (existing?.salePrice ?? null),
    fabricVideoUrl: f.fabricVideo ?? existing?.fabricVideoUrl ?? null,
    isActive: isActive === "invalid" ? true : isActive,
    isFeatured: isFeatured === "invalid" ? false : isFeatured,
    images,
    variants: merged,
  };
  return { input, variantRows, issues };
}

export type ValidatedDraft =
  | { ok: true; slug: string; title: string; existingId: string | null; write: ProductWrite; variantRows: (number | null)[]; rows: number[] }
  | { ok: false; slug: string; issues: CsvIssue[] };

/** Merge + schema-validate one draft, mapping every schema error back to a spreadsheet row. */
export function validateDraft(draft: CsvDraft, existing: ExistingProduct | null): ValidatedDraft {
  const built = buildProductInput(draft, existing);
  const parsed = productInputSchema.safeParse(built.input);
  const anchor = draft.rows[0] ?? null;
  if (built.issues.length === 0 && parsed.success) {
    return { ok: true, slug: draft.slug, title: parsed.data.title, existingId: existing?.id ?? null, write: parsed.data, variantRows: built.variantRows, rows: draft.rows };
  }
  const issues = [...built.issues];
  if (!parsed.success) {
    const seen = new Set<string>();
    for (const issue of parsed.error.issues) {
      const [head, index] = issue.path;
      const row =
        head === "variants" && typeof index === "number" ? (built.variantRows[index] ?? anchor) : anchor;
      const key = `${row}|${issue.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issues.push({ row, slug: draft.slug, message: issue.message });
    }
  }
  return { ok: false, slug: draft.slug, issues };
}
