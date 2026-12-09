import type { Category } from "../types";

/** One variant as the purchase form needs it (live stock and cost come from the database, never the client). */
export type PurchaseVariantRow = {
  id: string;
  sku: string;
  colorName: string;
  colorHex: string;
  size: string;
  stockQty: number;
  costPrice: number;
  lowStockThreshold: number;
};

export type PurchaseProduct = {
  id: string;
  title: string;
  slug: string;
  category: Category;
  isActive: boolean;
  /** Cloudinary public ID / URL of the primary photo, if any. */
  image: string | null;
  variants: PurchaseVariantRow[];
};

export type LedgerLine = {
  id: string;
  productId: string;
  productTitle: string;
  sku: string;
  colorName: string;
  size: string;
  qtyAdded: number;
  unitCost: number;
};

export type LedgerLot = {
  id: string;
  lotTitle: string;
  supplierName: string;
  invoiceNumber: string | null;
  /** ISO instant; display it in Asia/Karachi. */
  purchaseDate: string;
  totalCost: number;
  notes: string | null;
  units: number;
  lines: LedgerLine[];
};

export type LedgerPage = {
  lots: LedgerLot[];
  /** Totals cover every lot matching the filter, not just this page. */
  lotCount: number;
  units: number;
  cost: number;
  page: number;
  pageCount: number;
};

/** One line of the read-only "check before recording" step, computed from the variant's live figures. */
export type PreviewLine = {
  variantId: string;
  label: string;
  sku: string;
  qtyAdded: number;
  unitCost: number;
  lineTotal: number;
  stockBefore: number;
  stockAfter: number;
  costBefore: number;
  costAfter: number;
  warnings: string[];
};

export type PurchasePreview = {
  lines: PreviewLine[];
  units: number;
  totalCost: number;
};

export type BookedLine = {
  variantId: string;
  label: string;
  qtyAdded: number;
  unitCost: number;
  /** Read right after the transaction committed; null if that read failed. */
  stockNow: number | null;
  costNow: number | null;
};

export type BookedPurchase = {
  id: string;
  lotTitle: string;
  supplierName: string;
  totalCost: number;
  units: number;
  /** True when this exact request had already been recorded — nothing was added a second time. */
  replayed: boolean;
  lines: BookedLine[];
};
