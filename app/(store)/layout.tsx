import { CartProvider } from "@/components/cart/cart-provider";
import { AnnouncementBar } from "@/components/store/announcement-bar";
import { Footer } from "@/components/store/footer";
import { Navbar } from "@/components/store/navbar";
import { getActiveBundleRules } from "@/lib/inventory";
import { getSiteBanners } from "@/lib/queries";

// Store pages are ISR-cached; admin mutations purge them with revalidatePath.
export const revalidate = 60;

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const [banners, bundleRules] = await Promise.all([getSiteBanners(), getActiveBundleRules()]);
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:bg-ink focus:px-4 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <AnnouncementBar messages={banners.announcements} />
      <Navbar />
      <main id="main">{children}</main>
      <Footer />
      <CartProvider bundleRules={bundleRules} />
    </>
  );
}
