import "server-only";
import { revalidatePath } from "next/cache";

/**
 * Storefront pages are ISR-cached (revalidate = 60) — admin writes purge them immediately so a price,
 * stock or banner change is live at once instead of up to a minute later.
 */
export function revalidateStorefront(): void {
  revalidatePath("/", "layout");
  revalidatePath("/sitemap.xml");
}
