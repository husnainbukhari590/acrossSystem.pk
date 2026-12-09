"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CldImage } from "next-cloudinary";
import { AlertTriangle, Banknote, CreditCard, Loader2, Tag, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Textarea } from "@/components/ui/input";
import { useCartHydrated, useCartStore, useCartTotals } from "@/lib/cart-store";
import type { Quote } from "@/lib/inventory";
import { cn, formatPrice } from "@/lib/utils";
import { placeOrderAction, quoteAction, type CheckoutState } from "./actions";

type Method = "COD" | "ONLINE";

const PK_CITIES = ["Karachi", "Lahore", "Islamabad", "Rawalpindi", "Faisalabad", "Multan", "Peshawar", "Quetta", "Sialkot", "Gujranwala", "Hyderabad", "Sargodha"];

export function CheckoutForm() {
  const router = useRouter();
  const hydrated = useCartHydrated();
  const items = useCartStore((s) => s.items);
  const clear = useCartStore((s) => s.clear);
  const openCart = useCartStore((s) => s.openCart);
  const localTotals = useCartTotals();

  const [method, setMethod] = useState<Method>("COD");
  const [couponInput, setCouponInput] = useState("");
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [quote, setQuote] = useState<{ key: string; data: Quote } | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [state, setState] = useState<CheckoutState>({ status: "idle" });
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const lines = useMemo(() => items.map((i) => ({ variantId: i.variantId, quantity: i.qty })), [items]);
  const key = useMemo(() => JSON.stringify([lines, appliedCode]), [lines, appliedCode]);

  // ── Authoritative quote from the server (DB prices, coupon, stock) ──
  useEffect(() => {
    if (!hydrated || lines.length === 0) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await quoteAction(lines, appliedCode ?? undefined);
        if (cancelled) return;
        if (res.ok) {
          setQuote({ key, data: res.quote });
          setQuoteError(null);
        } else {
          setQuote(null);
          setQuoteError(res.message);
        }
      } catch {
        if (!cancelled) setQuoteError("We couldn't refresh your prices. Totals shown are estimates.");
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [hydrated, key, lines, appliedCode]);

  const current = quote?.key === key ? quote.data : null;
  const totals = current?.totals ?? localTotals;
  const issues = current?.issues ?? [];
  const unitPriceOf = (variantId: string, fallback: number) => current?.lines.find((l) => l.variantId === variantId)?.unitPrice ?? fallback;

  // ── Outcome handling ──
  useEffect(() => {
    if (state.status === "success") {
      clear();
      router.replace(`/order/${state.orderNumber}`);
    } else if (state.status === "error" && state.fieldErrors) {
      const first = Object.keys(state.fieldErrors).find((k) => k !== "items");
      if (first) formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    }
  }, [state, clear, router]);

  function applyCoupon() {
    const code = couponInput.trim().toUpperCase();
    if (code) setAppliedCode(code);
  }
  function removeCoupon() {
    setAppliedCode(null);
    setCouponInput("");
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || items.length === 0 || issues.length > 0) return;
    const fd = new FormData(e.currentTarget);
    fd.set("paymentMethod", method);
    fd.set("couponCode", current ? (current.coupon?.code ?? "") : (appliedCode ?? ""));
    fd.set("items", JSON.stringify(lines));
    startTransition(async () => {
      try {
        setState(await placeOrderAction(fd));
      } catch {
        setState({ status: "error", message: "Network problem — please check your connection and try again." });
      }
    });
  }

  // ── Early states ──
  if (!hydrated) {
    return (
      <div className="flex items-center gap-3 py-24 text-sm text-muted" role="status">
        <Loader2 className="size-4 animate-spin" aria-hidden /> Loading your bag…
      </div>
    );
  }
  if (state.status === "success") {
    return (
      <div className="py-24 text-center" role="status">
        <p className="text-lg font-semibold">Order placed — taking you to your confirmation…</p>
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="border border-hairline py-20 text-center">
        <p className="font-medium">Your bag is empty</p>
        <p className="mt-1 text-sm text-muted">Add something you love, then come back to check out.</p>
        <div className="mt-6 flex justify-center gap-3">
          <Button asChild>
            <Link href="/men">Shop Men</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/babies">Shop Babies</Link>
          </Button>
        </div>
      </div>
    );
  }

  const fe = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const canSubmit = !pending && issues.length === 0;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:gap-14">
      {/* ── Details ── */}
      <form id="checkout-form" ref={formRef} onSubmit={onSubmit} noValidate className="space-y-10">
        {state.status === "error" && state.message && (
          <p role="alert" className="flex items-start gap-2 border border-sale p-3 text-sm text-sale">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            {state.message}
          </p>
        )}

        <fieldset className="space-y-4">
          <legend className="mb-1 text-sm font-bold uppercase tracking-wide">1. Contact</legend>
          <div>
            <Label htmlFor="name">Full name</Label>
            <Input id="name" name="name" autoComplete="name" required aria-invalid={!!fe.name} />
            <FieldError message={fe.name} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="phone">Mobile (WhatsApp)</Label>
              <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0300 1234567" required aria-invalid={!!fe.phone} />
              <FieldError message={fe.phone} />
            </div>
            <div>
              <Label htmlFor="email">
                Email <span className="font-normal normal-case text-muted">(optional)</span>
              </Label>
              <Input id="email" name="email" type="email" autoComplete="email" aria-invalid={!!fe.email} />
              <FieldError message={fe.email} />
            </div>
          </div>
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="mb-1 text-sm font-bold uppercase tracking-wide">2. Delivery</legend>
          <div>
            <Label htmlFor="city">City</Label>
            <Input id="city" name="city" list="pk-cities" autoComplete="address-level2" required aria-invalid={!!fe.city} />
            <datalist id="pk-cities">
              {PK_CITIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <FieldError message={fe.city} />
          </div>
          <div>
            <Label htmlFor="address">Full address</Label>
            <Textarea id="address" name="address" autoComplete="street-address" placeholder="House / street / area / landmark" required aria-invalid={!!fe.address} />
            <FieldError message={fe.address} />
          </div>
          <div>
            <Label htmlFor="notes">
              Order notes <span className="font-normal normal-case text-muted">(optional)</span>
            </Label>
            <Textarea id="notes" name="notes" className="min-h-16" aria-invalid={!!fe.notes} />
            <FieldError message={fe.notes} />
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-3 text-sm font-bold uppercase tracking-wide">3. Payment</legend>
          <div role="radiogroup" aria-label="Payment method" className="grid gap-3 sm:grid-cols-2">
            <PayOption
              checked={method === "COD"}
              onSelect={() => setMethod("COD")}
              icon={<Banknote className="size-5" aria-hidden />}
              title="Cash on Delivery"
              body="Pay in cash when your order arrives."
            />
            <PayOption
              checked={method === "ONLINE"}
              onSelect={() => setMethod("ONLINE")}
              icon={<CreditCard className="size-5" aria-hidden />}
              title="Pay online"
              body="We’ll WhatsApp you secure payment details to confirm."
            />
          </div>
        </fieldset>
      </form>

      {/* ── Summary ── */}
      <aside aria-label="Order summary" className="h-fit border border-hairline bg-surface p-5 sm:p-6 lg:sticky lg:top-24">
        <h2 className="mb-4 text-sm font-bold uppercase tracking-wide">Order summary</h2>

        {issues.length > 0 && (
          <div role="alert" className="mb-4 border border-sale bg-white p-3 text-sm">
            <p className="mb-1 flex items-center gap-2 font-semibold text-sale">
              <AlertTriangle className="size-4" aria-hidden /> Please update your bag
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sale">
              {issues.map((i) => (
                <li key={i.variantId}>{i.message}</li>
              ))}
            </ul>
            <Button type="button" size="sm" variant="outline" className="mt-3" onClick={openCart}>
              Edit bag
            </Button>
          </div>
        )}
        {quoteError && <p className="mb-4 text-xs text-muted">{quoteError}</p>}

        <ul className="divide-y divide-hairline">
          {items.map((i) => (
            <li key={i.variantId} className="flex gap-3 py-3 first:pt-0">
              <span className="relative block aspect-[3/4] w-14 shrink-0 overflow-hidden bg-white">
                {i.image && <CldImage src={i.image} alt="" fill sizes="56px" className="object-cover" />}
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate font-medium">{i.title}</span>
                <span className="block text-xs text-muted">
                  {i.colorName} · {i.size} · Qty {i.qty}
                </span>
              </span>
              <span className="text-sm font-semibold">{formatPrice(unitPriceOf(i.variantId, i.unitPrice) * i.qty)}</span>
            </li>
          ))}
        </ul>

        {/* Coupon */}
        <div className="mt-4 border-t border-hairline pt-4">
          {current?.coupon ? (
            <div className="flex items-center justify-between bg-white px-3 py-2 text-sm">
              <span className="flex items-center gap-2 font-medium">
                <Tag className="size-4" aria-hidden /> {current.coupon.code} applied
              </span>
              <button type="button" onClick={removeCoupon} aria-label="Remove coupon" className="grid size-6 place-items-center hover:bg-surface">
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <div>
              <Label htmlFor="coupon">Coupon code</Label>
              <div className="flex gap-2">
                <Input
                  id="coupon"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      applyCoupon();
                    }
                  }}
                  placeholder="WELCOME10"
                  autoCapitalize="characters"
                  maxLength={32}
                />
                <Button type="button" variant="outline" onClick={applyCoupon} disabled={!couponInput.trim()}>
                  Apply
                </Button>
              </div>
              {current?.couponError && (
                <p role="alert" className="mt-1.5 text-xs text-sale">
                  {current.couponError}
                </p>
              )}
            </div>
          )}
        </div>

        <dl className="mt-4 space-y-1.5 border-t border-hairline pt-4 text-sm">
          <Row label="Subtotal" value={formatPrice(totals.subtotal)} />
          {totals.bundle.applied.map((b) => (
            <Row key={b.ruleId} label={`Bundle: ${b.name}${b.times > 1 ? ` ×${b.times}` : ""}`} value={`− ${formatPrice(b.saving)}`} accent />
          ))}
          {totals.couponDiscount > 0 && <Row label={`Coupon ${current?.coupon?.code ?? ""}`} value={`− ${formatPrice(totals.couponDiscount)}`} accent />}
          <Row label="Shipping" value={totals.shippingFee === 0 ? "Free" : formatPrice(totals.shippingFee)} />
          <div className="flex items-baseline justify-between border-t border-ink pt-3 text-lg font-bold">
            <dt>Total</dt>
            <dd>{formatPrice(totals.totalAmount)}</dd>
          </div>
        </dl>

        <Button type="submit" form="checkout-form" size="lg" className="mt-5 w-full" disabled={!canSubmit}>
          {pending && <Loader2 className="animate-spin" />}
          {pending ? "Placing order…" : `Place order · ${formatPrice(totals.totalAmount)}`}
        </Button>
        <p className="mt-3 text-center text-xs text-muted">
          {method === "COD" ? "You’ll pay in cash on delivery." : "We’ll WhatsApp you payment details right after you order."}{" "}
          Our team confirms every order on WhatsApp.
        </p>
      </aside>
    </div>
  );
}

function Row({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", accent && "font-medium text-sale")}>
      <dt className={accent ? "" : "text-muted"}>{label}</dt>
      <dd className="shrink-0">{value}</dd>
    </div>
  );
}

function PayOption({ checked, onSelect, icon, title, body }: { checked: boolean; onSelect: () => void; icon: React.ReactNode; title: string; body: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={cn("flex items-start gap-3 border p-4 text-left transition-colors", checked ? "border-ink bg-surface" : "border-hairline hover:border-ink")}
    >
      <span className="mt-0.5">{icon}</span>
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="mt-0.5 block text-xs text-muted">{body}</span>
      </span>
    </button>
  );
}
