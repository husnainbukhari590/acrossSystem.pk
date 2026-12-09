"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CldImage } from "next-cloudinary";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Plus, X } from "lucide-react";
import { useCartStore } from "@/lib/cart-store";
import { SIZE_ORDER } from "@/lib/constants";
import { discountPercent, effectiveUnitPrice } from "@/lib/pricing";
import type { ProductCardData } from "@/lib/types";
import { cn, formatPrice } from "@/lib/utils";

const IMAGE_SIZES = "(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw";

export function ProductCard({
  product,
  priority = false,
  index = 0,
}: {
  product: ProductCardData;
  priority?: boolean;
  /** Position in its grid row; staggers the entrance animation. */
  index?: number;
}) {
  const reduceMotion = useReducedMotion();
  const addItem = useCartStore((s) => s.addItem);

  // Unique colours, in the order variants were created.
  const colors = useMemo(() => {
    const seen = new Map<string, string>();
    for (const v of product.variants) if (!seen.has(v.colorName)) seen.set(v.colorName, v.colorHex);
    return [...seen].map(([name, hex]) => ({ name, hex }));
  }, [product.variants]);

  const [colorName, setColorName] = useState<string | null>(() => {
    const primaryColor = product.images.find((i) => i.isPrimary)?.colorName;
    return primaryColor && colors.some((c) => c.name === primaryColor) ? primaryColor : (colors[0]?.name ?? null);
  });
  const [hovered, setHovered] = useState(false);
  const [tapOpen, setTapOpen] = useState(false); // touch: quick-add toggled by the "+" button
  const [focusWithin, setFocusWithin] = useState(false);
  const barOpen = hovered || tapOpen || focusWithin;

  // Images for the selected colour, falling back to colour-less (shared) images, then all.
  const [primary, secondary] = useMemo(() => {
    const sorted = [...product.images].sort(
      (a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder,
    );
    const forColor = sorted.filter((i) => i.colorName === colorName || i.colorName === null);
    const pool = forColor.length ? forColor : sorted;
    return [pool[0], pool[1]] as const;
  }, [product.images, colorName]);

  const sizesForColor = useMemo(
    () =>
      product.variants
        .filter((v) => v.colorName === colorName)
        .sort((a, b) => SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size)),
    [product.variants, colorName],
  );

  // Show the lowest price on offer for this colour, and the % off versus base.
  const price = useMemo(() => {
    const pool = sizesForColor.length ? sizesForColor : product.variants;
    const prices = pool.map((v) =>
      effectiveUnitPrice({ basePrice: product.basePrice, salePrice: product.salePrice, priceOverride: v.priceOverride }),
    );
    return prices.length ? Math.min(...prices) : effectiveUnitPrice(product);
  }, [sizesForColor, product]);
  const off = discountPercent(product.basePrice, price);
  const soldOut = product.variants.every((v) => v.stockQty <= 0);

  function quickAdd(variant: (typeof sizesForColor)[number]) {
    const unitPrice = effectiveUnitPrice({
      basePrice: product.basePrice,
      salePrice: product.salePrice,
      priceOverride: variant.priceOverride,
    });
    addItem({
      variantId: variant.id,
      productId: product.id,
      slug: product.slug,
      title: product.title,
      category: product.category,
      colorName: variant.colorName,
      size: variant.size,
      image: primary?.url ?? null,
      unitPrice,
      compareAtPrice: product.basePrice,
      maxQty: variant.stockQty,
    });
    setTapOpen(false);
  }

  const imageProps = (img: NonNullable<typeof primary>) => ({
    src: img.url,
    alt: "",
    fill: true,
    sizes: IMAGE_SIZES,
    className: "object-cover",
    ...(img.blurDataUrl ? { placeholder: "blur" as const, blurDataURL: img.blurDataUrl } : {}),
  });

  return (
    <motion.article
      initial={reduceMotion ? false : { opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.4, delay: (index % 4) * 0.06, ease: [0.22, 1, 0.36, 1] }}
      className="group relative"
      onHoverStart={() => setHovered(true)}
      onHoverEnd={() => setHovered(false)}
      onFocusCapture={() => setFocusWithin(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocusWithin(false);
      }}
    >
      {/* ── Media ── */}
      <div className="relative aspect-[3/4] overflow-hidden bg-surface">
        <Link href={`/product/${product.slug}`} className="absolute inset-0 z-0" aria-label={product.title}>
          {primary && (
            <CldImage
              {...imageProps(primary)}
              alt={`${product.title} – ${colorName ?? "front"}`}
              priority={priority}
            />
          )}
          {/* Second image crossfades in — opacity only, so it stays on the compositor (60fps). */}
          {secondary && (
            <motion.div
              className="absolute inset-0"
              initial={false}
              animate={{ opacity: hovered ? 1 : 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.35, ease: "easeOut" }}
              aria-hidden
            >
              <CldImage {...imageProps(secondary)} />
            </motion.div>
          )}
        </Link>

        {/* Solid crimson badge */}
        {off > 0 && !soldOut && (
          <span className="pointer-events-none absolute left-2 top-2 z-10 bg-sale px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
            -{off}% OFF
          </span>
        )}
        {soldOut && (
          <span className="pointer-events-none absolute left-2 top-2 z-10 bg-ink px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
            Sold out
          </span>
        )}

        {/* Touch-friendly toggle — hover doesn't exist on phones. */}
        {!soldOut && (
          <button
            type="button"
            onClick={() => setTapOpen((o) => !o)}
            aria-expanded={barOpen}
            aria-label={tapOpen ? "Close quick add" : `Quick add ${product.title}`}
            className="absolute right-2 top-2 z-20 grid size-9 place-items-center border border-hairline bg-white text-ink transition-colors hover:bg-ink hover:text-white md:hidden"
          >
            {tapOpen ? <X className="size-4" /> : <Plus className="size-4" />}
          </button>
        )}

        {/* Slide-up quick-add size bar */}
        <AnimatePresence>
          {barOpen && !soldOut && (
            <motion.div
              key="quick-add"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 38 }}
              className="absolute inset-x-0 bottom-0 z-20 border-t border-hairline bg-white p-3"
              role="group"
              aria-label={`Quick add ${product.title} — choose a size`}
            >
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted">Quick add — select size</p>
              <div className="flex flex-wrap gap-1.5">
                {sizesForColor.map((v) => {
                  const out = v.stockQty <= 0;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={out}
                      onClick={() => quickAdd(v)}
                      aria-label={out ? `Size ${v.size}, sold out` : `Add size ${v.size} to bag`}
                      className={cn(
                        "min-w-11 border px-2.5 py-2 text-xs font-medium transition-colors",
                        out
                          ? "cursor-not-allowed border-hairline text-muted line-through"
                          : "border-ink text-ink hover:bg-ink hover:text-white",
                      )}
                    >
                      {v.size}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ── Meta ── */}
      <div className="mt-3 space-y-1.5">
        <h3 className="line-clamp-1 text-sm font-medium">
          <Link href={`/product/${product.slug}`} className="hover:underline">
            {product.title}
          </Link>
        </h3>

        <div className="flex items-baseline gap-2 text-sm">
          <span className="font-semibold">{formatPrice(price)}</span>
          {off > 0 && <span className="text-muted line-through">{formatPrice(product.basePrice)}</span>}
        </div>

        {colors.length > 1 && (
          <ul className="flex gap-1.5 pt-0.5" aria-label="Colours">
            {colors.map((c) => {
              const active = c.name === colorName;
              return (
                <li key={c.name}>
                  <button
                    type="button"
                    onClick={() => setColorName(c.name)}
                    onMouseEnter={() => setColorName(c.name)}
                    aria-label={c.name}
                    aria-pressed={active}
                    className={cn(
                      "grid size-5 place-items-center rounded-full border bg-white transition-colors",
                      active ? "border-ink" : "border-hairline hover:border-muted",
                    )}
                  >
                    <span className="size-3.5 rounded-full border border-black/10" style={{ backgroundColor: c.hex }} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </motion.article>
  );
}
