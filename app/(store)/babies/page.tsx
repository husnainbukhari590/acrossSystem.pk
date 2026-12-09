import type { Metadata } from "next";
import { ProductListing, parseListingParams } from "@/components/store/product-listing";

export const metadata: Metadata = {
  title: "Babies' Wear",
  description: "Soft, skin-kind rompers, sleepsuits and everyday wear for babies, at factory outlet prices.",
  alternates: { canonical: "/babies" },
};

export default async function BabiesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = parseListingParams(await searchParams, "BABIES");
  return (
    <ProductListing
      title="Babies"
      intro="Gentle fabrics and easy-change designs for 0–6 years, straight from the factory."
      basePath="/babies"
      category="BABIES"
      params={params}
    />
  );
}
