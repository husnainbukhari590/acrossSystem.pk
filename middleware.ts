import { NextResponse, type NextRequest } from "next/server";
import { checkAdminAuth } from "@/lib/admin-auth";

export async function middleware(req: NextRequest) {
  const result = await checkAdminAuth(req.headers.get("authorization"));

  if (result === "misconfigured") {
    return new NextResponse("Admin is disabled: set ADMIN_USER and a 8+ character ADMIN_PASSWORD.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (result === "denied") {
    return new NextResponse("Authentication required", {
      status: 401,
      headers: { "WWW-Authenticate": 'Basic realm="Admin", charset="UTF-8"', "Cache-Control": "no-store" },
    });
  }

  const res = NextResponse.next();
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

// Everything under /admin (pages, server actions, route handlers such as the upload signer).
export const config = { matcher: ["/admin/:path*"] };
