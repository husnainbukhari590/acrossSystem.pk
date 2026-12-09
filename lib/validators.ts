import { z } from "zod";
import { normalizePkPhone } from "./phone";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const orderLineSchema = z.object({
  variantId: z.string().min(1).max(64),
  quantity: z.number().int().min(1).max(50),
});

export const orderLinesSchema = z.array(orderLineSchema).min(1, "Your bag is empty").max(40, "Too many items in one order");

export const couponCodeSchema = z.string().trim().max(32).optional();

export const checkoutSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(80, "Name is too long"),
  phone: z
    .string()
    .trim()
    .refine((v) => normalizePkPhone(v) !== null, "Enter a valid mobile number, e.g. 0300 1234567"),
  email: z
    .string()
    .trim()
    .max(120, "Email is too long")
    .refine((v) => v === "" || emailPattern.test(v), "Enter a valid email address"),
  city: z.string().trim().min(2, "Enter your city").max(60, "City name is too long"),
  address: z.string().trim().min(8, "Enter your full delivery address").max(300, "Address is too long"),
  notes: z.string().trim().max(300, "Notes are too long").optional(),
  paymentMethod: z.enum(["COD", "ONLINE"]),
  couponCode: couponCodeSchema,
  items: orderLinesSchema,
});

export const trackOrderSchema = z.object({
  orderNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^AS-[A-Z0-9]{6}-[A-Z0-9]{4}$/, "Order numbers look like AS-XXXXXX-XXXX"),
  phone: z
    .string()
    .trim()
    .refine((v) => normalizePkPhone(v) !== null, "Enter the mobile number used at checkout"),
});

/** First message per top-level field, for inline form errors. */
export function fieldErrorsFrom(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
