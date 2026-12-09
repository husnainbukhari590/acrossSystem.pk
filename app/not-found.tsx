import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl px-4 py-28 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">404</p>
      <h1 className="mt-3 text-3xl font-black uppercase tracking-tight">Page not found</h1>
      <Link href="/" className="mt-8 inline-block bg-ink px-6 py-3 text-xs font-semibold uppercase tracking-wide text-white hover:bg-black">
        Back to the store
      </Link>
    </main>
  );
}
