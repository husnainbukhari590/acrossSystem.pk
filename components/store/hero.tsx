"use client";

import Link from "next/link";
import { CldImage } from "next-cloudinary";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import type { Category } from "@/lib/types";

export type HeroPanel = {
  category: Category;
  title: string;
  subtitle: string;
  imageUrl: string | null;
  href: string;
  cta: string;
};

/** Two-column solid split: Men | Babies. Stacks on mobile. */
export function Hero({ panels }: { panels: HeroPanel[] }) {
  const reduce = useReducedMotion();
  return (
    <section aria-label="Shop by category" className="grid md:grid-cols-2">
      {panels.map((p, i) => (
        <Link
          key={p.category}
          href={p.href}
          className="group relative block aspect-[4/5] overflow-hidden bg-surface sm:aspect-[5/4] md:aspect-[4/5] lg:aspect-[16/13]"
        >
          {p.imageUrl && (
            <motion.div
              className="absolute inset-0"
              initial={false}
              whileHover={reduce ? undefined : { scale: 1.04 }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            >
              <CldImage
                src={p.imageUrl}
                alt=""
                fill
                priority={i === 0}
                sizes="(min-width: 768px) 50vw, 100vw"
                className="object-cover"
              />
            </motion.div>
          )}
          {/* Solid label block — high contrast, no overlay tricks needed. */}
          <motion.div
            className="absolute bottom-0 left-0 max-w-[85%] bg-white p-5 sm:p-7"
            initial={reduce ? false : { y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.15 + i * 0.1, ease: [0.22, 1, 0.36, 1] }}
          >
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">{p.subtitle}</p>
            <h2 className="mt-1 text-4xl font-black uppercase tracking-tight sm:text-5xl">{p.title}</h2>
            <span className="mt-4 inline-flex items-center gap-2 bg-ink px-5 py-3 text-xs font-semibold uppercase tracking-wide text-white transition-colors group-hover:bg-black">
              {p.cta}
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden />
            </span>
          </motion.div>
        </Link>
      ))}
    </section>
  );
}
