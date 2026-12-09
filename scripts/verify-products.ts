// Integration test for lib/admin/products.ts against a REAL PostgreSQL (DATABASE_URL).
// Everything it creates is tagged and removed afterwards.
//   npm run verify:products
import { prisma } from "../lib/prisma";
import { placeOrder } from "../lib/inventory";
import { productInputSchema, type ProductInput } from "../lib/admin/product-schema";
import {
  ProductSaveError,
  getAdminProduct,
  importProductsFromCsv,
  listAdminProducts,
  saveProduct,
  type ProductFormData,
} from "../lib/admin/products";

const tag = `ZT${Date.now().toString(36).toUpperCase()}`; // SKU-safe, unique per run
const slugTag = tag.toLowerCase();

let passed = 0;
function check(cond: unknown, name: string, detail?: unknown) {
  if (!cond) {
    console.error(`✗ ${name}`, detail === undefined ? "" : JSON.stringify(detail));
    process.exitCode = 1;
    throw new Error(`Assertion failed: ${name}`);
  }
  passed++;
  console.log(`✓ ${name}`);
}
async function expectSaveError(p: Promise<unknown>, name: string, assert?: (e: ProductSaveError) => unknown) {
  try {
    await p;
  } catch (e) {
    check(e instanceof ProductSaveError, `${name} (ProductSaveError)`, String(e));
    if (assert) check(assert(e as ProductSaveError), `${name} (details)`, { message: (e as Error).message, fieldErrors: (e as ProductSaveError).fieldErrors });
    return;
  }
  check(false, `${name} — expected a ProductSaveError but the save succeeded`);
}

const mk = (name: string, sk = "", extra: Partial<ProductInput> = {}): ProductInput => ({
  title: `${tag} ${name}`,
  slug: null,
  description: "Integration test product — safe to delete.",
  category: "MEN",
  subCategory: "Test Tees",
  sizeGuideType: "MEN_TOPS",
  basePrice: 1000,
  salePrice: null,
  images: [
    { url: `test/${slugTag}-a${sk}`, colorName: "Navy", isPrimary: true },
    { url: `test/${slugTag}-b${sk}`, colorName: null },
  ],
  variants: [
    { sku: `${tag}-NAV-M${sk}`, colorName: "Navy", colorHex: "#1f2a44", size: "M", costPrice: 400, stockQty: 10 },
    { sku: `${tag}-NAV-L${sk}`, colorName: "Navy", colorHex: "#1f2a44", size: "L", costPrice: 400, stockQty: 10 },
    { sku: `${tag}-WHI-M${sk}`, colorName: "White", colorHex: "#f4f4f4", size: "M", costPrice: 400, stockQty: 10 },
  ],
  ...extra,
});
const parse = (p: ProductInput) => productInputSchema.parse(p);

