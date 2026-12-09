import "server-only";
import { Prisma } from "@prisma/client";
import { normalizePkPhone } from "./phone";
import { prisma } from "./prisma";
import { effectiveUnitPrice } from "./pricing";
import { cleanSearchText, escapeLike } from "./search-text";
import type { Category, ProductCardData } from "./types";

// ───────────────────────────── Shared selects ─────────────────────────────

const cardSelect = {
  id: true,
  slug: true,
  title: true,
  category: true,
  basePrice: true,
  salePrice: true,
  images: {
    select: { url: true, colorName: true, isPrimary: true, sortOrder: true, blurDataUrl: true },
    orderBy: { sortOrder: "asc" },
  },
  variants: {
    select: { id: true, colorName: true, colorHex: true, size: true, stockQty: true, priceOverride: true },
    orderBy: { id: "asc" },
  },
} satisfies Prisma.ProductSelect;

/** Lowest price a shopper could pay for this product (used for sorting). */
function minPrice(p: ProductCardData): number {
  const prices = p.variants.map((v) =>
    effectiveUnitPrice({ basePrice: p.basePrice, salePrice: p.salePrice, priceOverride: v.priceOverride }),
  );
  return prices.length ? Math.min(...prices) : effectiveUnitPrice(p);
}

// ───────────────────────────── Listings ─────────────────────────────

export const PAGE_SIZE = 24;
export type SortKey = "new" | "price-asc" | "price-desc";
export const SORT_KEYS: readonly SortKey[] = ["new", "price-asc", "price-desc"];

export type ListOptions = {
  category?: Category;
  size?: string;
  sort?: SortKey;
  page?: number;
  featured?: boolean;
  limit?: number; // fixed-size shelf (homepage); disables pagination
};

export async function listProducts(opts: ListOptions = {}) {
  const sort = opts.sort ?? "new";
  const where: Prisma.ProductWhereInput = {
    isActive: true,
    ...(opts.category && { category: opts.category }),
    ...(opts.featured && { isFeatured: true }),
    ...(opts.size && { variants: { some: { size: opts.size, stockQty: { gt: 0 } } } }),
  };

  // Price ordering depends on per-variant overrides, which SQL can't express through
  // Prisma, so price sorts happen in memory over a light select. Newest-first stays in SQL.
  if (opts.limit !== undefined) {
    const items = await prisma.product.findMany({
      where,
      select: cardSelect,
      orderBy: { createdAt: "desc" },
      take: opts.limit,
    });
    return { items, total: items.length, page: 1, pageCount: 1 };
  }

  const page = Math.max(1, Math.floor(opts.page ?? 1));
  if (sort === "new") {
    const [items, total] = await Promise.all([
      prisma.product.findMany({
        where,
        select: cardSelect,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      prisma.product.count({ where }),
    ]);
    return { items, total, page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
  }

  const all = await prisma.product.findMany({ where, select: cardSelect });
  all.sort((a, b) => (sort === "price-asc" ? minPrice(a) - minPrice(b) : minPrice(b) - minPrice(a)));
  return {
    items: all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: all.length,
    page,
    pageCount: Math.max(1, Math.ceil(all.length / PAGE_SIZE)),
  };
}

export type SearchHit = { slug: string; title: string; category: Category; subCategory: string; price: number; image: string | null };

export async function searchProducts(query: string, take = 6): Promise<SearchHit[]> {
  const q = cleanSearchText(query, 60);
  if (q.length < 2) return [];
  const rows = await prisma.product.findMany({
    where: {
      isActive: true,
      OR: [{ title: { contains: escapeLike(q), mode: "insensitive" } }, { subCategory: { contains: escapeLike(q), mode: "insensitive" } }],
    },
    select: { ...cardSelect, subCategory: true },
    orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
    take,
  });
  return rows.map((p) => ({
    slug: p.slug,
    title: p.title,
    category: p.category,
    subCategory: p.subCategory,
    price: minPrice(p),
    image: (p.images.find((i) => i.isPrimary) ?? p.images[0])?.url ?? null,
  }));
}

// ───────────────────────────── Product detail ─────────────────────────────

export async function getProductBySlug(slug: string) {
  return prisma.product.findFirst({
    where: { slug, isActive: true },
    include: {
      images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }] },
      variants: { orderBy: { id: "asc" } },
    },
  });
}

export async function getRelatedProducts(category: Category, excludeId: string, take = 4) {
  return prisma.product.findMany({
    where: { isActive: true, category, id: { not: excludeId } },
    select: cardSelect,
    orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
    take,
  });
}

/** Slugs for sitemap + static params. */
export async function getAllProductSlugs() {
  return prisma.product.findMany({ where: { isActive: true }, select: { slug: true, updatedAt: true } });
}

// ───────────────────────────── Promotions & banners ─────────────────────────────

const activeWindow = (now: Date) => ({
  isActive: true,
  AND: [
    { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
    { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
  ],
});

export async function getSiteBanners() {
  const banners = await prisma.siteBanner.findMany({
    where: activeWindow(new Date()),
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  });
  return {
    announcements: banners.filter((b) => b.type === "ANNOUNCEMENT" && b.title).map((b) => b.title as string),
    hero: {
      MEN: banners.find((b) => b.type === "HERO" && b.category === "MEN") ?? null,
      BABIES: banners.find((b) => b.type === "HERO" && b.category === "BABIES") ?? null,
    },
  };
}

/** Bundle rules in force, with the active window applied (same semantics as lib/inventory). */
export async function getBundleDeals() {
  return prisma.bundleRule.findMany({ where: activeWindow(new Date()), orderBy: { minQty: "asc" } });
}

// ───────────────────────────── Order tracking ─────────────────────────────

/**
 * Public tracking lookup. Requires BOTH order number and the phone used at checkout, and
 * returns no address, so order numbers can't be enumerated to harvest customer data.
 */
export async function findOrderForTracking(orderNumber: string, phone: string) {
  const normalized = normalizePkPhone(phone);
  if (!normalized) return null;
  return prisma.order.findFirst({
    where: { orderNumber: orderNumber.trim().toUpperCase(), phone: normalized },
    select: {
      orderNumber: true,
      orderStatus: true,
      paymentMethod: true,
      paymentStatus: true,
      city: true,
      subtotal: true,
      discountAmount: true,
      shippingFee: true,
      totalAmount: true,
      courierName: true,
      trackingNumber: true,
      createdAt: true,
      items: { select: { productTitle: true, colorName: true, size: true, quantity: true, unitSellingPrice: true } },
    },
  });
}

/**
 * Data for the post-checkout confirmation page. Deliberately excludes phone, email and the
 * street address — the order number alone must never be enough to read someone's details.
 */
export async function getOrderConfirmation(orderNumber: string) {
  return prisma.order.findUnique({
    where: { orderNumber },
    select: {
      orderNumber: true,
      paymentMethod: true,
      paymentStatus: true,
      city: true,
      subtotal: true,
      discountAmount: true,
      shippingFee: true,
      totalAmount: true,
      couponCode: true,
      items: { select: { productTitle: true, colorName: true, size: true, quantity: true, unitSellingPrice: true } },
    },
  });
}
