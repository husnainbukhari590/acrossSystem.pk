"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Search, ShoppingBag } from "lucide-react";
import { useCartStore } from "@/lib/cart-store";
import { NAV_LINKS, SITE_NAME } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { Drawer } from "@/components/ui/drawer";
import { SearchModal } from "./search-modal";

export function Navbar() {
  const pathname = usePathname();
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const openCart = useCartStore((s) => s.openCart);
  const count = useCartStore((s) => s.items.reduce((n, i) => n + i.qty, 0));

  return (
    <header className="sticky top-0 z-40 border-b border-hairline bg-white">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          className="-ml-2 grid size-10 place-items-center hover:bg-surface lg:hidden"
        >
          <Menu className="size-5" />
        </button>

        <Link href="/" className="text-lg font-black uppercase tracking-[0.18em]" aria-label={`${SITE_NAME} home`}>
          Across
        </Link>

        <nav aria-label="Primary" className="ml-8 hidden gap-7 lg:flex">
          {NAV_LINKS.map((l) => {
            const active = pathname === l.href || pathname.startsWith(`${l.href}/`);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "border-b-2 py-1 text-sm font-medium uppercase tracking-wide transition-colors",
                  active ? "border-ink" : "border-transparent text-ink/70 hover:text-ink",
                )}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search products"
            className="grid size-10 place-items-center hover:bg-surface"
          >
            <Search className="size-5" />
          </button>
          <button
            type="button"
            onClick={openCart}
            aria-label={`Open bag, ${count} ${count === 1 ? "item" : "items"}`}
            className="relative grid size-10 place-items-center hover:bg-surface"
          >
            <ShoppingBag className="size-5" />
            {count > 0 && (
              <span className="absolute right-0.5 top-0.5 grid min-w-4 place-items-center bg-ink px-1 text-[10px] font-bold leading-4 text-white">
                {count}
              </span>
            )}
          </button>
        </div>
      </div>

      <SearchModal open={searchOpen} onOpenChange={setSearchOpen} />

      <Drawer open={menuOpen} onOpenChange={setMenuOpen} title="Menu" className="max-w-xs">
        <nav aria-label="Mobile" className="-mx-5 flex flex-col">
          {NAV_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setMenuOpen(false)}
              className="border-b border-hairline px-5 py-4 text-sm font-semibold uppercase tracking-wide hover:bg-surface"
            >
              {l.label}
            </Link>
          ))}
        </nav>
      </Drawer>
    </header>
  );
}
