// Pure-logic checks for the product schema, helpers and CSV importer (no database).
//   npm run verify:product-csv
import {
  PRODUCT_CSV_TEMPLATE,
  parseProductCsv,
  validateDraft,
  type ExistingProduct,
} from "../lib/admin/product-csv";
import { issuesToFieldErrors, productInputSchema, type ProductInput } from "../lib/admin/product-schema";
import {
  compareSizes,
  isCloudinaryRef,
  normalizeHex,
  salePriceFromPercent,
  skuFor,
  skuPrefix,
  slugify,
} from "../lib/admin/product-utils";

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

// ───────────── helpers ─────────────
eq(slugify("Men's Classic Tee & Polo"), "men-s-classic-tee-and-polo", "slugify: punctuation and ampersand");
eq(slugify("  Café Crème  "), "cafe-creme", "slugify: strips accents and edges");
eq(slugify("!!!"), "", "slugify: nothing usable → empty");
eq(slugify("a".repeat(200)).length <= 80, true, "slugify: capped at 80");
eq(skuPrefix("Classic Cotton Tee"), "CCT", "sku prefix: initials");
eq(skuPrefix("Romper"), "ROM", "sku prefix: single word → first 3 letters");
eq(skuFor("classic-cotton-tee", "Navy", "M"), "CCT-NAV-M", "skuFor");
eq(skuFor("soft-romper", "Sky Blue", "0-6M"), "SR-SKY-0-6M", "skuFor: baby size keeps its dash");
eq(normalizeHex("#ABC"), "#aabbcc", "hex: short form expands");
eq(normalizeHex("1F2A44"), "#1f2a44", "hex: missing # tolerated");
eq([normalizeHex("zzz"), normalizeHex("#12345")], [null, null], "hex: garbage rejected");
eq(salePriceFromPercent(1499, 20), 1199, "sale from %: 20% off 1499");
eq([salePriceFromPercent(1000, 0), salePriceFromPercent(1000, 100), salePriceFromPercent(1, 50)], [null, null, null], "sale from %: degenerate inputs → null");
eq(["XL", "S", "M"].sort(compareSizes), ["S", "M", "XL"], "sizes sort S→XXL");
eq(["4-6Y", "0-6M", "2-4Y"].sort(compareSizes), ["0-6M", "2-4Y", "4-6Y"], "baby sizes sort by age");
eq(
  ["products/tee-1", "https://res.cloudinary.com/demo/image/upload/sample.jpg", "http://evil.test/x.jpg", "../etc/passwd", "/abs", "a b", ""].map(isCloudinaryRef),
  [true, true, false, false, false, false, false],
  "cloudinary refs: ids and res.cloudinary.com only",
);

// ───────────── schema ─────────────
const good = (): ProductInput => ({
  title: "Classic Cotton Tee",
  slug: "",
  description: "Soft combed cotton tee with a relaxed fit.",
  category: "MEN",
  subCategory: "T-Shirts",
  sizeGuideType: "MEN_TOPS",
  basePrice: 1499,
  salePrice: 1199,
  images: [{ url: "products/tee-navy", colorName: "navy" }, { url: "products/tee-white", colorName: null }],
  variants: [
    { sku: "cct-nav-m", colorName: "Navy", colorHex: "#1F2A44", size: "M", costPrice: 780, stockQty: 10 },
    { sku: "CCT-NAV-L", colorName: "Navy", colorHex: "#1f2a44", size: "L", costPrice: 780, priceOverride: 999 },
  ],
});
const errs = (mutate: (p: ProductInput) => void): string[] => {
  const p = good();
  mutate(p);
  const r = productInputSchema.safeParse(p);
  return r.success ? [] : Object.keys(issuesToFieldErrors(r.error)).sort();
};

const ok = productInputSchema.safeParse(good());
truthy(ok.success, "schema: a valid product passes", ok.success ? null : issuesToFieldErrors(ok.error));
if (ok.success) {
  const d = ok.data;
  eq([d.slug, d.isActive, d.isFeatured, d.fabricDetails], [null, true, false, null], "schema: defaults (blank slug → null, active, not featured)");
  eq(d.variants.map((v) => [v.sku, v.colorHex, v.stockQty, v.lowStockThreshold, v.priceOverride]), [["CCT-NAV-M", "#1f2a44", 10, 5, null], ["CCT-NAV-L", "#1f2a44", 0, 5, 999]], "schema: SKU upper-cased, hex lower-cased, stock/threshold defaults");
  eq(d.images.map((i) => [i.colorName, i.isPrimary, i.sortOrder]), [["Navy", true, 0], [null, false, 1]], "schema: image colour canonicalised, first image primary, sort order set");
}

