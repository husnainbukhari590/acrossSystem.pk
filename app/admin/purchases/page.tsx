import type { Metadata } from "next";
import { PurchaseForm } from "@/components/admin/purchase-form";
import { PurchaseLedger } from "@/components/admin/purchase-ledger";
import { PageHeader } from "@/components/admin/ui";
import { earliestPurchaseDate, parseLedgerFilter, pktDateString } from "@/lib/admin/purchase-schema";
import { getPurchaseProductByVariant, listPurchaseLedger, listSuppliers } from "@/lib/admin/purchases";

export const metadata: Metadata = { title: "Purchases" };

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filter = parseLedgerFilter(sp);
  // The dashboard's "Restock" links arrive as /admin/purchases?variant=<id>.
  const variantId = typeof sp.variant === "string" ? sp.variant : undefined;

  const [suppliers, ledger, product] = await Promise.all([listSuppliers(), listPurchaseLedger(filter), variantId ? getPurchaseProductByVariant(variantId) : Promise.resolve(null)]);
  const now = new Date();

  return (
    <>
      <PageHeader
        title="Purchases"
        description="Record stock coming in from the factory. Each lot adds its units to stock and rolls the cost price of every variant it contains; the ledger below keeps the history."
      />
      <div className="space-y-8">
        <PurchaseForm today={pktDateString(now)} minDate={earliestPurchaseDate(now)} suppliers={suppliers} prefill={product && variantId ? { product, variantId } : null} />
        <PurchaseLedger ledger={ledger} filter={filter} />
      </div>
    </>
  );
}
