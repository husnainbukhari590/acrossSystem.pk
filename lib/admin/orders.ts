// Reads and writes behind /admin/orders. Not "server-only" so the integration script can import it; the page and the
// server action do the admin check. Stock changes (RTO) are NOT done here — they go through lib/inventory.ts.

import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { InventoryError, updateOrder } from "../inventory";
import { ORDER_STATUSES, type OrderStatusValue } from "../order-flow";
import { normalizePkPhone } from "../phone";
import { escapeLike } from "../search-text";
import { ORDER_PAGE_SIZE, type OrderFilter, type OrderUpdateInput } from "./order-schema";
import type { OrderDetail, OrderListPage, OrderRow, OrderSnapshot } from "./order-types";
import { compareSizes } from "./product-utils";
import { parsePktDate } from "./time-range";

const DAY_MS = 86_400_000;

/** A failure that is safe and useful to show the admin as-is. */
export class OrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrderError";
  }
}

/** Every filter except the status tab (which is applied separately so the tab counts can ignore it). */
export function orderWhere(f: Pick<OrderFilter, "method" | "pay" | "q" | "from" | "to">): Prisma.OrderWhereInput {
  const and: Prisma.OrderWhereInput[] = [];
  if (f.method) and.push({ paymentMethod: f.method });
  if (f.pay) and.push({ paymentStatus: f.pay });

  // Calendar days in Pakistan time, both ends inclusive.
  const from = f.from ? parsePktDate(f.from) : null;
  const to = f.to ? parsePktDate(f.to) : null;
  if (from) and.push({ createdAt: { gte: from } });
  if (to) and.push({ createdAt: { lt: new Date(to.getTime() + DAY_MS) } });

  if (f.q) {
    const c = { contains: escapeLike(f.q), mode: "insensitive" as const };
    const or: Prisma.OrderWhereInput[] = [{ orderNumber: c }, { name: c }, { city: c }, { email: c }, { trackingNumber: c }, { courierName: c }];
    // Phones are stored as 03XXXXXXXXX. Accept them the way people type them: "0300 123", "+92 300 1234567", "92300…".
    const digits = f.q.replace(/[\s\-()+]/g, "");
    if (/^\d{3,}$/.test(digits)) {
      or.push({ phone: { contains: digits } });
      const local = digits.replace(/^(?:0092|92)/, "0");
      if (local !== digits) or.push({ phone: { contains: local } });
    }
    const exact = normalizePkPhone(f.q);
    if (exact) or.push({ phone: exact });
    and.push({ OR: or });
  }
  return and.length ? { AND: and } : {};
}

const zeroCounts = (): Record<OrderStatusValue, number> => Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0])) as Record<OrderStatusValue, number>;

export async function listOrders(filter: OrderFilter): Promise<OrderListPage> {
  const base = orderWhere(filter);

  const grouped = await prisma.order.groupBy({ by: ["orderStatus"], where: base, _count: { _all: true } });
  const counts = zeroCounts();
  for (const g of grouped) counts[g.orderStatus] = g._count._all;

  const total = filter.status ? counts[filter.status] : ORDER_STATUSES.reduce((sum, s) => sum + counts[s], 0);
  const pageCount = Math.max(1, Math.ceil(total / ORDER_PAGE_SIZE));
  const page = Math.min(filter.page, pageCount);

  const found = await prisma.order.findMany({
    where: filter.status ? { AND: [base, { orderStatus: filter.status }] } : base,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * ORDER_PAGE_SIZE,
    take: ORDER_PAGE_SIZE,
    select: {
      id: true,
      orderNumber: true,
      createdAt: true,
      name: true,
      phone: true,
      city: true,
      paymentMethod: true,
      paymentStatus: true,
      orderStatus: true,
      totalAmount: true,
      courierName: true,
      trackingNumber: true,
      whatsappVerified: true,
      items: { select: { quantity: true } },
    },
  });

  const rows: OrderRow[] = found.map(({ items, createdAt, ...o }) => ({
    ...o,
    createdAt: createdAt.toISOString(),
    units: items.reduce((sum, i) => sum + i.quantity, 0),
  }));
  return { rows, total, page, pageCount, counts };
}

export async function getOrderDetail(orderNumber: string): Promise<OrderDetail | null> {
  const o = await prisma.order.findUnique({
    where: { orderNumber },
    include: {
      items: { select: { id: true, productTitle: true, sku: true, colorName: true, size: true, quantity: true, unitSellingPrice: true } },
    },
  });
  if (!o) return null;
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    name: o.name,
    phone: o.phone,
    email: o.email,
    city: o.city,
    address: o.address,
    notes: o.notes,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    orderStatus: o.orderStatus,
    subtotal: o.subtotal,
    discountAmount: o.discountAmount,
    shippingFee: o.shippingFee,
    totalAmount: o.totalAmount,
    couponCode: o.couponCode,
    courierName: o.courierName,
    trackingNumber: o.trackingNumber,
    whatsappVerified: o.whatsappVerified,
    items: [...o.items].sort(
      (a, b) => a.productTitle.localeCompare(b.productTitle) || a.colorName.localeCompare(b.colorName) || compareSizes(a.size, b.size) || (a.id < b.id ? -1 : 1),
    ),
  };
}

/** Applies a validated admin edit atomically (see updateOrder in lib/inventory.ts) and reports what the order looks like now. */
export async function applyOrderUpdate(input: OrderUpdateInput): Promise<OrderSnapshot> {
  try {
    const { order, restocked } = await updateOrder(
      input.orderId,
      {
        status: input.status,
        courierName: input.courierName,
        trackingNumber: input.trackingNumber,
        paymentStatus: input.paymentStatus,
        whatsappVerified: input.whatsappVerified,
      },
      { expectedStatus: input.expectedStatus },
    );
    return {
      orderNumber: order.orderNumber,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      courierName: order.courierName,
      trackingNumber: order.trackingNumber,
      whatsappVerified: order.whatsappVerified,
      updatedAt: order.updatedAt.toISOString(),
      restocked,
      restockedUnits: restocked ? order.items.reduce((sum, i) => sum + i.quantity, 0) : 0,
    };
  } catch (e) {
    if (e instanceof InventoryError) {
      throw new OrderError(e.code === "ORDER_NOT_FOUND" ? "This order no longer exists." : e.message);
    }
    throw e;
  }
}
