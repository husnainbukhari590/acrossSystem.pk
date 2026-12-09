import "server-only";
import { headers } from "next/headers";
import { checkAdminAuth } from "../admin-auth";

/**
 * Defence in depth: every admin server action calls this first. Middleware already gates
 * /admin/**, but an action must never rely on the caller having been filtered upstream.
 */
export async function assertAdmin(): Promise<void> {
  const result = await checkAdminAuth((await headers()).get("authorization"));
  if (result !== "ok") throw new Error("Unauthorized");
}

export type ActionResult<T = undefined> =
  | ({ ok: true; message?: string } & (T extends undefined ? object : { data: T }))
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

/**
 * For server actions that return a result object: resolves to a ready-made failure when the caller
 * isn't an authenticated admin (so the UI can show a message instead of an opaque rejected promise).
 */
export async function denyUnlessAdmin(): Promise<{ ok: false; message: string } | null> {
  try {
    await assertAdmin();
    return null;
  } catch {
    return { ok: false, message: "Your admin session isn't valid. Reload the page and sign in again." };
  }
}
