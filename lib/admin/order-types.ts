// Plain, serialisable shapes passed from the Orders data layer to the pages and the update form
// (dates are ISO strings so they can cross into client components).

import type { OrderStatusValue, PaymentMethodValue, PaymentStatusValue } from "../order-flow";

/** One row of the orders table. */
export type OrderRow = {
  id: string;
  orderNumber: string;
  createdAt: string;
  name: string;
  phone: string;
  city: string;
  paymentMethod: PaymentMethodValue;
  paymentStatus: PaymentStatusValue;
  orderStatus: OrderStatusValue;
  totalAmount: number;
  /** Total pieces, not distinct lines. */
  units: number;
  courierName: string | null;
  trackingNumber: string | null;
  whatsappVerified: boolean;
};

export type OrderListPage = {
  rows: OrderRow[];
  /** Orders matching every filter (including the status tab). */
  total: number;
  page: number;
  pageCount: number;
  /** Per status, under every filter EXCEPT the status tab itself — so each tab shows what clicking it would list. */
  counts: Record<OrderStatusValue, number>;
};

export type OrderLine = {
  id: string;
  productTitle: string;
  sku: string;
  colorName: string;
  size: string;
  quantity: number;
  unitSellingPrice: number;
};

export type OrderDetail = {
  id: string;
  orderNumber: string;
  createdAt: string;
  updatedAt: string;
  name: string;
  phone: string;
  email: string | null;
  city: string;
  address: string;
  notes: string | null;
  paymentMethod: PaymentMethodValue;
  paymentStatus: PaymentStatusValue;
  orderStatus: OrderStatusValue;
  subtotal: number;
  discountAmount: number;
  shippingFee: number;
  totalAmount: number;
  couponCode: string | null;
  courierName: string | null;
  trackingNumber: string | null;
  whatsappVerified: boolean;
  items: OrderLine[];
};

/** The editable part of an order, as the server now has it — what the update form resets to after a save. */
export type OrderSnapshot = {
  orderNumber: string;
  orderStatus: OrderStatusValue;
  paymentStatus: PaymentStatusValue;
  courierName: string | null;
  trackingNumber: string | null;
  whatsappVerified: boolean;
  updatedAt: string;
  /** True only when THIS save moved the order to RTO and put its items back on the shelf. */
  restocked: boolean;
  restockedUnits: number;
};
