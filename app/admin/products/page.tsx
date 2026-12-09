import type { Metadata } from "next";
import Link from "next/link";
import { Check, Plus, Upload } from "lucide-react";
import { PageHeader } from "@/components/admin/ui";
import { ProductsTable } from "@/components/admin/products-table";
import { Button } from "@/components/ui/button";
import { PRODUCT_LIST_CAP, listAdminProducts } from "@/lib/admin/products";
import { CATEGORY_LABEL } from "@/lib/constants";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Products" };

const CATEGORIES: Category[] = ["MEN", "BABIES"];
const STATUSES = [
  { key: "active", label: "Active" },
  { key: "hidden", label: "Hidden" },
] as const;

function href(category?: string, status?: string): string {
  const q = new URLSearchParams();
  if (category) q.set("category", category);
  if (status) q.set("status", status);
  const s = q.toString();
  return s ? `/admin/products?${s}` : "/admin/products";
}

function Chip({ to, active, children }: { to: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={to}
      aria-current={active ? "true" : undefined}
      className={cn("inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold transition-colors", active ? "border-ink bg-ink text-white" : "border-hairline hover:border-ink")}
    >
      {active && <Check className="size-3.5" aria-hidden />}
      {children}
    </Link>
  );
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ category?: string; status?: string }> }) {
  const sp = await searchParams;
  const category = CATEGORIES.find((c) => c === sp.category);
  const status = STATUSES.find((s) => s.key === sp.status)?.key;
  const { rows, truncated } = await listAdminProducts({ category, status });

  return (
    <>
      <PageHeader
        title="Products"
        description="Everything in the catalogue — prices, stock and visibility. Open a product to edit its photos, variants and discounts."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/admin/products/import">
                <Upload aria-hidden /> Import CSV
              </Link>
            </Button>
            <Button asChild>
              <Link href="/admin/products/new">
                <Plus aria-hidden /> New product
              </Link>
            </Button>
          </>
        }
      />

      {/* One filter row above the table it scopes. */}
      <nav aria-label="Filter products" className="mb-6 flex flex-wrap items-center gap-2">
        <Chip to={href(undefined, status)} active={!category}>
          All categories
        </Chip>
        {CATEGORIES.map((c) => (
          <Chip key={c} to={href(c, status)} active={category === c}>
            {CATEGORY_LABEL[c]}
          </Chip>
        ))}
        <span aria-hidden className="mx-2 hidden h-5 w-px bg-hairline md:block" />
        <Chip to={href(category, undefined)} active={!status}>
          Any status
        </Chip>
        {STATUSES.map((s) => (
          <Chip key={s.key} to={href(category, s.key)} active={status === s.key}>
            {s.label}
          </Chip>
        ))}
      </nav>

      {truncated && <p className="mb-3 text-xs text-muted">Showing the {PRODUCT_LIST_CAP.toLocaleString("en-PK")} most recently updated products. Use the filters to narrow the list.</p>}
      <ProductsTable rows={rows} />
    </>
  );
}
