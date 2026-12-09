"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CldImage } from "next-cloudinary";
import * as Dialog from "@radix-ui/react-dialog";
import { Loader2, Search, X } from "lucide-react";
import type { SearchHit } from "@/lib/queries";
import { formatPrice } from "@/lib/utils";

export function SearchModal({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const trimmed = query.trim();
  const searchable = trimmed.length >= 2;
  const reqId = useRef(0);

  // Debounced live search; stale responses are discarded via an AbortController.
  useEffect(() => {
    if (!searchable) {
      setHits([]);
      setLoading(false);
      setFailed(false);
      return;
    }
    const ctrl = new AbortController();
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { results: SearchHit[] };
        if (id === reqId.current) {
          setHits(data.results);
          setFailed(false);
          setLoading(false);
        }
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        if (id === reqId.current) {
          setFailed(true);
          setLoading(false);
        }
      }
    }, 220);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [trimmed, searchable]);

  function close() {
    onOpenChange(false);
    setQuery("");
  }

  return (
    <Dialog.Root open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-ink/50" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-0 top-0 z-[60] mx-auto w-full max-w-2xl border border-hairline bg-white sm:top-[10vh]"
        >
          <Dialog.Title className="sr-only">Search products</Dialog.Title>
          <div className="flex items-center gap-3 border-b border-hairline px-4">
            <Search className="size-5 shrink-0 text-muted" aria-hidden />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tees, rompers, hoodies…"
              aria-label="Search products"
              className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-muted"
            />
            {loading && <Loader2 className="size-4 animate-spin text-muted" aria-label="Searching" />}
            <Dialog.Close aria-label="Close search" className="grid size-9 place-items-center hover:bg-surface">
              <X className="size-5" />
            </Dialog.Close>
          </div>

          <div className="max-h-[60vh] overflow-y-auto" aria-live="polite">
            {!searchable && <p className="px-4 py-8 text-center text-sm text-muted">Type at least 2 characters to search.</p>}
            {searchable && failed && (
              <p className="px-4 py-8 text-center text-sm text-sale">Search is unavailable right now. Please try again.</p>
            )}
            {searchable && !failed && !loading && hits.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-muted">No products match “{trimmed}”.</p>
            )}
            <ul className="divide-y divide-hairline">
              {hits.map((h) => (
                <li key={h.slug}>
                  <Link href={`/product/${h.slug}`} onClick={close} className="flex items-center gap-4 px-4 py-3 hover:bg-surface">
                    <span className="relative block aspect-[3/4] w-12 shrink-0 overflow-hidden bg-surface">
                      {h.image && <CldImage src={h.image} alt="" fill sizes="48px" className="object-cover" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{h.title}</span>
                      <span className="block text-xs text-muted">
                        {h.category === "MEN" ? "Men" : "Babies"} · {h.subCategory}
                      </span>
                    </span>
                    <span className="text-sm font-semibold">{formatPrice(h.price)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
