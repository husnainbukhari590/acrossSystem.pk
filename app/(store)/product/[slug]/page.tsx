import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCldImageUrl, getCldVideoUrl } from "next-cloudinary";
import { ProductGrid } from "@/components/store/product-grid";
import { ProductView } from "@/components/store/product-view";
import { RecentlyViewed } from "@/components/store/recently-viewed";
import { SectionHeading } from "@/components/store/section-heading";
import { CATEGORY_LABEL, SITE_NAME } from "@/lib/constants";
import { effectiveUnitPrice } from "@/lib/pricing";
import { getAllProductSlugs, getProductBySlug, getRelatedProducts } from "@/lib/queries";
import type { ProductViewData } from "@/lib/types";

export const revalidate = 60;

type Props = { params: Promise<{ slug: string }> };

const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
const isUrl = (s: string) => /^https?:\/\//i.test(s);

/** Pre-render every active product at build; new products render on first request (ISR). */
export async function generateStaticParams() {
  const products = await getAllProductSlugs();
  return products.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) return { title: "Product not found", robots: { index: false } };

  const primary = product.images.find((i) => i.isPrimary) ?? product.images[0];
  const ogImage = primary
    ? isUrl(primary.url)
      ? primary.url
      : getCldImageUrl({ src: primary.url, width: 1200, height: 630, crop: "fill" })
    : undefined;
  const description = product.description.replace(/\s+/g, " ").trim().slice(0, 158);

  return {
    title: product.title,
    description,
    alternates: { canonical: `/product/${product.slug}` },
    openGraph: {
      type: "website",
      title: product.title,
      description,
      url: `/product/${product.slug}`,
      images: ogImage ? [{ url: ogImage, width: 1200, height: 630, alt: product.title }] : undefined,
    },
    twitter: { card: "summary_large_image", title: product.title, description, images: ogImage ? [ogImage] : undefined },
  };
}

export default async function ProductPage({ params }: Props) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  const related = await getRelatedProducts(product.category, product.id);

  // Explicit allow-list: costPrice and other internals never leave the server.
  const view: ProductViewData = {
    id: product.id,
    slug: product.slug,
    title: product.title,
    description: product.description,
    category: product.category,
    subCategory: product.subCategory,
    fabricDetails: product.fabricDetails,
    careInstructions: product.careInstructions,
    sizeGuideType: product.sizeGuideType,
    basePrice: product.basePrice,
    salePrice: product.salePrice,
    video: product.fabricVideoUrl
      ? isUrl(product.fabricVideoUrl)
        ? { src: product.fabricVideoUrl, poster: null }
        : {
            src: getCldVideoUrl({ src: product.fabricVideoUrl, width: 900, quality: "auto", format: "auto" }),
            poster: getCldVideoUrl({ src: product.fabricVideoUrl, width: 900, quality: "auto", format: "jpg" }),
          }
      : null,
    images: product.images.map((i) => ({
      url: i.url,
      colorName: i.colorName,
      blurDataUrl: i.blurDataUrl,
      isPrimary: i.isPrimary,
      sortOrder: i.sortOrder,
    })),
    variants: product.variants.map((v) => ({
      id: v.id,
      colorName: v.colorName,
      colorHex: v.colorHex,
      size: v.size,
      stockQty: v.stockQty,
      lowStockThreshold: v.lowStockThreshold,
      priceOverride: v.priceOverride,
    })),
  };

  // ── Structured data ──
  const prices = product.variants.map((v) =>
    effectiveUnitPrice({ basePrice: product.basePrice, salePrice: product.salePrice, priceOverride: v.priceOverride }),
  );
  const low = prices.length ? Math.min(...prices) : product.basePrice;
  const high = prices.length ? Math.max(...prices) : product.basePrice;
  const inStock = product.variants.some((v) => v.stockQty > 0);
  const url = `${siteUrl()}/product/${product.slug}`;
  const toAbsolute = (src: string) => (isUrl(src) ? src : getCldImageUrl({ src, width: 1200 }));
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Product",
      name: product.title,
      description: product.description.replace(/\s+/g, " ").trim(),
      sku: product.variants[0]?.sku,
      image: product.images.map((i) => toAbsolute(i.url)),
      category: `${CATEGORY_LABEL[product.category]} > ${product.subCategory}`,
      material: product.fabricDetails ?? undefined,
      color: [...new Set(product.variants.map((v) => v.colorName))].join(", ") || undefined,
      brand: { "@type": "Brand", name: SITE_NAME },
      url,
      offers: {
        "@type": "AggregateOffer",
        priceCurrency: "PKR",
        lowPrice: low,
        highPrice: high,
        offerCount: product.variants.length,
        availability: inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        itemCondition: "https://schema.org/NewCondition",
        url,
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: siteUrl() },
        { "@type": "ListItem", position: 2, name: CATEGORY_LABEL[product.category], item: `${siteUrl()}/${product.category === "MEN" ? "men" : "babies"}` },
        { "@type": "ListItem", position: 3, name: product.title, item: url },
      ],
    },
  ];

  const primary = product.images.find((i) => i.isPrimary) ?? product.images[0];
  const categoryHref = product.category === "MEN" ? "/men" : "/babies";

  return (
    <div className="mx-auto max-w-7xl px-4 pb-28 pt-6 sm:px-6 md:pb-0">
      {jsonLd.map((block, i) => (
        <script
          key={i}
          type="application/ld+json"
          // `<` is escaped so product text can never terminate the script element.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(block).replace(/</g, "\\u003c") }}
        />
      ))}

      <nav aria-label="Breadcrumb" className="mb-6 text-xs text-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link href="/" className="hover:text-ink hover:underline">
              Home
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link href={categoryHref} className="hover:text-ink hover:underline">
              {CATEGORY_LABEL[product.category]}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="text-ink">
            {product.title}
          </li>
        </ol>
      </nav>

      <ProductView product={view} />

      {related.length > 0 && (
        <section aria-label="You may also like" className="mt-20">
          <SectionHeading title="You May Also Like" href={categoryHref} />
          <ProductGrid products={related} />
        </section>
      )}

      <RecentlyViewed
        current={{
          slug: product.slug,
          title: product.title,
          category: product.category,
          image: primary?.url ?? null,
          price: low,
          compareAt: product.basePrice,
        }}
      />
    </div>
  );
}
