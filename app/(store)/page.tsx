import type { Metadata } from "next";
import { Hero, type HeroPanel } from "@/components/store/hero";
import { ProductGrid } from "@/components/store/product-grid";
import { SectionHeading } from "@/components/store/section-heading";
import { ShopBySize } from "@/components/store/shop-by-size";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/constants";
import { getSiteBanners, listProducts } from "@/lib/queries";

export const revalidate = 60;

export const metadata: Metadata = {
  title: { absolute: `${SITE_NAME} — ${SITE_TAGLINE}` },
  description: "Shop factory-direct men's wear and babies' wear at outlet prices. Bundle deals, free shipping thresholds and cash on delivery.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const [banners, latest, featured] = await Promise.all([
    getSiteBanners(),
    listProducts({ limit: 8 }),
    listProducts({ featured: true, limit: 4 }),
  ]);

  const men = banners.hero.MEN;
  const babies = banners.hero.BABIES;
  const panels: HeroPanel[] = [
    {
      category: "MEN",
      title: men?.title ?? "Men",
      subtitle: men?.subtitle ?? "Factory-direct essentials",
      imageUrl: men?.imageUrl ?? null,
      href: men?.linkUrl ?? "/men",
      cta: men?.ctaLabel ?? "Shop Men",
    },
    {
      category: "BABIES",
      title: babies?.title ?? "Babies",
      subtitle: babies?.subtitle ?? "Soft, safe, skin-kind",
      imageUrl: babies?.imageUrl ?? null,
      href: babies?.linkUrl ?? "/babies",
      cta: babies?.ctaLabel ?? "Shop Babies",
    },
  ];

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", name: SITE_NAME, url: siteUrl },
      { "@type": "WebSite", name: SITE_NAME, url: siteUrl },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <h1 className="sr-only">{SITE_NAME}</h1>
      <Hero panels={panels} />
      <ShopBySize />

      <div className="mx-auto max-w-7xl space-y-16 px-4 pt-14 sm:px-6">
        <section aria-label="New arrivals">
          <SectionHeading title="New Arrivals" href="/new-arrivals" />
          {latest.items.length ? <ProductGrid products={latest.items} priorityCount={4} /> : <EmptyShelf />}
        </section>

        {featured.items.length > 0 && (
          <section aria-label="Featured">
            <SectionHeading title="Featured Picks" />
            <ProductGrid products={featured.items} />
          </section>
        )}
      </div>
    </>
  );
}

function EmptyShelf() {
  return <p className="py-16 text-center text-sm text-muted">New stock is on the way. Check back soon.</p>;
}
