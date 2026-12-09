// Pure checks for the product form's state model (matrix generation, colour edits, payload).
//   npm run verify:product-form
import {
  ROW_DEFAULTS,
  addColour,
  addImages,
  buildPayload,
  coloursOf,
  discountPreview,
  emptyForm,
  fillMissing,
  fromProduct,
  moveImage,
  patchVariant,
  removeColour,
  removeImage,
  removeVariant,
  removedExisting,
  renameColour,
  setCategory,
  setColourHex,
  setImageColour,
  setPrimaryImage,
  skuOf,
  type FormState,
} from "../lib/admin/product-form-model";
import { productInputSchema } from "../lib/admin/product-schema";
import type { ProductFormData } from "../lib/admin/product-types";

let n = 0;
function eq(actual: unknown, expected: unknown, name: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error("✗", name, "\n  got     ", JSON.stringify(actual), "\n  expected", JSON.stringify(expected));
    process.exit(1);
  }
  n++;
  console.log("✓", name);
}
function truthy(cond: unknown, name: string, detail?: unknown) {
  if (!cond) {
    console.error("✗", name, detail === undefined ? "" : JSON.stringify(detail));
    process.exit(1);
  }
  n++;
  console.log("✓", name);
}

const D = { ...ROW_DEFAULTS, costPrice: "400", stockQty: "10" };
const rows = (s: FormState) => s.variants.map((v) => `${v.colorName}/${v.size}`);

let s = { ...emptyForm("MEN"), title: "Classic Cotton Tee" };
eq(buildPayload(s).slug, "", "new product with untouched slug sends a blank slug (server derives + de-duplicates)");

// ───────── matrix ─────────
let c = addColour(s, { name: "  Navy ", hex: "#1F2A44", sizes: ["M", "S"], defaults: D });
truthy(!c.error && c.note === "Added 2 variants for Navy.", "addColour: first colour adds a row per size", c);
s = c.state;
eq(rows(s), ["Navy/S", "Navy/M"], "addColour: rows come out in size order");
c = addColour(s, { name: "White", hex: "#f4f4f4", sizes: ["S", "M"], defaults: D });
s = c.state;
eq(rows(s), ["Navy/S", "Navy/M", "White/S", "White/M"], "addColour: rows stay grouped by colour");
eq(s.variants.map((v) => [v.costPrice, v.stockQty, v.lowStockThreshold]).at(0), ["400", "10", "5"], "addColour: defaults applied to new rows");
eq(s.variants.map((v) => skuOf(s, v)), ["CCT-NAV-S", "CCT-NAV-M", "CCT-WHI-S", "CCT-WHI-M"], "SKUs are generated from title / colour / size");

c = addColour(s, { name: "navy", hex: "#1f2a44", sizes: ["S", "M", "L"], defaults: D });
truthy(!c.error && c.note === "Added 1 variant for Navy.", "addColour: existing colour (any case) is topped up with only the missing size", c);
eq(rows(c.state), ["Navy/S", "Navy/M", "Navy/L", "White/S", "White/M"], "addColour: top-up keeps the original spelling and grouping");
s = c.state;
truthy(addColour(s, { name: "Navy", hex: "#1f2a44", sizes: ["S"], defaults: D }).error?.includes("already has every selected size"), "addColour: nothing to add is explained");
truthy(addColour(s, { name: "Navy", hex: "#000000", sizes: ["XL"], defaults: D }).error?.includes("different swatch"), "addColour: same colour with another swatch is refused");
truthy(addColour(s, { name: "Red", hex: "red", sizes: ["S"], defaults: D }).error === "Pick a swatch colour.", "addColour: invalid swatch refused");
truthy(addColour(s, { name: "", hex: "#ff0000", sizes: ["S"], defaults: D }).error === "Enter a colour name.", "addColour: blank name refused");
truthy(addColour(s, { name: "Red", hex: "#ff0000", sizes: ["0-6M"], defaults: D }).error === "Select at least one size.", "addColour: sizes from the other category are ignored");

