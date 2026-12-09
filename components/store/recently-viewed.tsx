"use client";

import { useEffect } from "react";
import Link from "next/link";
import { CldImage } from "next-cloudinary";
import { useRecentlyViewedStore, type RecentItem } from "@/lib/recently-viewed-store";
import { discountPercent } from "@/lib/pricing";
import { formatPrice } from "@/lib/utils";
import { SectionHeading } from "./section-heading";

/**
 * Records `current` into the persisted "recently viewed" list, then shows the OTHER items.
 * Rehydrate first, add second — otherwise the stored list would overwrite the new entry.
 */
export function RecentlyViewed({ current }: { current: RecentItem }) {
  const items = useRecentlyViewedStore((s) => s.items);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve(useRecentlyViewedStore.persist.rehydrate()).then(() => {
      if (!cancelled) useRecentlyViewedStore.getState().add(current);
    });
    return () => {
      cancelled = true;
    };
    // `current` is a fresh object each render; its slug is the real identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current.slug]);

  const others = items.filter((i) => i.slug !== current.slug).slice(0, 4);
  if (others.length === 0) return null;

  return (
    <section aria-label="Recently viewed" className="mt-20">
      <SectionHeading title="Recently Viewed" />
      <ul className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 md:grid-cols-4">
        {others.map((i) => {
          const off = discountPercent(i.compareAt, i.price);
          return (
            <li key={i.slug}>
              <Link href={`/product/${i.slug}`} className="group block">
                <span className="relative block aspect-[3/4] overflow-hidden bg-surface">
                  {i.image && (
                    <CldImage
                      src={i.image}
                      alt=""
                      fill
                      sizes="(min-width: 768px) 25vw, 50vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  )}
                  {off > 0 && (
                    <span className="absolute left-2 top-2 bg-sale px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-white">
                      -{off}% OFF
                    </span>
                  )}
                </span>
                <span className="mt-3 block truncate text-sm font-medium">{i.title}</span>
                <span className="mt-1 flex items-baseline gap-2 text-sm">
                  <span className="font-semibold">{formatPrice(i.price)}</span>
                  {off > 0 && <span className="text-muted line-through">{formatPrice(i.compareAt)}</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
