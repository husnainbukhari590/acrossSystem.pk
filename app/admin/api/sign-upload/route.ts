import { NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { assertAdmin } from "@/lib/admin/guard";

// Signs Cloudinary upload-widget requests so uploads are authorised by the server, never by a
// public unsigned preset. Lives under /admin so the middleware's Basic-auth gate covers it and
// browsers send their cached credentials with the widget's fetch().
export const dynamic = "force-dynamic";

const KEY_RE = /^[a-z_]{1,40}$/;
const MAX_CLOCK_SKEW_S = 3600;

function isParams(p: unknown): p is Record<string, string | number | boolean | string[]> {
  if (!p || typeof p !== "object" || Array.isArray(p)) return false;
  const entries = Object.entries(p);
  if (entries.length === 0 || entries.length > 30) return false;
  return entries.every(([k, v]) => {
    if (!KEY_RE.test(k)) return false;
    if (typeof v === "string") return v.length <= 2000;
    if (typeof v === "number" || typeof v === "boolean") return true;
    return Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === "string" && x.length <= 200);
  });
}

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  try {
    await assertAdmin();
  } catch {
    return json({ error: "Unauthorized" }, 401);
  }

  const secret = process.env.CLOUDINARY_API_SECRET;
  if (!secret) return json({ error: "Uploads aren't configured: CLOUDINARY_API_SECRET is missing." }, 503);

  const body: unknown = await req.json().catch(() => null);
  const params = body && typeof body === "object" ? (body as { paramsToSign?: unknown }).paramsToSign : undefined;
  if (!isParams(params)) return json({ error: "Invalid parameters." }, 400);

  // A signature is only useful for a moment — refuse stale or far-future timestamps (limits replay).
  const ts = Number(params.timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_CLOCK_SKEW_S) return json({ error: "Invalid timestamp." }, 400);

  return json({ signature: cloudinary.utils.api_sign_request(params, secret) });
}
