import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/ui";
import { ProductForm } from "@/components/admin/product-form";
import { listSubCategories } from "@/lib/admin/products";
import { uploadsConfigured } from "@/lib/admin/uploads";

export const metadata: Metadata = { title: "New product" };

export default async function NewProductPage() {
  const subCategories = await listSubCategories();
  return (
    <>
      <PageHeader title="New product" description="Add the details, photos and the colour × size variants. It goes live as soon as you save (untick “Active” to keep it hidden)." />
      <ProductForm initial={null} subCategories={subCategories} uploadsEnabled={uploadsConfigured()} />
    </>
  );
}
