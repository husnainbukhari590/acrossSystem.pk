"use client";

import Link from "next/link";
import { CldImage } from "next-cloudinary";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, CheckCircle2, EyeOff, ExternalLink, Star, XCircle } from "lucide-react";
import { DataTable } from "@/components/admin/data-table";
import { Badge } from "@/components/ui/badge";
import type { AdminProductRow } from "@/lib/admin/product-types";
import { CATEGORY_LABEL } from "@/lib/constants";
import { discountPercent } from "@/lib/pricing";
import { formatPrice } from "@/lib/utils";

// Fixed zone so server-rendered and hydrated dates always agree (the shop operates in Pakistan Standard Time).
const dateFmt = new Intl.DateTimeFormat("en-PK", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });

const columns: ColumnDef<AdminProductRow, any>[] = [ // eslint-disable-line @typescript-eslint/no-explicit-any
  {
    id: "product",
    header: "Product",
    accessorFn: (r) => `${r.title} ${r.slug}`,
    cell: ({ row }) => {
      const r = row.original;
      return (
        <div className="flex items-center gap-3">
          <div className="relative h-12 w-10 shrink-0 bg-surface">{r.image && <CldImage src={r.image} alt="" fill sizes="40px" className="object-cover" />}</div>
          <div className="min-w-0">
            <Link href={`/admin/products/${r.id}`} className="font-semibold hover:underline">
              {r.title}
            </Link>
            <p className="truncate text-xs text-muted">{r.slug}</p>
          </div>
        </div>
      );
    },
  },
  {
    id: "category",
    header: "Category",
    accessorFn: (r) => `${CATEGORY_LABEL[r.category]} ${r.subCategory}`,
    cell: ({ row }) => (
      <>
        {CATEGORY_LABEL[row.original.category]}
        <span className="block text-xs text-muted">{row.original.subCategory}</span>
      </>
    ),
  },
  {
    id: "price",
    header: "Price",
    accessorFn: (r) => r.salePrice ?? r.basePrice,
    cell: ({ row }) => {
      const r = row.original;
      if (r.salePrice === null) return <span className="tabular-nums">{formatPrice(r.basePrice)}</span>;
      return (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
          <span className="font-semibold">{formatPrice(r.salePrice)}</span>
          <span className="text-xs text-muted line-through">{formatPrice(r.basePrice)}</span>
          <Badge variant="sale">-{discountPercent(r.basePrice, r.salePrice)}%</Badge>
        </span>
      );
    },
  },
  {
    id: "stock",
    header: "Stock",
    accessorFn: (r) => r.totalStock,
    cell: ({ row }) => {
      const r = row.original;
      const low = r.lowCount - r.outCount;
      return (
        <div className="tabular-nums">
          {r.totalStock.toLocaleString("en-PK")}
          {r.outCount > 0 && (
            <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-sale">
              <XCircle className="size-3.5" aria-hidden /> {r.outCount} out
            </span>
          )}
          {low > 0 && (
            <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold">
              <AlertTriangle className="size-3.5" aria-hidden /> {low} low
            </span>
          )}
        </div>
      );
    },
  },
  { id: "variants", header: "Variants", accessorFn: (r) => r.variantCount, cell: ({ row }) => <span className="tabular-nums">{row.original.variantCount}</span> },
  {
    id: "status",
    header: "Status",
    accessorFn: (r) => (r.isActive ? "Active" : "Hidden"),
    cell: ({ row }) => (
      <span className="flex flex-col gap-1 text-xs font-semibold">
        {row.original.isActive ? (
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="size-4" aria-hidden /> Active
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-muted">
            <EyeOff className="size-4" aria-hidden /> Hidden
          </span>
        )}
        {row.original.isFeatured && (
          <span className="inline-flex items-center gap-1.5 font-medium text-muted">
            <Star className="size-3.5" aria-hidden /> Featured
          </span>
        )}
      </span>
    ),
  },
  {
    id: "updated",
    header: "Updated",
    accessorFn: (r) => r.updatedAt,
    cell: ({ row }) => <span className="whitespace-nowrap text-xs text-muted">{dateFmt.format(new Date(row.original.updatedAt))}</span>,
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    enableSorting: false,
    cell: ({ row }) => (
      <span className="flex items-center justify-end gap-4 whitespace-nowrap text-xs font-semibold">
        <Link href={`/admin/products/${row.original.id}`} className="underline underline-offset-4 hover:no-underline">
          Edit
        </Link>
        {row.original.isActive && (
          <a href={`/product/${row.original.slug}`} target="_blank" rel="noreferrer" aria-label={`View ${row.original.title} on the storefront`} className="inline-flex items-center gap-1 text-muted hover:text-ink">
            View <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
      </span>
    ),
  },
];

export function ProductsTable({ rows }: { rows: AdminProductRow[] }) {
  return <DataTable columns={columns} data={rows} caption="Products" searchPlaceholder="Search products…" empty="No products match these filters." pageSize={20} />;
}