/** What the edit form would submit for an already-loaded product (stock values are whatever the form last saw). */
const formFrom = (d: ProductFormData): ProductInput => ({
  id: d.id,
  title: d.title,
  slug: d.slug,
  description: d.description,
  category: d.category,
  subCategory: d.subCategory,
  fabricDetails: d.fabricDetails,
  careInstructions: d.careInstructions,
  sizeGuideType: d.sizeGuideType as ProductInput["sizeGuideType"],
  basePrice: d.basePrice,
  salePrice: d.salePrice,
  fabricVideoUrl: d.fabricVideoUrl,
  isFeatured: d.isFeatured,
  isActive: d.isActive,
  images: d.images.map((i) => ({ url: i.url, colorName: i.colorName, isPrimary: i.isPrimary })),
  variants: d.variants.map((v) => ({
    id: v.id,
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

const customer = { name: "Verify Bot", phone: "03001234567", city: "Karachi", address: "Test address, Block 1" };
const variantOf = (d: ProductFormData, color: string, size: string) => d.variants.find((v) => v.colorName === color && v.size === size)!;
const stockOf = async (id: string) => (await prisma.productVariant.findUniqueOrThrow({ where: { id }, select: { stockQty: true } })).stockQty;

async function main() {
  // ───────── create ─────────
  const a = await saveProduct(parse(mk("Alpha")), { skipBlur: true });
  check(a.created && a.variantsCreated === 3, "create: product + 3 variants written", a);
  check(a.slug === `${slugTag}-alpha`, "create: slug derived from the title", a.slug);
  let ad = (await getAdminProduct(a.id))!;
  check(ad.variants.length === 3 && ad.variants.every((v) => v.stockQty === 10), "create: opening stock stored on new variants");
  check(ad.images.length === 2 && ad.images[0]!.isPrimary && !ad.images[1]!.isPrimary && ad.images[0]!.colorName === "Navy", "create: images stored (first primary, colour tag kept)");
  check(ad.isActive && !ad.isFeatured && ad.fabricDetails === "", "create: defaults applied");

  const a2 = await saveProduct(parse(mk("Alpha", "2")), { skipBlur: true });
  check(a2.slug === `${slugTag}-alpha-2`, "create: same title gets a numbered slug instead of an error", a2.slug);

  const [r1, r2] = await Promise.all([saveProduct(parse(mk("Race", "R1")), { skipBlur: true }), saveProduct(parse(mk("Race", "R2")), { skipBlur: true })]);
  check(r1.slug !== r2.slug && [r1.slug, r2.slug].every((s) => s.startsWith(`${slugTag}-race`)), "create: two simultaneous same-title creates both succeed with distinct slugs", [r1.slug, r2.slug]);

  // ───────── edit: a stale form must never overwrite live stock ─────────
  const navM = variantOf(ad, "Navy", "M");
  await prisma.productVariant.update({ where: { id: navM.id }, data: { stockQty: 3 } }); // stock moved after the form loaded (form still says 10)
  await saveProduct(parse({ ...formFrom(ad), title: `${tag} Alpha Edited`, description: "Edited description for the test.", basePrice: 1200, salePrice: 999 }), { skipBlur: true });
  check((await stockOf(navM.id)) === 3, "edit: stale stock in the form did NOT overwrite live stock");
  let after = (await getAdminProduct(a.id))!;
  check(after.title === `${tag} Alpha Edited` && after.basePrice === 1200 && after.salePrice === 999 && after.slug === a.slug, "edit: fields saved, slug unchanged", after.title);

  // ───────── edit while checkouts happen ─────────
  const whiM = variantOf(after, "White", "M");
  const before = await stockOf(whiM.id);
  const N = 6;
  const jobs = Array.from({ length: N }, (_, i) =>
    Promise.all([
      placeOrder({ customer, paymentMethod: "COD", items: [{ variantId: whiM.id, quantity: 1 }] }),
      saveProduct(parse({ ...formFrom(after), variants: formFrom(after).variants!.map((v) => ({ ...v, costPrice: 500 + i })) }), { skipBlur: true }),
    ]),
  );
  await Promise.all(jobs);
  check((await stockOf(whiM.id)) === before - N, `edit×order race: ${N} concurrent checkouts + ${N} concurrent saves ⇒ stock exactly −${N}`, await stockOf(whiM.id));
  after = (await getAdminProduct(a.id))!;
  check(after.images.length === 2, "edit×edit race: concurrent saves left exactly 2 images (no duplicates)", after.images.length);
  const costs = after.variants.map((v) => v.costPrice);
  check(after.variants.length === 3 && new Set(costs).size === 1 && costs[0]! >= 500 && costs[0]! < 500 + N, "edit×edit race: variants intact and one whole save won (all variants share its cost)", costs);

  // ───────── variants: add / update / remove ─────────
  const form = formFrom(after);
  form.variants!.push({ sku: `${tag}-WHI-L`, colorName: "White", colorHex: "#f4f4f4", size: "L", costPrice: 450, stockQty: 7, priceOverride: 800, lowStockThreshold: 2 });
  const navMAt = form.variants!.findIndex((v) => v.id === navM.id);
  form.variants![navMAt] = { ...form.variants![navMAt]!, priceOverride: 700, lowStockThreshold: 9 };
  const outcome = await saveProduct(parse(form), { skipBlur: true });
  check(outcome.variantsCreated === 1 && outcome.variantsUpdated === 3 && outcome.variantsDeleted === 0, "variants: add + update counted", outcome);
  after = (await getAdminProduct(a.id))!;
  const whiL = variantOf(after, "White", "L");
  check(whiL.stockQty === 7 && whiL.priceOverride === 800 && whiL.lowStockThreshold === 2, "variants: new variant keeps its opening stock / override / threshold", whiL);
  check(variantOf(after, "Navy", "M").priceOverride === 700 && variantOf(after, "Navy", "M").lowStockThreshold === 9, "variants: existing variant updated in place");
  check(variantOf(after, "Navy", "M").id === navM.id, "variants: existing variant keeps its id");

  const usage = variantOf(after, "White", "M");
  check(usage.usage === N, `variants: usage count reflects the ${N} orders`, usage.usage);

  // removal of an unused variant works…
  const noWhiteL = formFrom(after);
  noWhiteL.variants = noWhiteL.variants!.filter((v) => v.id !== whiL.id);
  const rem = await saveProduct(parse(noWhiteL), { skipBlur: true });
  check(rem.variantsDeleted === 1 && (await prisma.productVariant.count({ where: { productId: a.id } })) === 3, "variants: unused variant removed", rem);

  // …removal of one with order history is refused, and the WHOLE save rolls back
  const dropOrdered = formFrom((await getAdminProduct(a.id))!);
  dropOrdered.variants = dropOrdered.variants!.filter((v) => v.id !== whiM.id);
  dropOrdered.title = `${tag} SHOULD NOT PERSIST`;
  await expectSaveError(saveProduct(parse(dropOrdered), { skipBlur: true }), "variants: removing one with order history is refused", (e) => e.message.includes("past orders") && e.message.includes("White / M"));
  check((await getAdminProduct(a.id))!.title === `${tag} Alpha Edited`, "variants: refused save rolled back completely (title unchanged)");
  check((await prisma.productVariant.count({ where: { productId: a.id } })) === 3, "variants: ordered variant still exists");

  // ───────── conflicts ─────────
  const productsBefore = await prisma.product.count({ where: { slug: { startsWith: slugTag } } });
  await expectSaveError(
    saveProduct(parse(mk("Clash", "", { variants: [{ sku: `${tag}-NAV-M`, colorName: "Navy", colorHex: "#1f2a44", size: "M", costPrice: 1 }], images: [] })), { skipBlur: true }),
    "conflict: SKU used by another product is refused",
    (e) => e.fieldErrors?.["variants.0.sku"]?.includes("Alpha Edited") === true,
  );
  check((await prisma.product.count({ where: { slug: { startsWith: slugTag } } })) === productsBefore, "conflict: nothing was created by the refused save");
  await expectSaveError(saveProduct(parse(mk("Clash2", "C2", { slug: a.slug })), { skipBlur: true }), "conflict: explicit slug already used is refused", (e) => e.fieldErrors?.slug !== undefined);
  // an edit may keep (or re-submit) its own SKUs and slug
  await saveProduct(parse(formFrom((await getAdminProduct(a.id))!)), { skipBlur: true });
  check(true, "conflict: re-saving a product with its own SKUs/slug is fine");
  // a missing product
  await expectSaveError(saveProduct(parse({ ...formFrom(after), id: "does-not-exist" }), { skipBlur: true }), "edit: unknown product id is refused");

  // ───────── images: blur placeholders are reused, not refetched ─────────
  await prisma.productImage.updateMany({ where: { productId: a.id, url: `test/${slugTag}-a` }, data: { blurDataUrl: "data:image/jpeg;base64,KEEPME" } });
  const withNew = formFrom((await getAdminProduct(a.id))!);
  withNew.images = [...withNew.images!, { url: `test/${slugTag}-c`, colorName: "White" }];
  await saveProduct(parse(withNew), { skipBlur: true });
  const imgs = await prisma.productImage.findMany({ where: { productId: a.id }, orderBy: { sortOrder: "asc" } });
  check(imgs.length === 3 && imgs[0]!.blurDataUrl === "data:image/jpeg;base64,KEEPME", "images: existing blur placeholder preserved across a save", imgs.map((i) => [i.url, i.blurDataUrl?.slice(0, 12)]));
  check(imgs.filter((i) => i.isPrimary).length === 1 && imgs[2]!.colorName === "White", "images: exactly one primary; new image colour stored");

  // ───────── dry run ─────────
  const countBefore = await prisma.product.count();
  const dry = await saveProduct(parse(mk("Dry", "DR")), { dryRun: true });
  check(dry.created && (await prisma.product.count()) === countBefore, "dry run: reports what would happen but writes nothing");

  // ───────── list ─────────
  const list = await listAdminProducts({ category: "MEN", status: "active" });
  const row = list.rows.find((r) => r.id === a.id)!;
  check(!!row && row.variantCount === 3 && row.image === `test/${slugTag}-a`, "list: row built with primary image and variant count", row);
  const sqlSum = (await prisma.productVariant.aggregate({ where: { productId: a.id }, _sum: { stockQty: true } }))._sum.stockQty;
  check(row.totalStock === sqlSum, "list: total stock equals the SQL sum", { list: row.totalStock, sql: sqlSum });
  await prisma.productVariant.update({ where: { id: variantOf(after, "Navy", "L").id }, data: { stockQty: 0 } });
  const row2 = (await listAdminProducts({ category: "MEN" })).rows.find((r) => r.id === a.id)!;
  check(row2.outCount === 1 && row2.lowCount >= 1, "list: out-of-stock / low-stock counts", row2);
  check(!(await listAdminProducts({ category: "BABIES" })).rows.some((r) => r.id === a.id), "list: category filter excludes other categories");
  await prisma.product.update({ where: { id: a2.id }, data: { isActive: false } });
  check(!(await listAdminProducts({ status: "active" })).rows.some((r) => r.id === a2.id) && (await listAdminProducts({ status: "hidden" })).rows.some((r) => r.id === a2.id), "list: status filter");

  // ───────── CSV import ─────────
  const teeSlug = `${slugTag}-csv-tee`;
  const romperSlug = `${slugTag}-csv-romper`;
  const head = "slug,title,category,subCategory,description,basePrice,colorName,colorHex,size,sku,costPrice,stockQty,priceOverride\n";
  const csv1 =
    head +
    `${teeSlug},CSV Tee ${tag},MEN,Tests,A decent test description,999,Navy,#1f2a44,M,${tag}-CT-NAV-M,400,20,\n` +
    `${teeSlug},,,,,,Navy,#1f2a44,L,${tag}-CT-NAV-L,400,15,\n` +
    `${romperSlug},CSV Romper ${tag},BABIES,Tests,A decent test description,799,Pink,#ffc0cb,0-6M,${tag}-CR-PNK-0-6M,300,9,\n`;
  const preview = await importProductsFromCsv(csv1, false);
  check(preview.totals.created === 2 && preview.totals.failed === 0 && !preview.committed, "csv: preview counts 2 products to create", preview.totals);
  check((await prisma.product.count({ where: { slug: { in: [teeSlug, romperSlug] } } })) === 0, "csv: preview wrote nothing");

  const done = await importProductsFromCsv(csv1, true);
  check(done.totals.created === 2 && done.products.every((p) => p.status === "created"), "csv: commit creates both products", done.totals);
  const tee = await prisma.product.findUniqueOrThrow({ where: { slug: teeSlug }, include: { variants: true } });
  check(tee.variants.length === 2 && tee.variants.find((v) => v.size === "M")!.stockQty === 20 && tee.variants.find((v) => v.size === "L")!.stockQty === 15, "csv: opening stock stored on new variants");
  check(tee.sizeGuideType === "MEN_TOPS" && tee.isActive && tee.basePrice === 999, "csv: defaults and fields applied");

  // update: cost changes, stock cell is IGNORED for the existing variant, a new variant is added, one product is invalid
  const csv2 =
    head +
    `${teeSlug},,,,,,Navy,,M,,450,999,\n` + //                     existing: cost → 450, stock stays 20
    `${teeSlug},,,,,,White,#f4f4f4,M,${tag}-CT-WHI-M,450,5,\n` + //  new variant with opening stock 5
    `${slugTag}-csv-bad,Bad ${tag},UNISEX,Tests,A decent test description,999,Red,#ff0000,M,${tag}-BAD-1,100,1,\n`;
  const upd = await importProductsFromCsv(csv2, true);
  check(upd.totals.updated === 1 && upd.totals.failed === 1 && upd.totals.created === 0, "csv: one product updated, the invalid one failed — independently", upd.totals);
  const bad = upd.products.find((p) => p.slug === `${slugTag}-csv-bad`)!;
  check(bad.status === "error" && bad.issues[0]?.row === 4, "csv: failure cites the spreadsheet row", bad.issues);
  const tee2 = await prisma.product.findUniqueOrThrow({ where: { slug: teeSlug }, include: { variants: true } });
  const nm = tee2.variants.find((v) => v.colorName === "Navy" && v.size === "M")!;
  check(nm.costPrice === 450 && nm.stockQty === 20, "csv: existing variant cost updated; stock cell ignored (still 20)", { cost: nm.costPrice, stock: nm.stockQty });
  check(tee2.variants.length === 3 && tee2.variants.find((v) => v.colorName === "White")!.stockQty === 5, "csv: new variant added with its opening stock; nothing deleted");
  check((await prisma.product.count({ where: { slug: `${slugTag}-csv-bad` } })) === 0, "csv: invalid product not created");

  // SKU owned by another product → reported against the right row
  const csv3 = head + `${slugTag}-csv-dup,Dup ${tag},MEN,Tests,A decent test description,999,Red,#ff0000,M,${tag}-CT-NAV-M,100,1,\n`;
  const dup = await importProductsFromCsv(csv3, true);
  check(dup.totals.failed === 1 && dup.products[0]!.issues[0]?.row === 2 && dup.products[0]!.issues[0]!.message.includes(`CSV Tee ${tag}`), "csv: SKU clash names the owning product and the row", dup.products[0]);

  // file-level problems
  const noCols = await importProductsFromCsv("title,category\nA,MEN\n", true);
  check(noCols.fileIssues.length === 1 && noCols.products.length === 0, "csv: structural problems reported without touching the DB");
}

main()
  .then(() => console.log(`\nAll ${passed} checks passed.`))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.order.deleteMany({ where: { items: { some: { sku: { startsWith: tag } } } } });
    await prisma.product.deleteMany({ where: { slug: { startsWith: slugTag } } });
    const left = await prisma.product.count({ where: { slug: { startsWith: slugTag } } });
    console.log(left === 0 ? "(fixtures cleaned up)" : `WARNING: ${left} fixture products left behind`);
    await prisma.$disconnect();
  });
