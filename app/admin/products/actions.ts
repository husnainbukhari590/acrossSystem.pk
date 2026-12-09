"use server";

import { denyUnlessAdmin } from "@/lib/admin/guard";
import { revalidateStorefront } from "@/lib/admin/revalidate";
import { CSV_MAX_BYTES } from "@/lib/admin/product-csv-limits";
import { issuesToFieldErrors, productInputSchema } from "@/lib/admin/product-schema";
import { ProductSaveError, importProductsFromCsv, saveProduct, type ImportReport } from "@/lib/admin/products";

export type SaveProductResult =
  | { ok: true; id: string; slug: string; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

/** Create or update a product. The payload is untrusted: it is fully re-validated here. */
export async function saveProductAction(raw: unknown): Promise<SaveProductResult> {
  const denied = await denyUnlessAdmin();
  if (denied) return denied;

  const parsed = productInputSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, message: "Please fix the highlighted fields.", fieldErrors: issuesToFieldErrors(parsed.error) };
  }
  try {
    const out = await saveProduct(parsed.data);
    revalidateStorefront();
    return { ok: true, id: out.id, slug: out.slug, message: out.created ? "Product created." : "Changes saved." };
  } catch (e) {
    if (e instanceof ProductSaveError) return { ok: false, message: e.message, fieldErrors: e.fieldErrors };
    console.error("saveProductAction failed", e);
    return { ok: false, message: "Something went wrong while saving. Nothing was changed — please try again." };
  }
}

export type ImportResult = { ok: true; report: ImportReport } | { ok: false; message: string };

/** `commit: false` previews (identical logic, rolled back); `commit: true` imports. */
export async function importProductsAction(csv: unknown, commit: unknown): Promise<ImportResult> {
  const denied = await denyUnlessAdmin();
  if (denied) return denied;

  if (typeof csv !== "string") return { ok: false, message: "We couldn't read that file. Please choose a .csv file." };
  if (Buffer.byteLength(csv, "utf8") > CSV_MAX_BYTES) {
    return { ok: false, message: `That file is too large (limit ${Math.round(CSV_MAX_BYTES / 1024)} KB). Split it into smaller files.` };
  }
  try {
    const report = await importProductsFromCsv(csv, commit === true);
    if (report.committed && report.totals.created + report.totals.updated > 0) revalidateStorefront();
    return { ok: true, report };
  } catch (e) {
    console.error("importProductsAction failed", e);
    return { ok: false, message: "The import failed unexpectedly. Nothing from the failing product was saved — try again, or split the file." };
  }
}
