import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CsvImport } from "@/components/admin/csv-import";
import { PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { CSV_MAX_BYTES, CSV_MAX_PRODUCTS, CSV_MAX_ROWS } from "@/lib/admin/product-csv-limits";
import { PRODUCT_CSV_TEMPLATE } from "@/lib/admin/product-csv";

export const metadata: Metadata = { title: "Import products" };

const COLUMNS: [string, string][] = [
  ["slug", "Matches the row to a product (the URL name, e.g. classic-cotton-tee). Optional if title is given."],
  ["title, category, subCategory, description", "Product details. Category is MEN or BABIES. Fill them on the product's first row."],
  ["basePrice, salePrice", "Whole rupees. Leave salePrice empty for no discount."],
  ["sizeGuideType", "MEN_TOPS, MEN_BOTTOMS or BABY_WEAR. Defaults from the category."],
  ["isActive, isFeatured", "true or false. Defaults: active, not featured."],
  ["images", "Cloudinary public IDs separated by | — add ::Colour to tag one (navy-front::Navy|navy-back::Navy). The first is the primary photo."],
  ["fabricVideo", "Cloudinary public ID of a ~5 second clip."],
  ["colorName, colorHex, size", "The variant. colorHex is required the first time a colour appears (e.g. #1f2a44)."],
  ["sku", "Optional — generated if blank. Must be unique across the whole catalogue."],
  ["costPrice, priceOverride", "Whole rupees. priceOverride is a clearance price for just that variant."],
  ["stockQty, lowStockThreshold", "Opening stock and alert level for NEW variants. Defaults 0 and 5."],
];

export default function ImportProductsPage() {
  return (
    <>
      <PageHeader
        title="Import products"
        description="Bulk-create or update products from a spreadsheet saved as CSV."
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/admin/products">
              <ArrowLeft aria-hidden /> All products
            </Link>
          </Button>
        }
      />

      <div className="space-y-6">
        <Panel title="How importing works">
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            <li>Products that already exist (matched by slug) are <strong>updated</strong>; a blank cell keeps the current value. Nothing is ever deleted.</li>
            <li>
              Stock of an <strong>existing</strong> variant is never changed by an import — use Purchases for that. The stockQty column only sets opening stock on variants being created.
            </li>
            <li>Each product is saved on its own: a problem in one product never blocks the others.</li>
            <li>
              Limits per file: {CSV_MAX_ROWS.toLocaleString("en-PK")} rows, {CSV_MAX_PRODUCTS} products, {Math.round(CSV_MAX_BYTES / 1024)} KB. Wrap any text containing a comma in double quotes (spreadsheets do this for you).
            </li>
          </ul>
        </Panel>

        <CsvImport template={PRODUCT_CSV_TEMPLATE} />

        <Panel title="Column reference">
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[minmax(0,16rem)_1fr]">
            {COLUMNS.map(([name, text]) => (
              <div key={name} className="contents">
                <dt className="font-mono text-xs font-semibold">{name}</dt>
                <dd className="text-muted">{text}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
    </>
  );
}