c = fillMissing(s, ["S", "M", "L", "XL"], D);
eq(rows(c.state), ["Navy/S", "Navy/M", "Navy/L", "Navy/XL", "White/S", "White/M", "White/L", "White/XL"], "fillMissing: every colour gets every size");
truthy(fillMissing(c.state, ["S", "M"], D).note === "Every colour already has every selected size.", "fillMissing: no-op explained");
s = c.state;

// ───────── colour edits ─────────
const withImages: FormState = { ...s, images: [{ key: "i1", url: "p/a", colorName: "Navy", isPrimary: true }, { key: "i2", url: "p/b", colorName: "White", isPrimary: false }] };
c = renameColour(withImages, "Navy", "Midnight");
eq([c.state.variants.filter((v) => v.colorName === "Midnight").length, c.state.images[0]?.colorName], [4, "Midnight"], "renameColour: variants AND image tags follow the new name");
truthy(renameColour(withImages, "Navy", "white").error?.includes("already a colour"), "renameColour: collision with another colour refused");
eq(renameColour(withImages, "Navy", "NAVY").state.variants[0]?.colorName, "NAVY", "renameColour: re-casing the same colour is allowed");
truthy(renameColour(withImages, "Navy", " ").error === "A colour needs a name.", "renameColour: blank refused");
eq(coloursOf(setColourHex(withImages, "white", "#fff")).find((x) => x.name === "White")?.hex, "#ffffff", "setColourHex: normalised and applied to every size of the colour");

const used = patchVariant(withImages, withImages.variants[0]!.key, { usage: 3 });
truthy(removeColour(used, "Navy").error?.includes("can't be removed"), "removeColour: refused when a variant has order/purchase history");
eq(removeVariant(used, used.variants[0]!.key).variants.length, used.variants.length, "removeVariant: refused for a used variant (state unchanged)");
c = removeColour(withImages, "Navy");
eq([rows(c.state).every((r) => r.startsWith("White")), c.state.images[0]?.colorName], [true, ""], "removeColour: rows gone and its images become shared");
let one = removeVariant(withImages, withImages.variants.find((v) => v.colorName === "White" && v.size === "S")!.key);
eq(one.variants.length, withImages.variants.length - 1, "removeVariant: removes just that row");
eq(one.images[1]?.colorName, "White", "removeVariant: image tag kept while the colour still has rows");

// ───────── category ─────────
const babies = setCategory({ ...s, sizeGuideType: "MEN_BOTTOMS" }, "BABIES");
eq([babies.category, babies.sizeGuideType, babies.variants.length], ["BABIES", "BABY_WEAR", 0], "setCategory: guide switches and unsaved rows (wrong sizes) are cleared");
const saved = { ...s, variants: s.variants.map((v) => ({ ...v, id: v.key })) };
eq(setCategory(saved, "BABIES").variants.length, saved.variants.length, "setCategory: saved variants are never silently dropped");

// ───────── images ─────────
let im = addImages(emptyForm(), ["a/1", " a/2 ", "a/1", ""]);
eq(im.images.map((i) => [i.url, i.isPrimary]), [["a/1", true], ["a/2", false]], "addImages: trims, de-duplicates, first becomes primary");
im = setPrimaryImage(im, im.images[1]!.key);
eq(im.images.map((i) => i.isPrimary), [false, true], "setPrimaryImage: exactly one primary");
im = removeImage(im, im.images[1]!.key);
eq(im.images.map((i) => [i.url, i.isPrimary]), [["a/1", true]], "removeImage: removing the primary promotes the first");
im = addImages(im, ["a/3"]);
im = moveImage(im, im.images[1]!.key, -1);
eq(im.images.map((i) => i.url), ["a/3", "a/1"], "moveImage: swaps neighbours");
eq(moveImage(im, im.images[0]!.key, -1).images.map((i) => i.url), ["a/3", "a/1"], "moveImage: first can't move up");
eq(setImageColour(im, im.images[0]!.key, "Navy").images[0]?.colorName, "Navy", "setImageColour");

