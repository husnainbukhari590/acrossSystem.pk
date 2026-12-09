// Default size charts shown in the PDP "Size Guide" drawer, keyed by Product.sizeGuideType.
// These are generic starting points — adjust the numbers to match your actual patterns.
import type { SIZE_GUIDE_TYPES } from "./constants";

export type SizeGuide = {
  title: string;
  columns: string[];
  rows: { size: string; values: string[] }[];
  note: string;
};

export const SIZE_GUIDES: Record<(typeof SIZE_GUIDE_TYPES)[number], SizeGuide> = {
  MEN_TOPS: {
    title: "Men's tops — body measurements (inches)",
    columns: ["Chest", "Body length", "Shoulder"],
    rows: [
      { size: "S", values: ["36–38", "27", "17"] },
      { size: "M", values: ["38–40", "28", "18"] },
      { size: "L", values: ["40–42", "29", "19"] },
      { size: "XL", values: ["42–44", "30", "20"] },
      { size: "XXL", values: ["44–46", "31", "21"] },
    ],
    note: "Measure around the fullest part of your chest. Between sizes? Size up for a relaxed fit.",
  },
  MEN_BOTTOMS: {
    title: "Men's bottoms — body measurements (inches)",
    columns: ["Waist", "Hip", "Inseam"],
    rows: [
      { size: "S", values: ["28–30", "37–39", "30"] },
      { size: "M", values: ["30–32", "39–41", "31"] },
      { size: "L", values: ["32–34", "41–43", "31"] },
      { size: "XL", values: ["34–36", "43–45", "32"] },
      { size: "XXL", values: ["36–38", "45–47", "32"] },
    ],
    note: "Measure your natural waist, just above the hip bone.",
  },
  BABY_WEAR: {
    title: "Babies' wear — by age, height & weight",
    columns: ["Height (cm)", "Weight (kg)"],
    rows: [
      { size: "0-6M", values: ["56–68", "4–8"] },
      { size: "6-12M", values: ["68–80", "8–10"] },
      { size: "1-2Y", values: ["80–92", "10–13"] },
      { size: "2-4Y", values: ["92–104", "13–16"] },
      { size: "4-6Y", values: ["104–116", "16–21"] },
    ],
    note: "Babies grow fast — if your little one is between sizes, choose the larger size.",
  },
};

export function getSizeGuide(type: string): SizeGuide | null {
  return (SIZE_GUIDES as Record<string, SizeGuide | undefined>)[type] ?? null;
}
