"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, PackageX, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/input";
import { ORDER_FLOW, ORDER_STATUS_LABEL, PAYMENT_METHOD_LABEL, PAYMENT_STATUS_LABEL } from "@/lib/constants";
import { cn, formatPrice } from "@/lib/utils";
import { trackOrderAction, type TrackState } from "./actions";

export function TrackForm({ defaultOrder }: { defaultOrder: string }) {
  const [state, setState] = useState<TrackState>({ status: "idle" });
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      try {
        setState(await trackOrderAction(fd));
      } catch {
        setState({ status: "error", message: "Network problem — please check your connection and try again." });
      }
    });
  }

  const fe = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="mt-8 grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <Label htmlFor="orderNumber">Order number</Label>
          <Input id="orderNumber" name="orderNumber" defaultValue={defaultOrder} placeholder="AS-XXXXXX-XXXX" autoCapitalize="characters" autoComplete="off" required aria-invalid={!!fe.orderNumber} />
          <FieldError message={fe.orderNumber} />
        </div>
        <div>
          <Label htmlFor="phone">Mobile number</Label>
          <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0300 1234567" required aria-invalid={!!fe.phone} />
          <FieldError message={fe.phone} />
        </div>
        <Button type="submit" disabled={pending} className="sm:h-11">
          {pending && <Loader2 className="animate-spin" />}
          Track
        </Button>
      </form>

      <div aria-live="polite" className="mt-8">
        {state.status === "error" && !state.fieldErrors && (
          <p role="alert" className="flex items-center gap-2 border border-hairline p-4 text-sm">
            <PackageX className="size-5 shrink-0" aria-hidden />
            {state.message}
          </p>
        )}
        {state.status === "found" && <Result order={state.order} />}
      </div>
    </>
  );
}

function Result({ order }: { order: Extract<TrackState, { status: "found" }>["order"] }) {
  const rto = order.orderStatus === "RTO";
  const currentIndex = ORDER_FLOW.indexOf(order.orderStatus as (typeof ORDER_FLOW)[number]);
  const placed = new Date(order.createdAt).toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" });

  return (
    <section aria-label="Order status" className="border border-hairline">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface p-4">
        <div>
          <p className="text-xs text-muted">Order</p>
          <p className="font-bold tracking-wider">{order.orderNumber}</p>
        </div>
        <p className="text-xs text-muted">Placed {placed} · {order.city}</p>
      </header>

      <div className="p-5">
        {rto ? (
          <p className="border border-sale p-3 text-sm font-medium text-sale">
            This order was returned to origin. If you weren’t expecting this, please contact us on WhatsApp.
          </p>
        ) : (
          <ol className="grid grid-cols-5 gap-1" aria-label="Progress">
            {ORDER_FLOW.map((step, i) => {
              const done = i <= currentIndex;
              return (
                <li key={step} className="text-center" aria-current={i === currentIndex ? "step" : undefined}>
                  <span className={cn("mx-auto grid size-8 place-items-center border text-xs font-bold", done ? "border-ink bg-ink text-white" : "border-hairline text-muted")}>
                    {done ? <Check className="size-4" aria-hidden /> : i + 1}
                  </span>
                  <span className={cn("mt-2 block text-[11px] font-medium leading-tight", done ? "text-ink" : "text-muted")}>{ORDER_STATUS_LABEL[step]}</span>
                </li>
              );
            })}
          </ol>
        )}

        {(order.courierName || order.trackingNumber) && (
          <p className="mt-5 flex items-center gap-2 bg-surface p-3 text-sm">
            <Truck className="size-4 shrink-0" aria-hidden />
            <span>
              {order.courierName ?? "Courier"}
              {order.trackingNumber && <> · Tracking <strong className="tracking-wide">{order.trackingNumber}</strong></>}
            </span>
          </p>
        )}
      </div>

      <ul className="divide-y divide-hairline border-t border-hairline">
        {order.items.map((i, idx) => (
          <li key={idx} className="flex justify-between gap-4 p-4 text-sm">
            <span>
              <span className="block font-medium">{i.productTitle}</span>
              <span className="text-xs text-muted">{i.colorName} · {i.size} · Qty {i.quantity}</span>
            </span>
            <span className="font-semibold">{formatPrice(i.unitSellingPrice * i.quantity)}</span>
          </li>
        ))}
      </ul>
      <p className="flex flex-wrap justify-between gap-2 border-t border-hairline bg-surface p-4 text-sm">
        <span className="text-muted">
          {PAYMENT_METHOD_LABEL[order.paymentMethod]} · {PAYMENT_STATUS_LABEL[order.paymentStatus]}
        </span>
        <strong>Total {formatPrice(order.totalAmount)}</strong>
      </p>
    </section>
  );
}
