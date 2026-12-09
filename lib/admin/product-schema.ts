// The one definition of "a valid product" — used by the admin form action AND the CSV importer,
// so both reject exactly the same things. Server-side only: the client form sends raw values and
// renders whatever field errors come back.

import { z } from "zod";
import { CATEGORY_LABEL, SIZE_GUIDE_TYPES, isValidSize } from "../constants";
import { HEX_RE, SIZE_GUIDES_FOR, SKU_RE, SLUG_RE, colourKey, isCloudinaryRef } from "./product-utils";

const MAX_PRICE = 1_000_000;

/** Whole rupees. `label` makes the message readable when shown next to a table cell. */
const whole = (label: string, min: number, max: number) =>
  z
    .number({ error: `${label}: enter a whole number` })
    .int(`${label}: use a whole number of rupees/units`)
    .min(min, `${label} must be at least ${min.toLocaleString("en-PK")}`)
    .max(max, `${label} is too large`);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max.toLocaleString("en-PK")} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

const cloudinaryRef = z
  .string()
  .trim()
  .min(1, "Missing media reference")
  .max(300, "Media reference is too long")
  .refine(isCloudinaryRef, "Use a Cloudinary public ID or a res.cloudinary.com URL");

export const imageInputSchema = z.object({
  url: cloudinaryRef,
  colorName: z
    .string()
    .trim()
    .max(30)
    .nullish()
    .transform((v) => (v ? v : null)),
  isPrimary: z.boolean().default(false),
});

export const variantInputSchema = z.object({
  /** Present for variants that already exist (edit); absent for new ones. */
  id: z.string().min(1).max(64).optional(),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(SKU_RE, "SKU: 2–40 characters — letters, digits and dashes only"),
  colorName: z.string().trim().min(1, "Colour name is required").max(30, "Colour name is too long"),
  colorHex: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^#[0-9a-f]{6}$/, "Pick a valid swatch colour"),
  size: z.string().trim().min(1, "Size is required").max(10),
  costPrice: whole("Cost price", 0, MAX_PRICE),
  priceOverride: whole("Override price", 1, MAX_PRICE)
    .nullish()
    .transform((v) => v ?? null),
  /** Opening stock. Only honoured for NEW variants — existing stock moves via orders/purchases. */
  stockQty: whole("Stock", 0, 100_000).default(0),
  lowStockThreshold: whole("Low-stock threshold", 0, 10_000).default(5),
});

const baseProduct = z.object({
  id: z.string().min(1).max(64).optional(),
  title: z.string().trim().min(2, "Enter a product title").max(120, "Title is too long"),
  /** Blank → derived from the title on create, unchanged on edit. */
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(100, "URL is too long")
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || SLUG_RE.test(v), "Use lowercase letters, numbers and single dashes"),
  description: z.string().trim().min(10, "Describe the product (at least 10 characters)").max(5000, "Description is too long"),
  category: z.enum(["MEN", "BABIES"], { error: "Choose Men or Babies" }),
  subCategory: z.string().trim().min(2, "Enter a sub-category, e.g. T-Shirts").max(60, "Sub-category is too long"),
  fabricDetails: optionalText(1000),
  careInstructions: optionalText(1000),
  sizeGuideType: z.enum(SIZE_GUIDE_TYPES, { error: "Choose a size guide" }),
  basePrice: whole("Regular price", 1, MAX_PRICE),
  salePrice: whole("Sale price", 1, MAX_PRICE)
    .nullish()
    .transform((v) => v ?? null),
  fabricVideoUrl: cloudinaryRef.nullish().transform((v) => v ?? null),
  isFeatured: z.boolean().default(false),
  isActive: z.boolean().default(true),
  images: z.array(imageInputSchema).max(24, "Use 24 images or fewer").default([]),
  variants: z.array(variantInputSchema).min(1, "Add at least one variant (colour + size)").max(150, "Too many variants (max 150)"),
});

