// Admin product catalogue: list / read / save / CSV import against PostgreSQL.
//
// Deliberately NOT marked `server-only` (same as lib/inventory.ts) so the integration script
// scripts/verify-products.ts can exercise it directly. It imports Prisma, so a client import fails the build.
//
// Stock rules enforced here:
//   • An existing variant's `stockQty` is NEVER written by a product save — it only moves through
//     orders / purchases (lib/inventory.ts). A stale edit form therefore can't overwrite live stock.
//   • Opening stock is accepted only for variants being created in the same save (no concurrent
//     access to a row that doesn't exist yet).
//   • A variant that appears in any order or purchase can't be deleted (the FK is RESTRICT too).

import { Prisma } from "@prisma/client";
import { getBlurDataUrl } from "../blur";
import type { Category } from "../types";
import { prisma } from "../prisma";
import { CSV_MAX_PRODUCTS } from "./product-csv-limits";
import { parseProductCsv, validateDraft, type CsvIssue, type ExistingProduct } from "./product-csv";
import type { AdminProductRow, ProductFormData } from "./product-types";
import type { ProductWrite } from "./product-schema";
import { slugify } from "./product-utils";

export type { AdminProductRow, ProductFormData } from "./product-types";

const TX_OPTIONS = { maxWait: 5_000, timeout: 20_000 } as const;

// ───────────────────────────── Reads ─────────────────────────────

export type ProductListFilter = { category?: Category; status?: "active" | "hidden" };
export const PRODUCT_LIST_CAP = 1000;

export async function listAdminProducts(filter: ProductListFilter = {}): Promise<{ rows: AdminProductRow[]; truncated: boolean }> {
  const products = await prisma.product.findMany({
    where: {
      ...(filter.category ? { category: filter.category } : {}),
      ...(filter.status === "active" ? { isActive: true } : filter.status === "hidden" ? { isActive: false } : {}),
    },
    orderBy: { updatedAt: "desc" },
    take: PRODUCT_LIST_CAP + 1,
    select: {
      id: true,
      title: true,
      slug: true,
      category: true,
      subCategory: true,
      basePrice: true,
      salePrice: true,
      isActive: true,
      isFeatured: true,
      updatedAt: true,
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { url: true } },
      variants: { select: { stockQty: true, lowStockThreshold: true } },
    },
  });
  const truncated = products.length > PRODUCT_LIST_CAP;
  const rows = products.slice(0, PRODUCT_LIST_CAP).map((p) => ({
    id: p.id,
    title: p.title,
    slug: p.slug,
    category: p.category,
    subCategory: p.subCategory,
    basePrice: p.basePrice,
    salePrice: p.salePrice,
    isActive: p.isActive,
    isFeatured: p.isFeatured,
    image: p.images[0]?.url ?? null,
    variantCount: p.variants.length,
    totalStock: p.variants.reduce((n, v) => n + v.stockQty, 0),
    lowCount: p.variants.filter((v) => v.stockQty <= v.lowStockThreshold).length,
    outCount: p.variants.filter((v) => v.stockQty === 0).length,
    updatedAt: p.updatedAt.toISOString(),
  }));
  return { rows, truncated };
}

export async function getAdminProduct(id: string): Promise<ProductFormData | null> {
  const p = await prisma.product.findUnique({
    where: { id },
    include: {
      images: { orderBy: { sortOrder: "asc" } },
      variants: { orderBy: { id: "asc" }, include: { _count: { select: { orderItems: true, purchaseItems: true } } } },
    },
  });
  if (!p) return null;
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    description: p.description,
    category: p.category,
    subCategory: p.subCategory,
    fabricDetails: p.fabricDetails ?? "",
    careInstructions: p.careInstructions ?? "",
    sizeGuideType: p.sizeGuideType,
    basePrice: p.basePrice,
    salePrice: p.salePrice,
    fabricVideoUrl: p.fabricVideoUrl,
    isFeatured: p.isFeatured,
    isActive: p.isActive,
    images: p.images.map((i) => ({ url: i.url, colorName: i.colorName, isPrimary: i.isPrimary })),
    variants: p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      colorName: v.colorName,
      colorHex: v.colorHex,
      size: v.size,
      costPrice: v.costPrice,
      priceOverride: v.priceOverride,
      stockQty: v.stockQty,
      lowStockThreshold: v.lowStockThreshold,
      usage: v._count.orderItems + v._count.purchaseItems,
    })),
    updatedAt: p.updatedAt.toISOString(),
  };
}

