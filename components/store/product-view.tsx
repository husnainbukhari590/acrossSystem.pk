"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, Minus, Plus, ShoppingBag, Truck } from "lucide-react";
import { useCartStore } from "@/lib/cart-store";
import { CATEGORY_LABEL, FREE_SHIPPING_THRESHOLD, SIZE_ORDER } from "@/lib/constants";
import { discountPercent, effectiveUnitPrice } from "@/lib/pricing";
import type { ProductViewData } from "@/lib/types";
import { cn, formatPrice } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PdpGallery, type GallerySlide } from "./pdp-gallery";
import { SizeGuide } from "./size-guide";

type Variant = ProductViewData["variants"][number];

export function ProductView({ product }: { product: ProductViewData }) {
  const reduce = useReducedMotion();
  const addItem = useCartStore((s) => s.addItem);

  const priceOf = (v: Pick<Variant, "priceOverride">) =>
    effectiveUnitPrice({ basePrice: product.basePrice, salePrice: product.salePrice, priceOverride: v.priceOverride });

  // ── colours ──
  const colors = useMemo(() => {
    const seen = new Map<string, string>();
    for (const v of product.variants) if (!seen.has(v.colorName)) seen.set(v.colorName, v.colorHex);
    return [...seen].map(([name, hex]) => ({
      name,
      hex,
      inStock: product.variants.some((v) => v.colorName === name && v.stockQty > 0),
    }));
  }, [product.variants]);

  const [colorName, setColorName] = useState(() => {
    const primaryColor = product.images.find((i) => i.isPrimary)?.colorName;
    const preferred = colors.find((c) => c.name === primaryColor && c.inStock) ?? colors.find((c) => c.inStock) ?? colors[0];
    return preferred?.name ?? "";
  });
  const [size, setSize] = useState<string | null>(null);
  const [sizeError, setSizeError] = useState(false);

  const colorVariants = useMemo(
    () =>
      product.variants
        .filter((v) => v.colorName === colorName)
        .sort((a, b) => SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size)),
    [product.variants, colorName],
  );
  const selected = colorVariants.find((v) => v.size === size) ?? null;
  const allSoldOut = product.variants.every((v) => v.stockQty <= 0);

  function selectColor(name: string) {
    setColorName(name);
    // Keep the chosen size only if that colour also has it in stock.
    setSize((prev) => (prev && product.variants.some((v) => v.colorName === name && v.size === prev && v.stockQty > 0) ? prev : null));
  }

  // ── price ──
  const prices = colorVariants.map(priceOf);
  const minPrice = prices.length ? Math.min(...prices) : effectiveUnitPrice(product);
  const maxPrice = prices.length ? Math.max(...prices) : minPrice;
  const price = selected ? priceOf(selected) : minPrice;
  const hasRange = !selected && minPrice !== maxPrice;
  const off = discountPercent(product.basePrice, price);

  // ── gallery media for the selected colour (+ shared images, + fabric video) ──
  const slides = useMemo<GallerySlide[]>(() => {
    const forColor = product.images.filter((i) => i.colorName === colorName || i.colorName === null);
    const pool = [...(forColor.length ? forColor : product.images)].sort(
      (a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder,
    );
    const list: GallerySlide[] = pool.map((img, i) => ({
      type: "image",
      key: `${img.url}-${i}`,
      url: img.url,
      alt: `${product.title} — ${colorName}${pool.length > 1 ? `, view ${i + 1}` : ""}`,
      blurDataUrl: img.blurDataUrl,
    }));
    if (product.video) {
      list.push({ type: "video", key: "fabric-video", src: product.video.src, poster: product.video.poster, alt: `${product.title} fabric close-up` });
    }
    return list;
  }, [product.images, product.video, product.title, colorName]);

  // ── add to bag ──
  const sizesRef = useRef<HTMLDivElement>(null);
  const [justAdded, setJustAdded] = useState(false);
  useEffect(() => {
    if (!justAdded) return;
    const t = setTimeout(() => setJustAdded(false), 1800);
    return () => clearTimeout(t);
  }, [justAdded]);

  function handleAdd() {
    if (allSoldOut) return;
    if (!selected) {
      setSizeError(true);
      sizesRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
      return;
    }
    if (selected.stockQty <= 0) return;
    const firstImage = product.images.find((i) => i.colorName === colorName) ?? product.images.find((i) => i.colorName === null) ?? product.images[0];
    addItem({
      variantId: selected.id,
      productId: product.id,
      slug: product.slug,
      title: product.title,
      category: product.category,
      colorName: selected.colorName,
      size: selected.size,
      image: firstImage?.url ?? null,
      unitPrice: priceOf(selected),
      compareAtPrice: product.basePrice,
      maxQty: selected.stockQty,
    });
    setJustAdded(true);
  }

  // Sticky mobile bar appears only while the in-page CTA is off-screen.
  const ctaRef = useRef<HTMLDivElement>(null);
  const [ctaVisible, setCtaVisible] = useState(true);
  useEffect(() => {
    const el = ctaRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(([entry]) => setCtaVisible(entry?.isIntersecting ?? true), { threshold: 0 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const ctaLabel = allSoldOut ? "Sold out" : justAdded ? "Added to bag" : selected ? "Add to bag" : "Select a size";
  const lowStock = selected && selected.stockQty > 0 && selected.stockQty <= selected.lowStockThreshold;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-14">
      <PdpGallery slides={slides} resetKey={colorName} />

      <div className="lg:sticky lg:top-24 lg:self-start">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
          {CATEGORY_LABEL[product.category]} · {product.subCategory}
        </p>
        <h1 className="mt-2 text-2xl font-bold leading-tight sm:text-3xl">{product.title}</h1>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="text-2xl font-bold" aria-live="polite">
            {hasRange && <span className="mr-1 text-sm font-medium text-muted">From</span>}
            {formatPrice(price)}
          </p>
          {off > 0 && (
            <>
              <p className="text-base text-muted line-through">{formatPrice(product.basePrice)}</p>
              <Badge variant="sale">-{off}% OFF</Badge>
            </>
          )}
        </div>

        {/* Colour */}
        {colors.length > 0 && (
          <fieldset className="mt-7">
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wide">
              Colour: <span className="font-normal normal-case text-muted">{colorName}</span>
            </legend>
            <div role="radiogroup" aria-label="Colour" className="flex flex-wrap gap-2.5">
              {colors.map((c) => {
                const active = c.name === colorName;
                return (
                  <button
                    key={c.name}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={c.inStock ? c.name : `${c.name}, sold out`}
                    onClick={() => selectColor(c.name)}
                    className={cn(
                      "relative grid size-10 place-items-center border bg-white transition-colors",
                      active ? "border-ink" : "border-hairline hover:border-muted",
                    )}
                  >
                    <span className="size-6 border border-black/10" style={{ backgroundColor: c.hex }} />
                    {!c.inStock && <span aria-hidden className="absolute h-px w-9 rotate-45 bg-ink" />}
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Size */}
        <div ref={sizesRef} className="mt-6">
          <div className="mb-2 flex items-center justify-between">
            <p id="size-label" className="text-xs font-semibold uppercase tracking-wide">
              Size{selected ? <span className="font-normal normal-case text-muted">: {selected.size}</span> : null}
            </p>
            <SizeGuide type={product.sizeGuideType} highlightSize={size} />
          </div>
          <div
            role="radiogroup"
            aria-labelledby="size-label"
            aria-describedby={sizeError ? "size-error" : undefined}
            className="flex flex-wrap gap-2"
          >
            {colorVariants.map((v) => {
              const out = v.stockQty <= 0;
              const active = v.size === size;
              return (
                <button
                  key={v.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={out}
                  aria-label={out ? `Size ${v.size}, sold out` : `Size ${v.size}`}
                  onClick={() => {
                    setSize(v.size);
                    setSizeError(false);
                  }}
                  className={cn(
                    "min-w-14 border px-4 py-3 text-sm font-medium transition-colors",
                    active && "border-ink bg-ink text-white",
                    !active && !out && "border-hairline hover:border-ink",
                    out && "cursor-not-allowed border-hairline text-muted line-through",
                  )}
                >
                  {v.size}
                </button>
              );
            })}
          </div>
          <AnimatePresence>
            {sizeError && (
              <motion.p
                id="size-error"
                role="alert"
                initial={reduce ? false : { opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="mt-2 text-sm font-medium text-sale"
              >
                Please select a size to continue.
              </motion.p>
            )}
          </AnimatePresence>
          {lowStock && selected && <p className="mt-3 text-sm font-medium text-sale">Only {selected.stockQty} left in this size.</p>}
        </div>

        {/* CTA */}
        <div ref={ctaRef} className="mt-7">
          <Button
            size="lg"
            className="w-full"
            disabled={allSoldOut}
            onClick={handleAdd}
            data-testid="add-to-bag"
          >
            {justAdded ? <Check /> : <ShoppingBag />}
            {ctaLabel}
          </Button>
        </div>

        <ul className="mt-5 space-y-2 text-sm text-muted">
          <li className="flex items-center gap-2">
            <Truck className="size-4 shrink-0 text-ink" aria-hidden />
            Cash on Delivery available · Free shipping over {formatPrice(FREE_SHIPPING_THRESHOLD)}
          </li>
        </ul>

        {/* Details */}
        <div className="mt-8 border-t border-hairline">
          <Detail title="Description" defaultOpen>
            <p className="whitespace-pre-line">{product.description}</p>
          </Detail>
          {(product.fabricDetails || product.careInstructions) && (
            <Detail title="Fabric & care">
              {product.fabricDetails && (
                <p className="whitespace-pre-line">
                  <strong className="font-semibold text-ink">Fabric: </strong>
                  {product.fabricDetails}
                </p>
              )}
              {product.careInstructions && (
                <p className="mt-3 whitespace-pre-line">
                  <strong className="font-semibold text-ink">Care: </strong>
                  {product.careInstructions}
                </p>
              )}
            </Detail>
          )}
        </div>
      </div>

      {/* Sticky mobile Add-to-Bag bar */}
      <AnimatePresence>
        {!ctaVisible && (
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 38 }}
            className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-4 border-t border-hairline bg-white px-4 py-3 md:hidden"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-muted">{product.title}</p>
              <p className="text-base font-bold">
                {hasRange && <span className="mr-1 text-xs font-medium text-muted">From</span>}
                {formatPrice(price)}
              </p>
            </div>
            <Button className="shrink-0" disabled={allSoldOut} onClick={handleAdd} data-testid="add-to-bag-sticky">
              {justAdded ? <Check /> : <ShoppingBag />}
              {ctaLabel}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Detail({ title, defaultOpen, children }: { title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <details className="group border-b border-hairline" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center justify-between py-4 text-sm font-semibold uppercase tracking-wide [&::-webkit-details-marker]:hidden">
        {title}
        <Plus className="size-4 group-open:hidden" aria-hidden />
        <Minus className="hidden size-4 group-open:block" aria-hidden />
      </summary>
      <div className="pb-5 text-sm leading-relaxed text-muted">{children}</div>
    </details>
  );
}
