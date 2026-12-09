import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { AdminNav } from "@/components/admin/admin-nav";
import { SITE_NAME } from "@/lib/constants";

export const metadata: Metadata = {
  title: { default: "Admin", template: `%s | Admin · ${SITE_NAME}` },
  robots: { index: false, follow: false },
};

// Admin data changes constantly and is behind auth: never statically cache it.
export const dynamic = "force-dynamic";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="border-b border-hairline bg-white p-3 lg:sticky lg:top-0 lg:h-dvh lg:border-b-0 lg:border-r lg:p-4">
        <div className="mb-3 flex items-center justify-between lg:mb-6 lg:px-3">
          <Link href="/admin/dashboard" className="text-base font-black uppercase tracking-[0.18em]">
            Across <span className="font-medium tracking-normal text-muted">ERP</span>
          </Link>
          <Link href="/" target="_blank" className="flex items-center gap-1 text-xs text-muted hover:text-ink lg:hidden">
            Store <ExternalLink className="size-3" aria-hidden />
          </Link>
        </div>
        <AdminNav />
        <Link
          href="/"
          target="_blank"
          className="mt-6 hidden items-center gap-2 px-3 text-xs text-muted hover:text-ink lg:flex"
        >
          View storefront <ExternalLink className="size-3" aria-hidden />
        </Link>
      </aside>
      <main id="main" className="min-w-0 bg-white p-4 sm:p-6 lg:p-8">
        {children}
      </main>
    </div>
  );
}
