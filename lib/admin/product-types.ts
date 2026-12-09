// Plain data shapes shared between the server (lib/admin/products.ts) and client components.
// Kept free of Prisma/server imports so importing it never drags server code into the browser bundle.

import type { Category } from "../types";

export type AdminProductRow = {
  id: string;
  title: string;
  slug: string;
  category: Category;
  subCategory: string;
  basePrice: number;
  salePrice: number | null;
  isActive: boolean;
  isFeatured: boolean;
  image: string | null;
  variantCount: number;
  totalStock: number;
  /** Variants at or below their threshold (includes out-of-stock). */
  lowCount: number;
  outCount: number;
  updatedAt: string;
};

export type ProductFormData = {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: Category;
  subCategory: string;
  fabricDetails: string;
  careInstructions: string;
  sizeGuideType: string;
  basePrice: number;
  salePrice: number | null;
  fabricVideoUrl: string | null;
  isFeatured: boolean;
  isActive: boolean;
  images: { url: string; colorName: string | null; isPrimary: boolean }[];
  variants: {
    id: string;
    sku: string;
    colorName: string;
    colorHex: string;
    size: string;
    costPrice: number;
    priceOverride: number | null;
    stockQty: number;
    lowStockThreshold: number;
    /** Orders + purchase lines that reference this variant — if > 0 it can't be deleted. */
    usage: number;
  }[];
  updatedAt: string;
};
