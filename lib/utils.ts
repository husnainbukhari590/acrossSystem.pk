import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { CURRENCY_LABEL } from "./constants";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPrice(amount: number): string {
  return `${CURRENCY_LABEL} ${amount.toLocaleString("en-PK")}`;
}

/** "Rs. 1,284" under 100K, else compact ("Rs. 1.28M"). Exact value belongs in a title/table. */
export function formatPriceCompact(amount: number): string {
  if (Math.abs(amount) < 100_000) return formatPrice(amount);
  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(amount);
  return `${CURRENCY_LABEL} ${compact}`;
}
