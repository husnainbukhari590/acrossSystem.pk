// Development seed. Idempotent: wipes catalogue/orders and re-creates demo data.
// Images use Cloudinary's public "demo" cloud (set NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=demo).
import { PrismaClient, type Category } from "@prisma/client";
import { getBlurDataUrl } from "../lib/blur";
import { effectiveUnitPrice } from "../lib/pricing";
import { FREE_SHIPPING_THRESHOLD, SHIPPING_FEE } from "../lib/constants";

const prisma = new PrismaClient();

const MEN_SIZES = ["S", "M", "L", "XL", "XXL"];
const BABY_SIZES = ["0-6M", "6-12M", "1-2Y", "2-4Y", "4-6Y"];

type Seed = {
  title: string;
  slug: string;
  category: Category;
  subCategory: string;
  description: string;
  fabric: string;
  sizeGuideType: string;
  basePrice: number;
  salePrice?: number;
  featured?: boolean;
  video?: string;
  colors: { name: string; hex: string; image: string; image2: string }[];
  clearance?: { color: string; size: string; price: number }; // variant-wise discount demo
  stock?: Record<string, number>; // size → qty override
};

const PRODUCTS: Seed[] = [
  {
    title: "Classic Crew Neck Tee",
    slug: "classic-crew-neck-tee",
    category: "MEN",
    subCategory: "T-Shirts",
    description: "A heavyweight everyday tee cut from combed cotton jersey. Pre-shrunk, with a clean ribbed collar that keeps its shape wash after wash.",
    fabric: "100% combed cotton, 200 GSM single jersey",
    sizeGuideType: "MEN_TOPS",
    basePrice: 1499,
    salePrice: 1199,
    featured: true,
    video: "dog",
    colors: [
      { name: "Black", hex: "#0A0A0A", image: "cld-sample", image2: "cld-sample-2" },
      { name: "Stone", hex: "#D6D3CB", image: "cld-sample-3", image2: "cld-sample-4" },
      { name: "Navy", hex: "#1F2A44", image: "cld-sample-5", image2: "cld-sample" },
    ],
  },
  {
    title: "Essential Pique Polo",
    slug: "essential-pique-polo",
    category: "MEN",
    subCategory: "Polos",
    description: "Textured pique polo with a three-button placket and side vents. Smart enough for the office, relaxed enough for the weekend.",
    fabric: "60% cotton, 40% polyester pique",
    sizeGuideType: "MEN_TOPS",
    basePrice: 1999,
    featured: true,
    colors: [
      { name: "Navy", hex: "#1F2A44", image: "samples/people/smiling-man", image2: "cld-sample-2" },
      { name: "Olive", hex: "#5B6234", image: "cld-sample-3", image2: "cld-sample-5" },
    ],
    clearance: { color: "Olive", size: "XL", price: 1299 },
  },
  {
    title: "Straight Fit Chino",
    slug: "straight-fit-chino",
    category: "MEN",
    subCategory: "Trousers",
    description: "Garment-washed stretch twill chinos with a straight leg and a mid rise. Built for daily wear.",
    fabric: "97% cotton, 3% elastane twill",
    sizeGuideType: "MEN_BOTTOMS",
    basePrice: 3499,
    salePrice: 2799,
    colors: [
      { name: "Khaki", hex: "#B79F7A", image: "cld-sample-4", image2: "cld-sample" },
      { name: "Black", hex: "#0A0A0A", image: "cld-sample-2", image2: "cld-sample-3" },
    ],
    stock: { S: 0 },
  },
  {
    title: "Brushed Fleece Hoodie",
    slug: "brushed-fleece-hoodie",
    category: "MEN",
    subCategory: "Hoodies",
    description: "Soft brushed-back fleece with a double-lined hood and kangaroo pocket. Factory-direct warmth.",
    fabric: "80% cotton, 20% polyester fleece, 320 GSM",
    sizeGuideType: "MEN_TOPS",
    basePrice: 3999,
    featured: true,
    colors: [{ name: "Charcoal", hex: "#3A3A3C", image: "cld-sample-5", image2: "cld-sample-2" }],
  },
  {
    title: "Organic Cotton Romper",
    slug: "organic-cotton-romper",
    category: "BABIES",
    subCategory: "Rompers",
    description: "Ultra-soft envelope-neck romper with snap closures for easy changes. Gentle on delicate skin.",
    fabric: "100% organic cotton interlock",
    sizeGuideType: "BABY_WEAR",
    basePrice: 1299,
    salePrice: 999,
    featured: true,
    video: "dog",
    colors: [
      { name: "Sky", hex: "#BFDDF2", image: "samples/animals/kitten-playing", image2: "cld-sample-3" },
      { name: "Blush", hex: "#F2C9D0", image: "cld-sample-4", image2: "cld-sample-5" },
    ],
  },
  {
    title: "Snuggle Sleepsuit",
    slug: "snuggle-sleepsuit",
    category: "BABIES",
    subCategory: "Sleepwear",
    description: "Zip-front footed sleepsuit with fold-over mitts. Breathable, stretchy and made for long nights.",
    fabric: "95% cotton, 5% elastane rib",
    sizeGuideType: "BABY_WEAR",
    basePrice: 1599,
    colors: [{ name: "Oat", hex: "#E6DCC8", image: "cld-sample-2", image2: "cld-sample" }],
  },
  {
    title: "Little Explorer Tee",
    slug: "little-explorer-tee",
    category: "BABIES",
    subCategory: "T-Shirts",
    description: "Soft jersey tee with shoulder snaps for easy dressing. Tough enough for playtime.",
    fabric: "100% combed cotton jersey",
    sizeGuideType: "BABY_WEAR",
    basePrice: 899,
    colors: [
      { name: "Mustard", hex: "#D9A441", image: "cld-sample-5", image2: "cld-sample-3" },
      { name: "White", hex: "#FFFFFF", image: "cld-sample", image2: "cld-sample-4" },
    ],
  },
  {
    title: "Cosy Hooded Jacket",
    slug: "cosy-hooded-jacket",
    category: "BABIES",
    subCategory: "Jackets",
    description: "Fleece-lined hooded jacket with a full zip and elasticated cuffs.",
    fabric: "Cotton-poly outer, soft fleece lining",
    sizeGuideType: "BABY_WEAR",
    basePrice: 2499,
    salePrice: 1999,
    colors: [{ name: "Forest", hex: "#2F4A3A", image: "samples/people/boy-snow-hoodie", image2: "cld-sample-2" }],
  },
];