/** Existing sub-categories, offered as suggestions so spellings stay consistent. */
export async function listSubCategories(): Promise<string[]> {
  const rows = await prisma.product.findMany({ distinct: ["subCategory"], select: { subCategory: true }, orderBy: { subCategory: "asc" } });
  return rows.map((r) => r.subCategory);
}

// ───────────────────────────── Save ─────────────────────────────

/** A failure the admin can act on; `fieldErrors` keys use the same paths as the schema ("variants.2.sku"). */
export class ProductSaveError extends Error {
  constructor(
    message: string,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "ProductSaveError";
  }
}

export type SaveOutcome = {
  id: string;
  slug: string;
  created: boolean;
  variantsCreated: number;
  variantsUpdated: number;
  variantsDeleted: number;
};

export type SaveOptions = {
  /** Run every check and the real writes, then roll back. Used by the CSV preview. */
  dryRun?: boolean;
  /** Skip fetching blur placeholders (previews, or when an import has used up its time budget). */
  skipBlur?: boolean;
};

class DryRunRollback extends Error {
  constructor(readonly outcome: SaveOutcome) {
    super("dry run");
  }
}

async function availableSlug(base: string): Promise<string> {
  const taken = new Set(
    (await prisma.product.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } })).map((r) => r.slug),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  return `${base}-${Date.now().toString(36)}`;
}

function translatePrismaError(e: unknown): unknown {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError)) return e;
  const target = Array.isArray(e.meta?.target) ? e.meta.target.join(",") : String(e.meta?.target ?? "");
  if (e.code === "P2002") {
    if (target.includes("slug")) return new ProductSaveError("That URL is already used by another product.", { slug: "That URL is already used by another product" });
    if (target.includes("sku")) return new ProductSaveError("A SKU on this product was just taken by another product. Change it and save again.");
    return new ProductSaveError("Two variants share the same colour and size. Each colour/size pair can only appear once.");
  }
  if (e.code === "P2025") return new ProductSaveError("This product (or one of its variants) no longer exists. Reload the page and try again.");
  if (e.code === "P2003") return new ProductSaveError("A variant you removed is still referenced by an order or purchase, so it can't be deleted.");
  return e;
}

/**
 * Create or update a product (validated input in, atomic write out). When the slug was derived
 * from the title and another request grabbed it first, we simply derive the next free one.
 */
export async function saveProduct(input: ProductWrite, opts: SaveOptions = {}): Promise<SaveOutcome> {
  const autoSlug = input.id === undefined && input.slug === null;
  for (let attempt = 1; ; attempt++) {
    try {
      return await saveProductOnce(input, opts);
    } catch (e) {
      const slugRace = autoSlug && e instanceof ProductSaveError && e.fieldErrors?.slug !== undefined;
      if (!slugRace || attempt >= 4) throw e;
    }
  }
}

