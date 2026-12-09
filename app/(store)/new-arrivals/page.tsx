import type { Metadata } from "next";
import { ProductListing, parseListingParams } from "@/components/store/product-listing";

export const metadata: Metadata = {
  title: "New Arrivals",
  description: "The latest men's and babies' styles just landed at the factory outlet.",
  alternates: { canonical: "/new-arrivals" },
};

export default async function NewArrivalsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = parseListingParams(await searchParams);
  return (
    <ProductListing
      title="New Arrivals"
      intro="Fresh from the latest production lots."
      basePath="/new-arrivals"
      params={params}
    />
  );
}
