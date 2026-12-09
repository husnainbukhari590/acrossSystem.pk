import Link from "next/link";

export default function StoreNotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-28 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">404</p>
      <h1 className="mt-3 text-3xl font-black uppercase tracking-tight">Page not found</h1>
      <p className="mt-3 text-sm text-muted">The page you’re looking for has moved or no longer exists.</p>
      <div className="mt-8 flex justify-center gap-3">
        <Link href="/men" className="bg-ink px-6 py-3 text-xs font-semibold uppercase tracking-wide text-white hover:bg-black">
          Shop Men
        </Link>
        <Link href="/babies" className="border border-ink px-6 py-3 text-xs font-semibold uppercase tracking-wide hover:bg-ink hover:text-white">
          Shop Babies
        </Link>
      </div>
    </div>
  );
}