// ───────────────────────── Demo history (so the dashboard has something to show) ─────────────────────────
// Deterministic pseudo-random so reseeding gives identical numbers. NOTE: this history is written
// directly and does NOT adjust current stock — it exists only to populate charts in development.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

async function seedHistory() {
  const rand = rng(20261210);
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)]!;
  const variants = await prisma.productVariant.findMany({ include: { product: true } });
  const DAY = 86_400_000;
  const now = Date.now();

  // 9 factory lots over the last ~11 months
  for (let i = 0; i < 9; i++) {
    const when = new Date(now - (i * 35 + Math.floor(rand() * 10)) * DAY);
    const lines = Array.from({ length: 4 + Math.floor(rand() * 4) }, () => {
      const v = pick(variants);
      return { variantId: v.id, qtyAdded: 20 + Math.floor(rand() * 40), unitCost: v.costPrice };
    });
    await prisma.purchaseRecord.create({
      data: {
        lotTitle: `Lot ${9 - i} — ${["Spring", "Summer", "Winter", "Eid", "Back-to-school"][i % 5]} run`,
        supplierName: pick(["Al-Karam Textiles", "Crescent Mills", "Sapphire Stitching"]),
        invoiceNumber: `INV-${1000 + i}`,
        purchaseDate: when,
        totalCost: lines.reduce((sum, l) => sum + l.qtyAdded * l.unitCost, 0),
        items: { create: lines },
      },
    });
  }

  // ~140 orders over the last 120 days, busier recently
  const cities = ["Lahore", "Karachi", "Islamabad", "Faisalabad", "Multan", "Rawalpindi"];
  for (let i = 0; i < 140; i++) {
    const ageDays = Math.floor(rand() ** 1.6 * 120);
    const createdAt = new Date(now - ageDays * DAY - Math.floor(rand() * DAY));
    const chosen = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => pick(variants));
    const items = [...new Map(chosen.map((v) => [v.id, v])).values()].map((v) => ({
      v,
      quantity: 1 + Math.floor(rand() * 2),
      price: effectiveUnitPrice({ basePrice: v.product.basePrice, salePrice: v.product.salePrice, priceOverride: v.priceOverride }),
    }));
    const subtotal = items.reduce((sum, it) => sum + it.price * it.quantity, 0);
    const discountAmount = rand() < 0.2 ? Math.round(subtotal * 0.08) : 0;
    const payable = subtotal - discountAmount;
    const shippingFee = payable >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
    const roll = rand();
    const orderStatus = ageDays < 2 ? "PENDING" : roll < 0.1 ? "RTO" : roll < 0.8 ? "DELIVERED" : roll < 0.9 ? "DISPATCHED" : "CONFIRMED";
    await prisma.order.create({
      data: {
        orderNumber: `AS-DEMO${String(i).padStart(2, "0")}-${String(1000 + i).slice(-4)}`.slice(0, 14),
        name: pick(["Ali Raza", "Hina Malik", "Usman Tariq", "Sana Iqbal", "Bilal Ahmed", "Ayesha Khan"]),
        phone: `0300${String(1000000 + i * 7919).slice(-7)}`,
        city: pick(cities),
        address: "House 1, Demo Street",
        paymentMethod: rand() < 0.85 ? "COD" : "ONLINE",
        paymentStatus: orderStatus === "DELIVERED" ? "PAID" : "PENDING",
        orderStatus,
        subtotal,
        discountAmount,
        shippingFee,
        totalAmount: payable + shippingFee,
        whatsappVerified: orderStatus !== "PENDING",
        createdAt,
        items: {
          create: items.map((it) => ({
            variantId: it.v.id,
            productTitle: it.v.product.title,
            sku: it.v.sku,
            colorName: it.v.colorName,
            size: it.v.size,
            quantity: it.quantity,
            unitSellingPrice: it.price,
            unitCostPrice: it.v.costPrice,
          })),
        },
      },
    });
  }
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run the destructive dev seed with NODE_ENV=production.");
  }
  // Order matters: children first.
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.purchaseItem.deleteMany();
  await prisma.purchaseRecord.deleteMany();
  await prisma.productVariant.deleteMany();
  await prisma.productImage.deleteMany();
  await prisma.product.deleteMany();
  await prisma.coupon.deleteMany();
  await prisma.bundleRule.deleteMany();
  await prisma.siteBanner.deleteMany();

  // One tiny blur-up placeholder per unique Cloudinary image (null if the network is unavailable).
  const uniqueImages = [...new Set(PRODUCTS.flatMap((p) => p.colors.flatMap((c) => [c.image, c.image2])))];
  const blur = new Map(await Promise.all(uniqueImages.map(async (src) => [src, await getBlurDataUrl(src)] as const)));

  for (const [index, p] of PRODUCTS.entries()) {
    const sizes = p.category === "MEN" ? MEN_SIZES : BABY_SIZES;
    const abbr = p.slug
      .split("-")
      .map((w) => w[0]!.toUpperCase())
      .join("");
    await prisma.product.create({
      data: {
        title: p.title,
        slug: p.slug,
        description: p.description,
        category: p.category,
        subCategory: p.subCategory,
        fabricDetails: p.fabric,
        careInstructions: "Machine wash cold with like colours. Do not bleach. Tumble dry low. Warm iron if needed.",
        sizeGuideType: p.sizeGuideType,
        basePrice: p.basePrice,
        salePrice: p.salePrice,
        fabricVideoUrl: p.video,
        isFeatured: !!p.featured,
        // Stagger creation time so "New Arrivals" has a stable order.
        createdAt: new Date(Date.now() - (PRODUCTS.length - index) * 3_600_000),
        images: {
          create: p.colors.flatMap((c, ci) => [
            { url: c.image, colorName: c.name, isPrimary: ci === 0, sortOrder: ci * 2, blurDataUrl: blur.get(c.image) ?? null },
            { url: c.image2, colorName: c.name, isPrimary: false, sortOrder: ci * 2 + 1, blurDataUrl: blur.get(c.image2) ?? null },
          ]),
        },
        variants: {
          create: p.colors.flatMap((c) =>
            sizes.map((size) => ({
              sku: `${abbr}-${c.name.slice(0, 3).toUpperCase()}-${size}`,
              colorName: c.name,
              colorHex: c.hex,
              size,
              costPrice: Math.round(p.basePrice * 0.52),
              priceOverride: p.clearance && p.clearance.color === c.name && p.clearance.size === size ? p.clearance.price : null,
              stockQty: p.stock?.[size] ?? 12 + ((size.length * 7) % 9),
              lowStockThreshold: 5,
            })),
          ),
        },
      },
    });
  }

  await prisma.bundleRule.createMany({
    data: [
      { name: "Any 3 Men's Tees & Polos for Rs. 3,299", category: "MEN", minQty: 3, bundlePrice: 3299 },
      { name: "Any 2 Babies' Pieces for Rs. 1,799", category: "BABIES", minQty: 2, bundlePrice: 1799 },
    ],
  });

  await prisma.coupon.createMany({
    data: [
      { code: "WELCOME10", description: "10% off your first order", discountType: "PERCENT", value: 10, maxDiscount: 500, minOrderAmount: 1500 },
      { code: "FLAT300", description: "Rs. 300 off orders over Rs. 3,500", discountType: "FIXED", value: 300, minOrderAmount: 3500 },
    ],
  });

  await prisma.siteBanner.createMany({
    data: [
      { type: "ANNOUNCEMENT", title: "Free shipping over Rs. 3,000 · Cash on Delivery nationwide", sortOrder: 0 },
      { type: "HERO", category: "MEN", title: "Men", subtitle: "Factory-direct essentials", imageUrl: "samples/people/smiling-man", linkUrl: "/men", ctaLabel: "Shop Men" },
      { type: "HERO", category: "BABIES", title: "Babies", subtitle: "Soft, safe, skin-kind", imageUrl: "samples/animals/kitten-playing", linkUrl: "/babies", ctaLabel: "Shop Babies" },
    ],
  });

  await seedHistory();
  console.log(`Seeded ${PRODUCTS.length} products + demo order/purchase history.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
