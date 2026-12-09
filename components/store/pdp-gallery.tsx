"use client";

import { useState } from "react";
import { CldImage } from "next-cloudinary";
import { AnimatePresence, motion, useReducedMotion, type PanInfo } from "framer-motion";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";
import { cn } from "@/lib/utils";

export type GallerySlide =
  | { type: "image"; key: string; url: string; alt: string; blurDataUrl: string | null }
  | { type: "video"; key: string; src: string; poster: string | null; alt: string };

const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 500;

const slideVariants = {
  enter: (dir: number) => ({ x: dir > 0 ? 48 : -48, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (dir: number) => ({ x: dir > 0 ? -48 : 48, opacity: 0 }),
};

/**
 * Product media gallery: thumbnails + stage. Stage transitions animate transform/opacity only
 * (compositor-friendly), support swipe + arrow keys, and the fabric video is muted/looping.
 * `resetKey` (the selected colour) snaps the gallery back to its first slide.
 */
export function PdpGallery({ slides, resetKey }: { slides: GallerySlide[]; resetKey: string }) {
  const reduce = useReducedMotion();
  const [state, setState] = useState({ index: 0, dir: 1, resetKey });

  // Reset when the colour changes — adjust state during render (React's recommended pattern).
  let { index, dir } = state;
  if (state.resetKey !== resetKey) {
    index = 0;
    dir = 1;
    setState({ index: 0, dir: 1, resetKey });
  }
  const count = slides.length;
  const safeIndex = Math.min(index, Math.max(0, count - 1));
  const slide = slides[safeIndex];

  const go = (next: number) => {
    if (count < 2) return;
    const target = (next + count) % count;
    setState({ index: target, dir: next >= safeIndex ? 1 : -1, resetKey });
  };

  function onDragEnd(_: unknown, info: PanInfo) {
    if (info.offset.x < -SWIPE_DISTANCE || info.velocity.x < -SWIPE_VELOCITY) go(safeIndex + 1);
    else if (info.offset.x > SWIPE_DISTANCE || info.velocity.x > SWIPE_VELOCITY) go(safeIndex - 1);
  }

  if (!slide) {
    return <div className="aspect-[3/4] w-full bg-surface" role="img" aria-label="No image available" />;
  }

  return (
    <div className="flex flex-col-reverse gap-3 lg:flex-row">
      {/* Thumbnails */}
      {count > 1 && (
        <ul className="flex gap-2 overflow-x-auto lg:max-h-[640px] lg:w-20 lg:shrink-0 lg:flex-col lg:overflow-y-auto" aria-label="Product media">
          {slides.map((s, i) => (
            <li key={s.key} className="w-16 shrink-0 lg:w-full">
              <button
                type="button"
                onClick={() => go(i)}
                aria-label={s.type === "video" ? "Show fabric video" : `Show image ${i + 1} of ${count}`}
                aria-current={i === safeIndex ? "true" : undefined}
                className={cn(
                  "relative block aspect-[3/4] w-full overflow-hidden border bg-surface transition-colors",
                  i === safeIndex ? "border-ink" : "border-hairline hover:border-muted",
                )}
              >
                {s.type === "image" ? (
                  <CldImage src={s.url} alt="" fill sizes="80px" className="object-cover" />
                ) : (
                  <span className="absolute inset-0 grid place-items-center text-ink">
                    <span className="grid place-items-center gap-1 text-[10px] font-semibold uppercase tracking-wide">
                      <Play className="size-5" aria-hidden />
                      Fabric
                    </span>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Stage */}
      <div
        className="group relative aspect-[3/4] w-full flex-1 overflow-hidden bg-surface focus-visible:outline-offset-[-2px]"
        role="group"
        aria-roledescription="carousel"
        aria-label="Product images"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(safeIndex + 1);
          if (e.key === "ArrowLeft") go(safeIndex - 1);
        }}
      >
        <AnimatePresence initial={false} custom={dir}>
          <motion.div
            key={slide.key}
            custom={dir}
            variants={slideVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={reduce ? { duration: 0 } : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            drag={count > 1 ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.25}
            onDragEnd={onDragEnd}
            className="absolute inset-0"
          >
            {slide.type === "image" ? (
              <CldImage
                src={slide.url}
                alt={slide.alt}
                fill
                priority={safeIndex === 0}
                sizes="(min-width: 1024px) 45vw, 100vw"
                className="pointer-events-none select-none object-cover"
                draggable={false}
                {...(slide.blurDataUrl ? { placeholder: "blur" as const, blurDataURL: slide.blurDataUrl } : {})}
              />
            ) : (
              <video
                className="pointer-events-none h-full w-full object-cover"
                src={slide.src}
                poster={slide.poster ?? undefined}
                muted
                loop
                playsInline
                autoPlay={!reduce}
                controls={!!reduce}
                preload="metadata"
                aria-label={slide.alt}
              />
            )}
          </motion.div>
        </AnimatePresence>

        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(safeIndex - 1)}
              aria-label="Previous image"
              className="absolute left-2 top-1/2 z-10 hidden size-10 -translate-y-1/2 place-items-center border border-hairline bg-white opacity-0 transition-opacity hover:bg-ink hover:text-white focus-visible:opacity-100 group-hover:opacity-100 md:grid"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => go(safeIndex + 1)}
              aria-label="Next image"
              className="absolute right-2 top-1/2 z-10 hidden size-10 -translate-y-1/2 place-items-center border border-hairline bg-white opacity-0 transition-opacity hover:bg-ink hover:text-white focus-visible:opacity-100 group-hover:opacity-100 md:grid"
            >
              <ChevronRight className="size-5" />
            </button>
            <span className="pointer-events-none absolute bottom-2 right-2 z-10 bg-white px-2 py-1 text-[11px] font-semibold tabular-nums">
              {safeIndex + 1} / {count}
            </span>
          </>
        )}
        <span className="sr-only" aria-live="polite">
          {count > 1 ? `Showing ${slide.type === "video" ? "fabric video" : `image ${safeIndex + 1}`} of ${count}` : ""}
        </span>
      </div>
    </div>
  );
}
