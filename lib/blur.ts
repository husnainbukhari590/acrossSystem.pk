// Tiny base64 blur-up placeholders generated from Cloudinary itself (~400 bytes each).
// Used by the admin upload flow and the dev seed; stored in ProductImage.blurDataUrl.
import { getCldImageUrl } from "next-cloudinary";

export async function getBlurDataUrl(src: string): Promise<string | null> {
  if (!src || /^https?:\/\//i.test(src)) return null; // only Cloudinary public IDs
  try {
    const url = getCldImageUrl({ src, width: 24, quality: 30, format: "jpg", effects: [{ blur: "300" }] });
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return `data:image/jpeg;base64,${bytes.toString("base64")}`;
  } catch {
    return null; // placeholder is a nicety — never fail a save because of it
  }
}
