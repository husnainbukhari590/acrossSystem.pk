// Plain string unions mirroring the Prisma enums. Client components import these
// instead of "@prisma/client" so no server-only code ends up in the browser bundle.
export type Category = "MEN" | "BABIES";
export type DiscountType = "PERCENT" | "FIXED";

/** A "Buy X for Rs. Y" rule, as sent to the client. */
export type BundleRuleDTO = {
  id: string;
  name: string;
  category: Category | null;
  minQty: number;
  bundlePrice: number;
};

/** The minimum a pricing calculation needs to know about one cart/order line. */
export type PricingLine = {
  category: Category;
  unitPrice: number;
  qty: number;
};

/** Everything a product card needs. Plain JSON — safe to pass from Server to Client Components. */
export type ProductCardData = {
  id: string;
  slug: string;
  title: string;
  category: Category;
  basePrice: number;
  salePrice: number | null;
  images: { url: string; colorName: string | null; isPrimary: boolean; sortOrder: number; blurDataUrl: string | null }[];
  variants: {
    id: string;
    colorName: string;
    colorHex: string;
    size: string;
    stockQty: number;
    priceOverride: number | null;
  }[];
};

/**
 * PDP payload. Deliberately an allow-list: `costPrice` (and anything else internal) must
 * never be serialised to the browser.
 */
export type ProductViewData = {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: Category;
  subCategory: string;
  fabricDetails: string | null;
  careInstructions: string | null;
  sizeGuideType: string;
  basePrice: number;
  salePrice: number | null;
  video: { src: string; poster: string | null } | null;
  images: { url: string; colorName: string | null; blurDataUrl: string | null; isPrimary: boolean; sortOrder: number }[];
  variants: {
    id: string;
    colorName: string;
    colorHex: string;
    size: string;
    stockQty: number;
    lowStockThreshold: number;
    priceOverride: number | null;
  }[];
};
