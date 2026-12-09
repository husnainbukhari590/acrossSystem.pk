"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { SIZES } from "@/lib/constants";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";

const TABS: { key: Category; label: string; href: string }[] = [
  { key: "MEN", label: "Men", href: "/men" },
  { key: "BABIES", label: "Babies", href: "/babies" },
];

/** Quick filter: pick Men/Babies, then a size → jumps to the pre-filtered listing. */
export function ShopBySize() {
  const [tab, setTab] = useState<Category>("MEN");
  const active = TABS.find((t) => t.key === tab)!;

  return (
    <section aria-labelledby="shop-by-size" className="border-y border-hairline bg-surface">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:px-6 md:flex-row md:items-center md:gap-8">
        <h2 id="shop-by-size" className="text-sm font-bold uppercase tracking-wide">
          Shop by size
        </h2>

        <div role="tablist" aria-label="Category" className="flex gap-1 bg-white p-1">
          {TABS.map((t) => (
            <button
              key={t.key}
              role="tab"
              type="button"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className="relative px-4 py-1.5 text-xs font-semibold uppercase tracking-wide"
            >
              {tab === t.key && (
                <motion.span layoutId="size-tab" className="absolute inset-0 bg-ink" transition={{ type: "spring", stiffness: 500, damping: 40 }} />
              )}
              <span className={cn("relative", tab === t.key ? "text-white" : "text-ink")}>{t.label}</span>
            </button>
          ))}
        </div>

        <ul className="flex flex-wrap gap-2" aria-label={`${active.label} sizes`}>
          {SIZES[tab].map((size) => (
            <li key={size}>
              <Link
                href={`${active.href}?size=${encodeURIComponent(size)}`}
                className="block min-w-14 border border-ink bg-white px-3 py-2 text-center text-xs font-semibold transition-colors hover:bg-ink hover:text-white"
              >
                {size}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
