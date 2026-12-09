import type { Metadata } from "next";
import Link from "next/link";
import { ProductGrid } from "@/components/store/product-grid";
import { SectionHeading } from "@/components/store/section-heading";
import { CATEGORY_LABEL } from "@/lib/constants";
import { getBundleDeals, listProducts } from "@/lib/queries";
import { formatPrice } from "@/lib/utils";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Bundle Deals",
  description: "Buy more, pay less — multi-piece bundle prices on men's and babies' wear.",
  alternates: { canonical: "/bundle-deals" },
};

export default async function BundleDealsPage() {
  const [deals, shelf] = await Promise.all([getBundleDeals(), listProducts({ limit: 8 })]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <header className="mb-8">
        <h1 className="text-3xl font-black uppercase tracking-tight sm:text-4xl">Bundle Deals</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Add the required number of eligible pieces to your bag and the bundle price applies automatically at checkout.
        </p>
      </header>

      {deals.length === 0 ? (
        <p className="border border-hairline py-16 text-center text-sm text-muted">No bundle deals are running right now.</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {deals.map((d) => (
            <li key={d.id} className="flex flex-col justify-between gap-6 border border-ink bg-white p-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                  {d.category ? CATEGORY_LABEL[d.category] : "Entire store"}
                </p>
                <p className="mt-2 text-3xl font-black">
                  Buy {d.minQty} for {formatPrice(d.bundlePrice)}
                </p>
                <p className="mt-2 text-sm text-muted">{d.name}</p>
              </div>
              <Link
                href={d.category === "MEN" ? "/men" : d.category === "BABIES" ? "/babies" : "/new-arrivals"}
                className="inline-flex w-fit bg-ink px-5 py-3 text-xs font-semibold uppercase tracking-wide text-white hover:bg-black"
              >
                Shop eligible styles
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="mt-16" aria-label="Pick your pieces">
        <SectionHeading title="Pick your pieces" href="/new-arrivals" />
        <ProductGrid products={shelf.items} />
      </section>
    </div>
  );
}
