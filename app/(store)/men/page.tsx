import type { Metadata } from "next";
import { ProductListing, parseListingParams } from "@/components/store/product-listing";

export const metadata: Metadata = {
  title: "Men's Wear",
  description: "Factory-direct men's tees, polos, chinos and hoodies at outlet prices.",
  alternates: { canonical: "/men" },
};

export default async function MenPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = parseListingParams(await searchParams, "MEN");
  return (
    <ProductListing
      title="Men"
      intro="Everyday essentials cut and finished at the factory — sold without the retail markup."
      basePath="/men"
      category="MEN"
      params={params}
    />
  );
}