eq(errs(() => {}), [], "no errors on the baseline");
eq(errs((p) => { p.category = "BABIES"; }), ["sizeGuideType", "variants.0.size", "variants.1.size"], "category change: guide + sizes no longer fit");
eq(errs((p) => { p.salePrice = 1499; }), ["salePrice"], "sale price must be below the regular price");
eq(errs((p) => { p.variants[1]!.priceOverride = 1600; }), ["variants.1.priceOverride"], "override above regular price rejected");
eq(errs((p) => { p.variants[1]!.sku = "CCT-NAV-M"; }), ["variants.1.sku"], "duplicate SKU flagged on the second variant");
eq(errs((p) => { p.variants[1]!.size = "M"; p.variants[1]!.sku = "X-1"; }), ["variants.1.size"], "duplicate colour/size flagged");
eq(errs((p) => { p.variants[1]!.colorName = "navy"; p.images = []; }), ["variants.1.colorName"], "inconsistent colour spelling flagged");
eq(errs((p) => { p.variants[1]!.colorHex = "#000000"; }), ["variants.1.colorHex"], "one swatch per colour");
eq(errs((p) => { p.variants[0]!.colorHex = "nope"; }), ["variants.0.colorHex"], "an invalid swatch is reported once — its valid sibling is not blamed");
eq(errs((p) => { p.images![0]!.colorName = "Green"; }), ["images.0.colorName"], "image colour must exist among variants");
eq(errs((p) => { p.images![0]!.isPrimary = true; p.images![1]!.isPrimary = true; }), ["images"], "only one primary image");
eq(errs((p) => { p.variants = []; p.images = []; }), ["variants"], "at least one variant");
eq(errs((p) => { p.slug = "Bad Slug"; }), ["slug"], "slug must be url-safe");
eq(errs((p) => { p.images![0]!.url = "http://evil.test/a.jpg"; }), ["images.0.url"], "non-Cloudinary media rejected");
eq(errs((p) => { (p.variants[0] as { costPrice: unknown }).costPrice = null; }), ["variants.0.costPrice"], "missing cost price rejected");
eq(errs((p) => { p.variants[0]!.costPrice = 12.5; }), ["variants.0.costPrice"], "fractional rupees rejected");
eq(errs((p) => { p.variants[0]!.stockQty = -1; }), ["variants.0.stockQty"], "negative opening stock rejected");
truthy(errs((p) => { p.basePrice = 0; }).includes("basePrice"), "regular price must be ≥ 1");
{
  const p = good();
  p.images = [{ url: "products/a" }, { url: "products/b", isPrimary: true }];
  const r = productInputSchema.parse(p);
  eq(r.images.map((i) => i.isPrimary), [false, true], "explicit primary honoured");
}

// ───────────── CSV: template, headers, grouping ─────────────
const tpl = parseProductCsv(PRODUCT_CSV_TEMPLATE);
eq(tpl.issues, [], "template: parses with no issues");
eq(tpl.drafts.map((d) => [d.slug, d.rows, d.variants.length]), [["classic-cotton-tee", [2, 3, 4, 5], 4], ["soft-romper", [6, 7], 2]], "template: grouped into 2 products with spreadsheet row numbers");
const tplOk = tpl.drafts.map((d) => validateDraft(d, null));
truthy(tplOk.every((v) => v.ok), "template: every product validates as new", tplOk.filter((v) => !v.ok));
const tee = tplOk[0]!;
if (tee.ok) {
  eq([tee.write.title, tee.write.category, tee.write.salePrice, tee.write.sizeGuideType, tee.write.isFeatured], ["Classic Cotton Tee", "MEN", 1199, "MEN_TOPS", false], "template: tee fields");
  eq(tee.write.variants.map((v) => [v.sku, v.size, v.priceOverride, v.stockQty]), [["CCT-NAV-M", "M", null, 20], ["CCT-NAV-L", "L", null, 15], ["CCT-WHI-M", "M", null, 20], ["CCT-WHI-L", "L", 1099, 10]], "template: auto SKUs, override, stock");
}
const romper = tplOk[1]!;
if (romper.ok) eq([romper.write.category, romper.write.sizeGuideType, romper.write.isFeatured, romper.write.variants[1]?.colorHex], ["BABIES", "BABY_WEAR", true, "#8ec5ff"], "template: babies defaults to BABY_WEAR; colour swatch shared by later rows");