async function saveProductOnce(input: ProductWrite, opts: SaveOptions): Promise<SaveOutcome> {
  const productId = input.id;
  const isEdit = productId !== undefined;

  // ── 1. Slug (derived + de-duplicated on create; kept on edit unless changed explicitly) ──
  let slug: string;
  if (isEdit) {
    const current = await prisma.product.findUnique({ where: { id: productId }, select: { slug: true } });
    if (!current) throw new ProductSaveError("This product no longer exists. It may have been removed in another tab.");
    slug = input.slug ?? current.slug;
  } else {
    slug = input.slug ?? (await availableSlug(slugify(input.title) || "product"));
  }
  const clash = await prisma.product.findUnique({ where: { slug }, select: { id: true } });
  if (clash && clash.id !== productId) {
    throw new ProductSaveError("That URL is already used by another product.", { slug: "That URL is already used by another product" });
  }

  // ── 2. SKUs are globally unique — say exactly which product owns a clashing one ──
  const takenSkus = await prisma.productVariant.findMany({
    where: { sku: { in: input.variants.map((v) => v.sku) }, ...(isEdit ? { productId: { not: productId } } : {}) },
    select: { sku: true, product: { select: { title: true } } },
  });
  if (takenSkus.length > 0) {
    const owner = new Map(takenSkus.map((t) => [t.sku, t.product.title]));
    const fieldErrors: Record<string, string> = {};
    input.variants.forEach((v, i) => {
      const who = owner.get(v.sku);
      if (who) fieldErrors[`variants.${i}.sku`] = `SKU ${v.sku} is already used by "${who}"`;
    });
    throw new ProductSaveError("Some SKUs are already used by other products.", fieldErrors);
  }

  // ── 3. Blur placeholders (network) — only for images we haven't seen, never inside the DB transaction ──
  const known = new Map<string, string>();
  if (isEdit) {
    for (const i of await prisma.productImage.findMany({ where: { productId }, select: { url: true, blurDataUrl: true } })) {
      if (i.blurDataUrl) known.set(i.url, i.blurDataUrl);
    }
  }
  const blurs = await Promise.all(
    input.images.map(async (img) => known.get(img.url) ?? (opts.skipBlur || opts.dryRun ? null : await getBlurDataUrl(img.url))),
  );
  const imageRows = input.images.map((img, i) => ({
    url: img.url,
    colorName: img.colorName,
    isPrimary: img.isPrimary,
    sortOrder: img.sortOrder,
    blurDataUrl: blurs[i] ?? null,
  }));

  const productFields = {
    title: input.title,
    slug,
    description: input.description,
    category: input.category,
    subCategory: input.subCategory,
    fabricDetails: input.fabricDetails,
    careInstructions: input.careInstructions,
    sizeGuideType: input.sizeGuideType,
    basePrice: input.basePrice,
    salePrice: input.salePrice,
    fabricVideoUrl: input.fabricVideoUrl,
    isFeatured: input.isFeatured,
    isActive: input.isActive,
  };

  // ── 4. One transaction: product + variants + images all land, or none do ──
  try {
    return await prisma.$transaction(async (tx) => {
      let outcome: SaveOutcome;

      if (!isEdit) {
        const created = await tx.product.create({
          data: {
            ...productFields,
            images: { create: imageRows },
            variants: {
              create: input.variants.map((v) => ({
                sku: v.sku,
                colorName: v.colorName,
                colorHex: v.colorHex,
                size: v.size,
                costPrice: v.costPrice,
                priceOverride: v.priceOverride,
                stockQty: v.stockQty, // opening stock — row is brand new, nobody else can touch it yet
                lowStockThreshold: v.lowStockThreshold,
              })),
            },
          },
          select: { id: true, slug: true },
        });
        outcome = { id: created.id, slug: created.slug, created: true, variantsCreated: input.variants.length, variantsUpdated: 0, variantsDeleted: 0 };
      } else {
        // Serialise concurrent saves of the SAME product (two admins, or a double-submit). Without this, two
        // delete-then-insert image rewrites can interleave under READ COMMITTED and leave duplicates, and each
        // would decide what to delete from a stale read. NO KEY UPDATE conflicts with itself but not with the
        // key-share locks checkouts take, so customers are never blocked by an admin save.
        await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${productId} FOR NO KEY UPDATE`;

        const existing = await tx.productVariant.findMany({
          where: { productId },
          select: { id: true, colorName: true, size: true, _count: { select: { orderItems: true, purchaseItems: true } } },
        });
        const existingIds = new Set(existing.map((v) => v.id));
        const stale = input.variants.findIndex((v) => v.id !== undefined && !existingIds.has(v.id));
        if (stale !== -1) {
          throw new ProductSaveError("A variant on this page was removed elsewhere. Reload the page to continue.", {
            [`variants.${stale}.id`]: "This variant no longer exists",
          });
        }

        const keep = new Set(input.variants.flatMap((v) => (v.id ? [v.id] : [])));
        const removed = existing.filter((v) => !keep.has(v.id));
        const blocked = removed.filter((v) => v._count.orderItems + v._count.purchaseItems > 0);
        if (blocked.length > 0) {
          throw new ProductSaveError(
            `Can't remove ${blocked.map((v) => `${v.colorName} / ${v.size}`).join(", ")}: already used by past orders or purchases. Keep ${blocked.length === 1 ? "it" : "them"}, or hide the whole product instead.`,
          );
        }

        await tx.product.update({ where: { id: productId }, data: productFields });

        if (removed.length > 0) await tx.productVariant.deleteMany({ where: { id: { in: removed.map((v) => v.id) } } });

        // Id order = the same lock order lib/inventory.ts uses, so a concurrent checkout can't deadlock with us.
        const updates = input.variants.filter((v) => v.id !== undefined).sort((a, b) => a.id!.localeCompare(b.id!));
        for (const v of updates) {
          await tx.productVariant.update({
            where: { id: v.id },
            // NOTE: no stockQty here — see the file header.
            data: {
              sku: v.sku,
              colorName: v.colorName,
              colorHex: v.colorHex,
              size: v.size,
              costPrice: v.costPrice,
              priceOverride: v.priceOverride,
              lowStockThreshold: v.lowStockThreshold,
            },
          });
        }

        const fresh = input.variants.filter((v) => v.id === undefined);
        if (fresh.length > 0) {
          await tx.productVariant.createMany({
            data: fresh.map((v) => ({
              productId: productId!,
              sku: v.sku,
              colorName: v.colorName,
              colorHex: v.colorHex,
              size: v.size,
              costPrice: v.costPrice,
              priceOverride: v.priceOverride,
              stockQty: v.stockQty,
              lowStockThreshold: v.lowStockThreshold,
            })),
          });
        }

        await tx.productImage.deleteMany({ where: { productId } });
        if (imageRows.length > 0) await tx.productImage.createMany({ data: imageRows.map((r) => ({ ...r, productId: productId! })) });

        outcome = { id: productId!, slug, created: false, variantsCreated: fresh.length, variantsUpdated: updates.length, variantsDeleted: removed.length };
      }

      if (opts.dryRun) throw new DryRunRollback(outcome);
      return outcome;
    }, TX_OPTIONS);
  } catch (e) {
    if (e instanceof DryRunRollback) return e.outcome;
    throw translatePrismaError(e);
  }
}

