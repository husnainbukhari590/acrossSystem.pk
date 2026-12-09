import { NextResponse, type NextRequest } from "next/server";
import { searchProducts } from "@/lib/queries";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q") ?? "";
  const results = await searchProducts(q);
  return NextResponse.json(
    { results },
    { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120" } },
  );
}