{ // aliases, BOM, case, unknown column
  const csv = "﻿Handle,Name,Category,Sub Category,Description,Price,Colour,Hex,Size,Cost,Whatever\n" +
    "tee-x,Tee X,men,Tees,A decent description here,999,Black,000,s,400,zzz\n";
  const r = parseProductCsv(csv);
  eq(r.warnings, ["Ignored unrecognised column: Whatever"], "headers: aliases + BOM accepted, unknown column warned");
  const v = validateDraft(r.drafts[0]!, null);
  truthy(v.ok, "headers: aliased file validates", !v.ok && v.issues);
  if (v.ok) eq([v.write.category, v.write.variants[0]?.size, v.write.variants[0]?.colorHex, v.write.variants[0]?.sku], ["MEN", "S", "#000000", "TX-BLA-S"], "headers: category/size/hex normalised");
}

eq(parseProductCsv("").issues.map((i) => i.message), ["The file is empty."], "empty file");
eq(parseProductCsv("title,category\nA,MEN\n").issues[0]?.message.startsWith("Missing required columns: colorName, size, costPrice"), true, "missing required columns reported");
eq(parseProductCsv("colorName,size,costPrice\nA,S,1\n").issues[0]?.message.includes("slug (or title)"), true, "slug or title required");

{ // conflicting product-level cells
  const csv = "slug,title,colorName,size,costPrice,basePrice\nx,One,Red,S,1,100\nx,Two,Red,M,1,100\n";
  const r = parseProductCsv(csv);
  eq([r.drafts.length, r.issues.length, r.issues[0]?.row], [0, 1, 3], "conflict: differing titles drop the product and cite the row");
}
{ // identical repeats are fine; blank lines keep numbering; quoted commas / newlines
  const csv =
    'slug,title,description,colorName,size,costPrice,category,subCategory,basePrice,colorHex\n' +
    'tee,Tee,"Soft, breathable\nand light",Red,S,100,MEN,Tees,500,#ff0000\n' +
    "\n" +
    "tee,Tee,,Red,M,100,,,,\n";
  const r = parseProductCsv(csv);
  eq(r.issues, [], "quoting: commas and newlines inside a cell are fine");
  eq(r.drafts[0]?.rows, [2, 4], "numbering: blank line keeps spreadsheet row numbers aligned");
  eq(r.drafts[0]?.fields.description, "Soft, breathable\nand light", "quoting: multi-line description preserved");
}
{ // unquoted comma shifts cells
  const csv = "slug,title,description,colorName,size,costPrice\nx,X,Soft, light,Red,S,100\n";
  const r = parseProductCsv(csv);
  eq(r.issues.map((i) => i.row), [2], "unquoted comma: flagged with its row");
}

// ───────────── CSV: validation errors map to rows ─────────────
// Zod reports in two rounds: type-level problems (blank/NaN numbers, bad booleans) first, then — once the
// shape is sound — the cross-field rules. Nothing is saved either way, and each round's messages are exact.
{
  const csv =
    "slug,title,category,subCategory,description,basePrice,colorName,colorHex,size,costPrice,isActive\n" +
    "tee,Tee,MEN,Tees,A decent description,999,Black,#000000,S,400,maybe\n" + // row 2: bad boolean
    "tee,,,,,,Black,#000000,M,40.5,\n" + //                                     row 3: fractional cost
    "tee,,,,,,Grey,,L,400,\n"; //                                               row 4: brand-new colour, no swatch
  const v = validateDraft(parseProductCsv(csv).drafts[0]!, null);
  truthy(!v.ok, "round 1: invalid file rejected");
  if (!v.ok) {
    const at = (row: number) => v.issues.filter((i) => i.row === row).map((i) => i.message);
    truthy(at(2).some((m) => m.startsWith("isActive:")), "round 1: bad boolean cited on the anchor row", at(2));
    truthy(at(3).some((m) => m.includes("Cost price")), "round 1: fractional cost cited on its own row", at(3));
    truthy(at(4).some((m) => m.includes("swatch")), "round 1: missing swatch for a new colour cited on its row", at(4));
  }
}
{
  const csv =
    "slug,title,category,subCategory,description,basePrice,colorName,colorHex,size,costPrice\n" +
    "tee,Tee,MEN,Tees,A decent description,999,Black,#000000,S,400\n" +
    "tee,,,,,,Black,#000000,M,400\n" +
    "tee,,,,,,Black,#000000,M,410\n" + //   row 4: same colour/size as row 3
    "tee,,,,,,Grey,#888888,XXXL,400\n"; //  row 5: size not offered for Men
  const v = validateDraft(parseProductCsv(csv).drafts[0]!, null);
  truthy(!v.ok, "round 2: cross-field problems rejected");
  if (!v.ok) {
    const at = (row: number) => v.issues.filter((i) => i.row === row).map((i) => i.message);
    truthy(at(4).some((m) => m.includes("already listed")), "round 2: duplicate colour/size cited on the second row", at(4));
    truthy(at(5).some((m) => m.includes("isn't offered")), "round 2: wrong size for the category cited", at(5));
    eq([at(2), at(3)], [[], []], "round 2: clean rows stay clean");
  }
}

