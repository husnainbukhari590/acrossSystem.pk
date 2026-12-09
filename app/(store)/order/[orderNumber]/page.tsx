import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PAYMENT_METHOD_LABEL } from "@/lib/constants";
import { getOrderConfirmation } from "@/lib/queries";
import { formatPrice } from "@/lib/utils";

export const metadata: Metadata = { title: "Order confirmed", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const ORDER_NUMBER = /^AS-[A-Z0-9]{6}-[A-Z0-9]{4}$/;

export default async function OrderConfirmationPage({ params }: { params: Promise<{ orderNumber: string }> }) {
  const { orderNumber } = await params;
  const normalized = orderNumber.toUpperCase();
  if (!ORDER_NUMBER.test(normalized)) notFound();
  const order = await getOrderConfirmation(normalized);
  if (!order) notFound();

  return (
    <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
      <div className="text-center">
        <CheckCircle2 className="mx-auto size-12" aria-hidden />
        <h1 className="mt-4 text-3xl font-black uppercase tracking-tight">Thank you!</h1>
        <p className="mt-2 text-sm text-muted">Your order has been placed.</p>
        <p className="mt-6 inline-block border border-ink px-5 py-3 text-lg font-bold tracking-wider" data-testid="order-number">
          {order.orderNumber}
        </p>
        <p className="mt-2 text-xs text-muted">Save this number — you’ll need it (and your mobile number) to track your order.</p>
      </div>

      <div className="mt-8 flex items-start gap-3 bg-surface p-4 text-sm">
        <MessageCircle className="mt-0.5 size-5 shrink-0" aria-hidden />
        <p>
          {order.paymentMethod === "COD" ? (
            <>Our team will confirm your order on <strong>WhatsApp</strong> before dispatch. Please keep <strong>{formatPrice(order.totalAmount)}</strong> ready in cash on delivery.</>
          ) : (
            <>We’ll message you on <strong>WhatsApp</strong> with secure payment details for <strong>{formatPrice(order.totalAmount)}</strong>. Your items are reserved for you in the meantime.</>
          )}
        </p>
      </div>

      <section aria-label="Order details" className="mt-8 border border-hairline">
        <ul className="divide-y divide-hairline">
          {order.items.map((i, idx) => (
            <li key={idx} className="flex items-start justify-between gap-4 p-4 text-sm">
              <span>
                <span className="block font-medium">{i.productTitle}</span>
                <span className="block text-xs text-muted">
                  {i.colorName} · {i.size} · Qty {i.quantity}
                </span>
              </span>
              <span className="font-semibold">{formatPrice(i.unitSellingPrice * i.quantity)}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1.5 border-t border-hairline bg-surface p-4 text-sm">
          <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{formatPrice(order.subtotal)}</dd></div>
          {order.discountAmount > 0 && (
            <div className="flex justify-between font-medium text-sale">
              <dt>Discounts{order.couponCode ? ` (${order.couponCode})` : ""}</dt>
              <dd>− {formatPrice(order.discountAmount)}</dd>
            </div>
          )}
          <div className="flex justify-between"><dt className="text-muted">Shipping</dt><dd>{order.shippingFee === 0 ? "Free" : formatPrice(order.shippingFee)}</dd></div>
          <div className="flex justify-between border-t border-ink pt-2 text-base font-bold"><dt>Total</dt><dd>{formatPrice(order.totalAmount)}</dd></div>
          <div className="flex justify-between pt-1 text-xs text-muted">
            <dt>Payment</dt>
            <dd>{PAYMENT_METHOD_LABEL[order.paymentMethod]} · Delivering to {order.city}</dd>
          </div>
        </dl>
      </section>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
        <Button asChild>
          <Link href={`/track-order?order=${encodeURIComponent(order.orderNumber)}`}>Track this order</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/new-arrivals">Continue shopping</Link>
        </Button>
      </div>
    </div>
  );
}
