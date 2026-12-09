"use client";

import Link from "next/link";
import { CldImage } from "next-cloudinary";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Minus, Plus, ShoppingBag, Tag, Trash2, X } from "lucide-react";
import { useCartStore, useCartTotals, type CartItem } from "@/lib/cart-store";
import { formatPrice } from "@/lib/utils";

const SPRING = { type: "spring", stiffness: 380, damping: 38, mass: 0.9 } as const;

export function CartDrawer() {
  const isOpen = useCartStore((s) => s.isOpen);
  const closeCart = useCartStore((s) => s.closeCart);
  const items = useCartStore((s) => s.items);
  const totals = useCartTotals();
  const reduceMotion = useReducedMotion();

  return (
    // Radix Dialog supplies focus-trap, Esc-to-close, scroll-lock and aria wiring;
    // Framer Motion supplies the animation (forceMount + AnimatePresence).
    <Dialog.Root open={isOpen} onOpenChange={(o) => !o && closeCart()}>
      <AnimatePresence>
        {isOpen && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-ink/50"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.2 }}
              />
            </Dialog.Overlay>

            <Dialog.Content asChild forceMount aria-describedby={undefined}>
              <motion.aside
                className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-hairline bg-white shadow-none"
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={reduceMotion ? { duration: 0 } : SPRING}
              >
                {/* Header */}
                <header className="flex items-center justify-between border-b border-hairline px-5 py-4">
                  <Dialog.Title className="text-base font-semibold">
                    Your Bag <span className="font-normal text-muted">({totals.itemCount})</span>
                  </Dialog.Title>
                  <Dialog.Close
                    aria-label="Close bag"
                    className="grid size-9 place-items-center transition-colors hover:bg-surface"
                  >
                    <X className="size-5" />
                  </Dialog.Close>
                </header>

                {items.length === 0 ? (
                  <EmptyBag onClose={closeCart} />
                ) : (
                  <>
                    <ShippingProgress amountLeft={totals.amountToFreeShipping} threshold={totals.freeShippingThreshold} />

                    <ul className="flex-1 divide-y divide-hairline overflow-y-auto px-5">
                      <AnimatePresence initial={false} mode="popLayout">
                        {items.map((item) => (
                          <CartLine key={item.variantId} item={item} reduceMotion={!!reduceMotion} />
                        ))}
                      </AnimatePresence>
                    </ul>

                    {/* Footer */}
                    <footer className="space-y-3 border-t border-hairline bg-white px-5 py-4">
                      {totals.bundle.hint && (
                        <p className="flex items-start gap-2 bg-surface px-3 py-2 text-xs">
                          <Tag className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                          <span>
                            Add <strong>{totals.bundle.hint.need} more</strong> to unlock{" "}
                            <strong>{totals.bundle.hint.name}</strong>.
                          </span>
                        </p>
                      )}

                      <dl className="space-y-1.5 text-sm">
                        <Row label="Subtotal" value={formatPrice(totals.subtotal)} />
                        <AnimatePresence initial={false}>
                          {totals.bundle.applied.map((b) => (
                            <motion.div
                              key={b.ruleId}
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              exit={{ opacity: 0, height: 0 }}
                              className="overflow-hidden"
                            >
                              <Row
                                label={`Bundle: ${b.name}${b.times > 1 ? ` ×${b.times}` : ""}`}
                                value={`− ${formatPrice(b.saving)}`}
                                accent
                              />
                            </motion.div>
                          ))}
                        </AnimatePresence>
                        <Row
                          label="Shipping"
                          value={totals.shippingFee === 0 ? "Free" : formatPrice(totals.shippingFee)}
                        />
                        <div className="flex items-baseline justify-between border-t border-hairline pt-2 text-base font-semibold">
                          <dt>Total</dt>
                          <dd>{formatPrice(totals.totalAmount)}</dd>
                        </div>
                      </dl>

                      <Link
                        href="/checkout"
                        onClick={closeCart}
                        className="block bg-ink py-3.5 text-center text-sm font-semibold uppercase tracking-wide text-white transition-colors hover:bg-black active:bg-black"
                      >
                        Checkout · {formatPrice(totals.totalAmount)}
                      </Link>
                      <p className="text-center text-xs text-muted">Cash on Delivery & online payment available</p>
                    </footer>
                  </>
                )}
              </motion.aside>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

// ───────────────────────────── Pieces ─────────────────────────────

function Row({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-4 ${accent ? "font-medium text-sale" : ""}`}>
      <dt className={accent ? "" : "text-muted"}>{label}</dt>
      <dd className="shrink-0">{value}</dd>
    </div>
  );
}

function ShippingProgress({ amountLeft, threshold }: { amountLeft: number; threshold: number }) {
  const progress = Math.min(1, Math.max(0, (threshold - amountLeft) / threshold));
  const unlocked = amountLeft === 0;
  return (
    <div className="border-b border-hairline px-5 py-3">
      <p className="mb-2 text-xs">
        {unlocked ? (
          <strong>You've unlocked free shipping.</strong>
        ) : (
          <>
            Add <strong>{formatPrice(amountLeft)}</strong> more for <strong>free shipping</strong>
          </>
        )}
      </p>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        aria-label="Progress to free shipping"
        className="h-1.5 w-full bg-hairline"
      >
        {/* scaleX (not width) keeps the animation on the compositor. */}
        <motion.div
          className="h-full origin-left bg-ink"
          initial={false}
          animate={{ scaleX: progress }}
          transition={{ type: "spring", stiffness: 200, damping: 28 }}
        />
      </div>
    </div>
  );
}

function CartLine({ item, reduceMotion }: { item: CartItem; reduceMotion: boolean }) {
  const setQty = useCartStore((s) => s.setQty);
  const removeItem = useCartStore((s) => s.removeItem);
  const closeCart = useCartStore((s) => s.closeCart);
  const atMax = item.qty >= item.maxQty;
  const onSale = item.compareAtPrice > item.unitPrice;

  return (
    <motion.li
      layout={reduceMotion ? false : "position"}
      initial={reduceMotion ? false : { opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 48 }}
      transition={reduceMotion ? { duration: 0 } : SPRING}
      className="flex gap-4 bg-white py-4"
    >
      <Link
        href={`/product/${item.slug}`}
        onClick={closeCart}
        className="relative block aspect-[3/4] w-20 shrink-0 overflow-hidden bg-surface"
      >
        {item.image && (
          <CldImage src={item.image} alt={item.title} fill sizes="80px" className="object-cover" />
        )}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{item.title}</p>
            <p className="text-xs text-muted">
              {item.colorName} · {item.size}
            </p>
          </div>
          <button
            type="button"
            onClick={() => removeItem(item.variantId)}
            aria-label={`Remove ${item.title} from bag`}
            className="-mr-1 grid size-8 shrink-0 place-items-center text-muted transition-colors hover:text-ink"
          >
            <Trash2 className="size-4" />
          </button>
        </div>

        <div className="mt-auto flex items-end justify-between pt-2">
          <div className="flex items-center border border-hairline" role="group" aria-label={`Quantity for ${item.title}`}>
            <button
              type="button"
              onClick={() => setQty(item.variantId, item.qty - 1)}
              aria-label="Decrease quantity"
              className="grid size-8 place-items-center transition-colors hover:bg-surface"
            >
              <Minus className="size-3.5" />
            </button>
            <span className="w-8 text-center text-sm tabular-nums" aria-live="polite">
              {item.qty}
            </span>
            <button
              type="button"
              onClick={() => setQty(item.variantId, item.qty + 1)}
              disabled={atMax}
              aria-label={atMax ? "Maximum stock reached" : "Increase quantity"}
              className="grid size-8 place-items-center transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-transparent"
            >
              <Plus className="size-3.5" />
            </button>
          </div>

          <div className="text-right text-sm">
            <p className="font-semibold">{formatPrice(item.unitPrice * item.qty)}</p>
            {onSale && <p className="text-xs text-muted line-through">{formatPrice(item.compareAtPrice * item.qty)}</p>}
          </div>
        </div>
      </div>
    </motion.li>
  );
}

function EmptyBag({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-5 text-center">
      <ShoppingBag className="size-10 text-muted" aria-hidden />
      <div>
        <p className="font-medium">Your bag is empty</p>
        <p className="mt-1 text-sm text-muted">Fresh factory-direct pieces are waiting.</p>
      </div>
      <div className="flex w-full max-w-xs gap-2">
        <Link
          href="/men"
          onClick={onClose}
          className="flex-1 bg-ink py-3 text-center text-sm font-semibold text-white transition-colors hover:bg-black"
        >
          Shop Men
        </Link>
        <Link
          href="/babies"
          onClick={onClose}
          className="flex-1 border border-ink py-3 text-center text-sm font-semibold transition-colors hover:bg-ink hover:text-white"
        >
          Shop Babies
        </Link>
      </div>
    </div>
  );
}