// ───────────── CSV: merging into an existing product ─────────────
const existing: ExistingProduct = {
  id: "prod_1",
  title: "Classic Cotton Tee",
  description: "Original description of the tee.",
  category: "MEN",
  subCategory: "T-Shirts",
  fabricDetails: "100% cotton",
  careInstructions: null,
  sizeGuideType: "MEN_TOPS",
  basePrice: 1499,
  salePrice: 1199,
  fabricVideoUrl: "products/tee-video",
  isFeatured: true,
  isActive: true,
  images: [{ url: "products/tee-navy", colorName: "Navy", isPrimary: true, sortOrder: 0 }],
  variants: [
    { id: "var_nav_m", sku: "CCT-NAV-M", colorName: "Navy", colorHex: "#1f2a44", size: "M", costPrice: 780, priceOverride: null, lowStockThreshold: 5 },
    { id: "var_nav_l", sku: "CCT-NAV-L", colorName: "Navy", colorHex: "#1f2a44", size: "L", costPrice: 780, priceOverride: 999, lowStockThreshold: 8 },
  ],
};
{
  const csv =
    "slug,colorName,colorHex,size,costPrice,stockQty,priceOverride,basePrice\n" +
    "classic-cotton-tee,navy,,m,800,500,,\n" + // existing (case-insensitive match): cost changes, stock IGNORED
    "classic-cotton-tee,Black,#000000,M,790,25,,1599\n"; // new variant + base price update
  const r = parseProductCsv(csv);
  const v = validateDraft(r.drafts[0]!, existing);
  truthy(v.ok, "merge: valid", !v.ok && v.issues);
  if (v.ok) {
    eq(v.existingId, "prod_1", "merge: matched to the existing product");
    eq(v.write.variants.map((x) => [x.id ?? null, x.sku, x.colorName, x.size, x.costPrice, x.priceOverride]), [["var_nav_m", "CCT-NAV-M", "Navy", "M", 800, null], ["var_nav_l", "CCT-NAV-L", "Navy", "L", 780, 999], [null, "CCT-BLA-M", "Black", "M", 790, null]], "merge: existing updated in place, untouched existing kept, new appended");
    eq(v.write.variants[2]?.stockQty, 25, "merge: new variant takes opening stock from the CSV");
    eq(v.variantRows, [2, null, 3], "merge: rows tracked per variant");
    eq([v.write.title, v.write.description, v.write.salePrice, v.write.basePrice, v.write.isFeatured, v.write.fabricVideoUrl], ["Classic Cotton Tee", "Original description of the tee.", 1199, 1599, true, "products/tee-video"], "merge: blank cells keep existing values, provided cells overwrite");
    eq(v.write.images.map((i) => [i.url, i.colorName, i.isPrimary]), [["products/tee-navy", "Navy", true]], "merge: images kept when the CSV has none");
  }
}
{ // two rows hitting the same existing variant
  const csv = "slug,colorName,size,costPrice\nclassic-cotton-tee,Navy,M,800\nclassic-cotton-tee,Navy,M,810\n";
  const v = validateDraft(parseProductCsv(csv).drafts[0]!, existing);
  truthy(!v.ok && v.issues.some((i) => i.row === 3 && i.message.includes("appears twice")), "merge: duplicate row for an existing variant flagged", !v.ok && v.issues);
}
{ // CSV images replace existing ones; `::Colour` tags map to variants
  const csv = "slug,images,colorName,size,costPrice\nclassic-cotton-tee,products/a::Navy|products/b,Navy,M,800\n";
  const v = validateDraft(parseProductCsv(csv).drafts[0]!, existing);
  truthy(v.ok, "images: parsed", !v.ok && v.issues);
  if (v.ok) eq(v.write.images.map((i) => [i.url, i.colorName, i.isPrimary]), [["products/a", "Navy", true], ["products/b", null, false]], "images: replaced, first is primary, ::Colour tag respected");
}
{ // changing category on an existing product surfaces the stale sizes
  const csv = "slug,category,colorName,size,costPrice\nclassic-cotton-tee,BABIES,Navy,M,800\n";
  const v = validateDraft(parseProductCsv(csv).drafts[0]!, existing);
  truthy(!v.ok, "merge: category switch that orphans sizes is rejected");
}

console.log(`\nAll ${n} checks passed.`);
