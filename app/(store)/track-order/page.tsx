import type { Metadata } from "next";
import { TrackForm } from "./track-form";

export const metadata: Metadata = {
  title: "Track Order",
  description: "Enter your order number and mobile number to see where your order is.",
  alternates: { canonical: "/track-order" },
};

export default async function TrackOrderPage({ searchParams }: { searchParams: Promise<{ order?: string | string[] }> }) {
  const raw = (await searchParams).order;
  const candidate = (Array.isArray(raw) ? raw[0] : raw)?.toUpperCase() ?? "";
  const defaultOrder = /^AS-[A-Z0-9]{6}-[A-Z0-9]{4}$/.test(candidate) ? candidate : "";

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-black uppercase tracking-tight">Track your order</h1>
      <p className="mt-2 text-sm text-muted">Enter the order number from your confirmation and the mobile number you used at checkout.</p>
      <TrackForm defaultOrder={defaultOrder} />
    </div>
  );
}