// ───────── payload ─────────
let p = { ...s, description: "A decent description.", subCategory: "T-Shirts", basePrice: "1499", salePrice: "1199" };
p = patchVariant(p, p.variants[0]!.key, { sku: "my-sku-1", skuTouched: true, priceOverride: "999" });
p = { ...p, images: [{ key: "x", url: "products/a", colorName: "Navy", isPrimary: true }, { key: "y", url: "products/b", colorName: "", isPrimary: false }] };
const payload = buildPayload(p);
eq([payload.basePrice, payload.salePrice, payload.slug, payload.images?.[1]?.colorName], [1499, 1199, "", null], "payload: numbers parsed, blank colour → null");
eq([payload.variants[0]?.sku, payload.variants[1]?.sku, payload.variants[0]?.priceOverride, payload.variants[1]?.priceOverride], ["my-sku-1", "CCT-NAV-M", 999, null], "payload: typed SKU wins, untouched SKU auto-generated, blank override → null");
const parsedOk = productInputSchema.safeParse(payload);
truthy(parsedOk.success, "payload: a fully filled form passes the server schema", parsedOk.success ? null : parsedOk.error.issues.slice(0, 3));
eq(buildPayload({ ...p, slugTouched: true, slug: "my-tee" }).slug, "my-tee", "payload: an explicitly typed slug is sent");

const blank = buildPayload({ ...p, basePrice: "", variants: p.variants.map((v) => ({ ...v, costPrice: "", stockQty: "" })) });
eq([blank.basePrice, blank.variants[0]?.costPrice, blank.variants[0]?.stockQty], [null, null, 0], "payload: blank required numbers become null (server reports them); blank stock → 0");
truthy(!productInputSchema.safeParse(blank).success, "payload: blank required numbers are rejected by the schema");

// ───────── round trip from the database shape ─────────
const stored: ProductFormData = {
  id: "p1", title: "Tee", slug: "tee", description: "A decent description.", category: "MEN", subCategory: "Tees", fabricDetails: "", careInstructions: "",
  sizeGuideType: "MEN_TOPS", basePrice: 1000, salePrice: null, fabricVideoUrl: null, isFeatured: true, isActive: true,
  images: [{ url: "p/a", colorName: "Navy", isPrimary: true }],
  variants: [
    { id: "v2", sku: "TEE-NAV-L", colorName: "Navy", colorHex: "#1f2a44", size: "L", costPrice: 500, priceOverride: 800, stockQty: 4, lowStockThreshold: 5, usage: 2 },
    { id: "v1", sku: "TEE-NAV-M", colorName: "Navy", colorHex: "#1f2a44", size: "M", costPrice: 500, priceOverride: null, stockQty: 9, lowStockThreshold: 3, usage: 0 },
  ],
  updatedAt: "2026-12-10T00:00:00.000Z",
};
const form = fromProduct(stored);
eq(form.variants.map((v) => v.id), ["v1", "v2"], "fromProduct: variants arrive in colour/size order");
const back = buildPayload(form);
eq([back.id, back.slug, back.variants.map((v) => [v.id, v.sku, v.costPrice, v.priceOverride, v.stockQty, v.lowStockThreshold])], ["p1", "tee", [["v1", "TEE-NAV-M", 500, null, 9, 3], ["v2", "TEE-NAV-L", 500, 800, 4, 5]]], "round trip: ids, SKUs and numbers survive");
truthy(productInputSchema.safeParse(back).success, "round trip: the loaded product re-validates");
eq(removedExisting(stored.variants, removeVariant(form, "v1")), { count: 1, units: 9 }, "removedExisting: counts deleted variants and the stock they held");
eq(removedExisting(stored.variants, form), { count: 0, units: 0 }, "removedExisting: nothing removed");

// ───────── discount preview ─────────
eq(discountPreview("1499", "1199"), { percent: 20, sale: 1199, base: 1499 }, "discount preview: 20% off");
eq([discountPreview("1000", "1000"), discountPreview("", "10"), discountPreview("1000", "abc"), discountPreview("1000", "1200")], [null, null, null, null], "discount preview: degenerate input → no preview");

console.log(`\nAll ${n} checks passed.`);