// ───────────────────────────── CSV import ─────────────────────────────

export type ImportProductResult = {
  slug: string;
  title: string | null;
  status: "created" | "updated" | "error";
  /** Variants in the file for this product (not counting untouched existing ones). */
  fileVariants: number;
  newVariants: number;
  rows: number[];
  issues: CsvIssue[];
};

export type ImportReport = {
  committed: boolean;
  dataRows: number;
  warnings: string[];
  /** Problems with the file as a whole, or rows that couldn't be assigned to a product. */
  fileIssues: CsvIssue[];
  products: ImportProductResult[];
  totals: { created: number; updated: number; failed: number };
};

function snapshot(p: Prisma.ProductGetPayload<{ include: { images: true; variants: true } }>): ExistingProduct {
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    category: p.category,
    subCategory: p.subCategory,
    fabricDetails: p.fabricDetails,
    careInstructions: p.careInstructions,
    sizeGuideType: p.sizeGuideType,
    basePrice: p.basePrice,
    salePrice: p.salePrice,
    fabricVideoUrl: p.fabricVideoUrl,
    isFeatured: p.isFeatured,
    isActive: p.isActive,
    images: [...p.images].sort((a, b) => a.sortOrder - b.sortOrder).map((i) => ({ url: i.url, colorName: i.colorName, isPrimary: i.isPrimary, sortOrder: i.sortOrder })),
    variants: p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      colorName: v.colorName,
      colorHex: v.colorHex,
      size: v.size,
      costPrice: v.costPrice,
      priceOverride: v.priceOverride,
      lowStockThreshold: v.lowStockThreshold,
    })),
  };
}