export const productInputSchema = baseProduct
  .superRefine((p, ctx) => {
    const add = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });

    if (!SIZE_GUIDES_FOR[p.category].includes(p.sizeGuideType)) {
      add(["sizeGuideType"], `This size guide doesn't fit ${CATEGORY_LABEL[p.category]}`);
    }
    if (p.salePrice !== null && p.salePrice >= p.basePrice) {
      add(["salePrice"], "Sale price must be lower than the regular price");
    }

    const skuAt = new Map<string, number>();
    const comboAt = new Map<string, number>();
    const idAt = new Map<string, number>();
    const spellingOf = new Map<string, string>();
    const hexOf = new Map<string, string>();

    p.variants.forEach((v, i) => {
      if (!isValidSize(p.category, v.size)) {
        add(["variants", i, "size"], `Size "${v.size}" isn't offered for ${CATEGORY_LABEL[p.category]}`);
      }
      if (v.priceOverride !== null && v.priceOverride > p.basePrice) {
        add(["variants", i, "priceOverride"], "Override price can't be higher than the regular price");
      }

      const sameSku = skuAt.get(v.sku);
      if (sameSku !== undefined) add(["variants", i, "sku"], `Duplicate SKU — also used by variant ${sameSku + 1}`);
      else skuAt.set(v.sku, i);

      const key = colourKey(v.colorName);
      const spelling = spellingOf.get(key);
      if (spelling !== undefined && spelling !== v.colorName) {
        add(["variants", i, "colorName"], `Spell this colour the same way everywhere: "${spelling}"`);
      } else if (spelling === undefined) {
        spellingOf.set(key, v.colorName);
      }

      // Only real swatches take part (an invalid one is already reported on its own field).
      if (HEX_RE.test(v.colorHex)) {
        const hex = hexOf.get(key);
        if (hex !== undefined && hex !== v.colorHex) {
          add(["variants", i, "colorHex"], `"${v.colorName}" already uses swatch ${hex}; every size of a colour shares one swatch`);
        } else if (hex === undefined) {
          hexOf.set(key, v.colorHex);
        }
      }

      const combo = `${key}|${v.size}`;
      const sameCombo = comboAt.get(combo);
      if (sameCombo !== undefined) add(["variants", i, "size"], `${v.colorName} / ${v.size} is already listed (variant ${sameCombo + 1})`);
      else comboAt.set(combo, i);

      if (v.id !== undefined) {
        const sameId = idAt.get(v.id);
        if (sameId !== undefined) add(["variants", i, "id"], "The same variant appears twice");
        else idAt.set(v.id, i);
      }
    });

    p.images.forEach((img, i) => {
      if (img.colorName !== null && !spellingOf.has(colourKey(img.colorName))) {
        add(["images", i, "colorName"], `No variant uses the colour "${img.colorName}"`);
      }
    });
    if (p.images.filter((i) => i.isPrimary).length > 1) add(["images"], "Choose only one primary image");
  })
  .transform((p) => {
    // Canonicalise image colour spelling to the variants' spelling and settle the primary image.
    const canonical = new Map<string, string>();
    for (const v of p.variants) if (!canonical.has(colourKey(v.colorName))) canonical.set(colourKey(v.colorName), v.colorName);
    const primaryAt = Math.max(0, p.images.findIndex((i) => i.isPrimary));
    return {
      ...p,
      images: p.images.map((img, i) => ({
        url: img.url,
        colorName: img.colorName ? (canonical.get(colourKey(img.colorName)) ?? img.colorName) : null,
        isPrimary: i === primaryAt,
        sortOrder: i,
      })),
    };
  });

/** What the form/CSV hands in (before defaults and transforms). */
export type ProductInput = z.input<typeof productInputSchema>;
/** What the database layer receives (validated, normalised). */
export type ProductWrite = z.output<typeof productInputSchema>;
export type VariantWrite = ProductWrite["variants"][number];

export { issuesToFieldErrors } from "./form-errors";
