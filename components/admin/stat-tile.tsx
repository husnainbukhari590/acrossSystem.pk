import { TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";

export type Delta = { pct: number | null; versus: string };

/** value: auto-compact display string · exact: full-precision text for the title/screen readers. */
export function StatTile({ label, value, exact, note, delta }: { label: string; value: string; exact?: string; note?: string; delta?: Delta }) {
  return (
    <div className="border border-hairline bg-white p-4" title={exact}>
      <p className="text-xs text-muted">{label}</p>
      {/* Proportional figures for big standalone numbers (tabular-nums is for columns). */}
      <p className="mt-1.5 text-3xl font-semibold leading-none tracking-tight" aria-label={exact ? `${label}: ${exact}` : undefined}>
        {value}
      </p>
      {delta && <DeltaLine delta={delta} />}
      {note && <p className="mt-2 text-xs text-muted">{note}</p>}
    </div>
  );
}

function DeltaLine({ delta }: { delta: Delta }) {
  if (delta.pct === null) return <p className="mt-2 text-xs text-muted">No data {delta.versus}</p>;
  const up = delta.pct >= 0;
  const rounded = Math.abs(Math.round(delta.pct * 100));
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    // Icon + signed number + label: direction is never carried by color alone.
    <p className={cn("mt-2 flex items-center gap-1.5 text-xs", up ? "text-good" : "text-sale")}>
      <Icon className="size-3.5" aria-hidden />
      <span className="font-semibold">
        {up ? "+" : "−"}
        {rounded}%
      </span>
      <span className="text-muted">{delta.versus}</span>
    </p>
  );
}