const BLUR_TIME_BUDGET_MS = 20_000;

/**
 * Parse → merge with what's stored → validate → (optionally) write, one transaction per product.
 * `commit: false` runs the identical code and rolls every product back, so the preview can't disagree with the import.
 * Products are independent: one bad product never blocks the good ones.
 */
export async function importProductsFromCsv(text: string, commit: boolean): Promise<ImportReport> {
  const parsed = parseProductCsv(text);
  const report: ImportReport = {
    committed: commit,
    dataRows: parsed.dataRows,
    warnings: parsed.warnings,
    fileIssues: [...parsed.issues],
    products: [],
    totals: { created: 0, updated: 0, failed: 0 },
  };
  if (parsed.drafts.length > CSV_MAX_PRODUCTS) {
    report.fileIssues.push({ row: null, slug: null, message: `Too many products in one file (${parsed.drafts.length}; limit ${CSV_MAX_PRODUCTS}). Split the file and import in batches.` });
    return report;
  }
  if (parsed.drafts.length === 0) {
    if (report.fileIssues.length === 0) report.fileIssues.push({ row: null, slug: null, message: "No product rows found in the file." });
    return report;
  }

  const stored = await prisma.product.findMany({
    where: { slug: { in: parsed.drafts.map((d) => d.slug) } },
    include: { images: true, variants: true },
  });
  const bySlug = new Map(stored.map((p) => [p.slug, p]));
  const started = Date.now();

  for (const draft of parsed.drafts) {
    const row = bySlug.get(draft.slug);
    const validated = validateDraft(draft, row ? snapshot(row) : null);
    const base = {
      slug: draft.slug,
      rows: draft.rows,
      fileVariants: draft.variants.length,
    };

    if (!validated.ok) {
      report.products.push({ ...base, title: row?.title ?? draft.fields.title ?? null, status: "error", newVariants: 0, issues: validated.issues });
      report.totals.failed++;
      continue;
    }

    try {
      const out = await saveProduct(validated.write, { dryRun: !commit, skipBlur: Date.now() - started > BLUR_TIME_BUDGET_MS });
      report.products.push({ ...base, title: validated.title, status: out.created ? "created" : "updated", newVariants: out.variantsCreated, issues: [] });
      if (out.created) report.totals.created++;
      else report.totals.updated++;
    } catch (e) {
      if (!(e instanceof ProductSaveError)) throw e;
      // Map "variants.N.sku"-style keys back to the spreadsheet row that produced variant N.
      const issues: CsvIssue[] = Object.entries(e.fieldErrors ?? {}).map(([key, message]) => {
        const m = /^variants\.(\d+)\./.exec(key);
        const at = m ? validated.variantRows[Number(m[1])] : null;
        return { row: at ?? draft.rows[0] ?? null, slug: draft.slug, message };
      });
      if (issues.length === 0) issues.push({ row: draft.rows[0] ?? null, slug: draft.slug, message: e.message });
      report.products.push({ ...base, title: validated.title, status: "error", newVariants: 0, issues });
      report.totals.failed++;
    }
  }
  return report;
}
