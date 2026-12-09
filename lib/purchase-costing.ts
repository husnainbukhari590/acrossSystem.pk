// Pure cost-price maths for factory purchases. Shared by the atomic booking in lib/inventory.ts and the
// admin form's live preview, so what the admin sees is exactly what the server will compute.

export const COSTING_METHODS = ["WEIGHTED_AVERAGE", "LATEST"] as const;
export type CostingMethod = (typeof COSTING_METHODS)[number];

/**
 * A variant's cost price after receiving `qty` units at `unitCost`.
 *  - WEIGHTED_AVERAGE: blends the units already in stock with the new lot, rounded to a whole rupee.
 *  - LATEST: the new lot's unit cost.
 * `qty` must be ≥ 1 (callers validate), so the divisor is never zero.
 */
export function nextCostPrice(method: CostingMethod, stock: number, cost: number, qty: number, unitCost: number): number {
  if (method === "LATEST") return unitCost;
  return Math.round((stock * cost + qty * unitCost) / (stock + qty));
}

/** Legal-but-suspicious unit costs, flagged on the review step. Null when nothing looks off. */
export function costWarning(unitCost: number, currentCost: number): string | null {
  const rs = currentCost.toLocaleString("en-PK");
  if (unitCost === 0) return "Unit cost is Rs. 0 — this pulls the average cost price down.";
  if (currentCost > 0 && unitCost >= currentCost * 2) return `Unit cost is more than double the current cost price (Rs. ${rs}).`;
  if (currentCost > 0 && unitCost * 2 <= currentCost) return `Unit cost is less than half the current cost price (Rs. ${rs}).`;
  return null;
}
