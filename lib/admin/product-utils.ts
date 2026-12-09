// Pure helpers shared by the product form (client), the server actions and the CSV importer.
// No I/O and no framework imports, so they are trivially testable with `tsx`.

import { SIZE_ORDER, SIZES } from "../constants";
import type { Category } from "../types";

export type SizeGuideType = "MEN_TOPS" | "MEN_BOTTOMS" | "BABY_WEAR";

/** Which size-guide charts make sense for each category (validated on save). */
export const SIZE_GUIDES_FOR: Record<Category, readonly SizeGuideType[]> = {
  MEN: ["MEN_TOPS", "MEN_BOTTOMS"],
  BABIES: ["BABY_WEAR"],
};

export const SIZE_GUIDE_LABEL: Record<SizeGuideType, string> = {
  MEN_TOPS: "Men's tops (chest, length, shoulder)",
  MEN_BOTTOMS: "Men's bottoms (waist, hip, inseam)",
  BABY_WEAR: "Babies' wear (age, height, weight)",
};

export function defaultSizeGuide(category: Category): SizeGuideType {
  return SIZE_GUIDES_FOR[category][0]!;
}

export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/** "#abc" / "abc" / "#AABBCC" / "aabbcc" → "#aabbcc"; anything else → null. */
export function normalizeHex(value: string): string | null {
  const v = value.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(v)) return `#${v[0]}${v[0]}${v[1]}${v[1]}${v[2]}${v[2]}`;
  if (/^[0-9a-f]{6}$/.test(v)) return `#${v}`;
  return null;
}

/** URL-safe slug: lowercase ascii, digits and single dashes. */
export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SKU_RE = /^[A-Z0-9][A-Z0-9-]{1,39}$/;

/** "Classic Cotton Tee" → "CCT", "Romper" → "ROM". */
export function skuPrefix(titleOrSlug: string): string {
  const words = slugify(titleOrSlug).split("-").filter(Boolean);
  if (words.length === 0) return "PRD";
  if (words.length === 1) return words[0]!.slice(0, 3).toUpperCase();
  return words
    .slice(0, 4)
    .map((w) => w[0]!)
    .join("")
    .toUpperCase();
}

/** Deterministic SKU: initials-of-title, first 3 letters of the colour, size. */
export function skuFor(titleOrSlug: string, colorName: string, size: string): string {
  const colour = colorName.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "COL";
  const sz = size.toUpperCase().replace(/[^A-Z0-9-]/g, "");
  return `${skuPrefix(titleOrSlug)}-${colour}-${sz}`;
}

const sizeRank = (size: string): number => {
  const i = SIZE_ORDER.indexOf(size);
  return i === -1 ? SIZE_ORDER.length : i;
};

/** Sort sizes in display order (S → XXL, 0-6M → 4-6Y); unknown sizes go last. */
export function compareSizes(a: string, b: string): number {
  return sizeRank(a) - sizeRank(b) || a.localeCompare(b);
}

export function sizesFor(category: Category): readonly string[] {
  return SIZES[category];
}

/** Sale price from a "% off" figure, in whole rupees. Null when the input makes no sense. */
export function salePriceFromPercent(basePrice: number, percent: number): number | null {
  if (!Number.isFinite(basePrice) || !Number.isFinite(percent) || basePrice <= 0 || percent <= 0 || percent >= 100) return null;
  const price = Math.round((basePrice * (100 - percent)) / 100);
  return price >= 1 && price < basePrice ? price : null;
}

/** Case-insensitive identity for colour names ("Navy" and "navy " are the same colour). */
export const colourKey = (name: string): string => name.trim().toLowerCase();

/** A Cloudinary public ID ("folder/name") or a Cloudinary delivery URL. Nothing else is stored. */
export function isCloudinaryRef(value: string): boolean {
  if (/^https:\/\/res\.cloudinary\.com\/[^\s]+$/i.test(value)) return true;
  return /^[A-Za-z0-9_\-./]+$/.test(value) && !value.startsWith("/") && !value.includes("..");
}
