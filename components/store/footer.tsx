import Link from "next/link";
import { NAV_LINKS, SITE_NAME, SITE_TAGLINE } from "@/lib/constants";

export function Footer() {
  return (
    <footer className="mt-24 border-t border-hairline bg-surface">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-3">
        <div>
          <p className="text-lg font-black uppercase tracking-[0.18em]">Across</p>
          <p className="mt-3 max-w-xs text-sm text-muted">{SITE_TAGLINE}. Quality finishing, outlet prices, cash on delivery.</p>
        </div>
        <nav aria-label="Footer" className="grid content-start gap-2 text-sm">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide">Shop</p>
          {NAV_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="text-muted hover:text-ink hover:underline">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="text-sm">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide">Good to know</p>
          <ul className="space-y-2 text-muted">
            <li>Cash on Delivery &amp; online payment</li>
            <li>Free shipping on qualifying orders</li>
            <li>Track any order with your order number</li>
          </ul>
        </div>
      </div>
      <div className="border-t border-hairline py-4 text-center text-xs text-muted">
        © {new Date().getFullYear()} {SITE_NAME}. All rights reserved.
      </div>
    </footer>
  );
}
