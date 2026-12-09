import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORY_LABEL, SIZE_ORDER, SIZES } from "@/lib/constants";
import { listProducts, SORT_KEYS, type SortKey } from "@/lib/queries";
import type { Category } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ProductGrid } from "./product-grid";

type RawParams = { size?: string | string[]; sort?: string | string[]; page?: string | string[] };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const SORT_LABELS: Record<SortKey, string> = { new: "Newest", "price-asc": "Price: Low → High", "price-desc": "Price: High → Low" };

/** Validates untrusted query-string input down to known-safe values. */
export function parseListingParams(raw: RawParams, category?: Category) {
  const allowed: readonly string[] = category ? SIZES[category] : SIZE_ORDER;
  const size = first(raw.size);
  const sort = first(raw.sort);
  const page = Number.parseInt(first(raw.page) ?? "1", 10);
  return {
    size: size && allowed.includes(size) ? size : undefined,
    sort: (SORT_KEYS as readonly string[]).includes(sort ?? "") ? (sort as SortKey) : ("new" as SortKey),
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, 1000) : 1,
  };
}

export async function ProductListing({
  title,
  intro,
  basePath,
  category,
  params,
}: {
  title: string;
  intro: string;
  basePath: string;
  category?: Category;
  params: ReturnType<typeof parseListingParams>;
}) {
  const { items, total, page, pageCount } = await listProducts({ category, ...params });
  if (page > pageCount) notFound();

  const sizes: readonly string[] = category ? SIZES[category] : SIZE_ORDER;
  const href = (next: Partial<typeof params>) => {
    const merged = { ...params, ...next };
    const q = new URLSearchParams();
    if (merged.size) q.set("size", merged.size);
    if (merged.sort !== "new") q.set("sort", merged.sort);
    if (merged.page > 1) q.set("page", String(merged.page));
    const qs = q.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <header className="mb-8">
        <h1 className="text-3xl font-black uppercase tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">{intro}</p>
      </header>

      <div className="mb-8 flex flex-col gap-4 border-y border-hairline py-4 md:flex-row md:items-center md:justify-between">
        <nav aria-label="Filter by size" className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wide">Size</span>
          <Chip href={href({ size: undefined, page: 1 })} active={!params.size}>
            All
          </Chip>
          {sizes.map((s) => (
            <Chip key={s} href={href({ size: s, page: 1 })} active={params.size === s}>
              {s}
            </Chip>
          ))}
        </nav>
        <nav aria-label="Sort" className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wide">Sort</span>
          {SORT_KEYS.map((k) => (
            <Chip key={k} href={href({ sort: k, page: 1 })} active={params.sort === k}>
              {SORT_LABELS[k]}
            </Chip>
          ))}
        </nav>
      </div>

      <p className="mb-6 text-xs text-muted" aria-live="polite">
        {total} {total === 1 ? "product" : "products"}
        {params.size ? ` in size ${params.size}` : ""}
        {category ? ` · ${CATEGORY_LABEL[category]}` : ""}
      </p>

      {items.length ? (
        <ProductGrid products={items} priorityCount={4} />
      ) : (
        <div className="border border-hairline py-20 text-center">
          <p className="font-medium">Nothing matches these filters.</p>
          <Link href={basePath} className="mt-3 inline-block text-sm underline underline-offset-4">
            Clear filters
          </Link>
        </div>
      )}

      {pageCount > 1 && (
        <nav aria-label="Pagination" className="mt-12 flex items-center justify-center gap-2">
          {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
            <Chip key={n} href={href({ page: n })} active={n === page} aria-label={`Page ${n}`}>
              {n}
            </Chip>
          ))}
        </nav>
      )}
    </div>
  );
}

function Chip({ href, active, children, ...rest }: { href: string; active: boolean; children: React.ReactNode } & Omit<React.ComponentProps<typeof Link>, "href">) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn(
        "border px-3 py-1.5 text-xs font-semibold transition-colors",
        active ? "border-ink bg-ink text-white" : "border-hairline bg-white hover:border-ink",
      )}
      {...rest}
    >
      {children}
    </Link>
  );
}
