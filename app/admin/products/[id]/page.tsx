import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/admin/ui";
import { ProductForm } from "@/components/admin/product-form";
import { Button } from "@/components/ui/button";
import { getAdminProduct, listSubCategories } from "@/lib/admin/products";
import { uploadsConfigured } from "@/lib/admin/uploads";

export const metadata: Metadata = { title: "Edit product" };

export default async function EditProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  const [product, subCategories] = await Promise.all([getAdminProduct(id), listSubCategories()]);
  if (!product) notFound();

  return (
    <>
      <PageHeader
        title={product.title}
        description={product.isActive ? "Live on the storefront." : "Hidden from the storefront."}
        actions={
          <>
            <Button variant="outline" size="sm" asChild>
              <Link href="/admin/products">All products</Link>
            </Button>
            {product.isActive && (
              <Button variant="outline" size="sm" asChild>
                <a href={`/product/${product.slug}`} target="_blank" rel="noreferrer">
                  View on storefront <ExternalLink aria-hidden />
                </a>
              </Button>
            )}
          </>
        }
      />
      {saved && (
        <p role="status" className="mb-6 flex items-center gap-2 border border-hairline bg-surface px-4 py-3 text-sm">
          <CheckCircle2 className="size-4 shrink-0" aria-hidden /> Saved. The storefront has been refreshed.
        </p>
      )}
      {/* Keyed by updatedAt: after every save the form restarts from the stored data (fresh variant ids, live stock). */}
      <ProductForm key={product.updatedAt} initial={product} subCategories={subCategories} uploadsEnabled={uploadsConfigured()} />
    </>
  );
}
