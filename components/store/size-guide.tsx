"use client";

import { useState } from "react";
import { Ruler } from "lucide-react";
import { Drawer } from "@/components/ui/drawer";
import { getSizeGuide } from "@/lib/size-guides";
import { cn } from "@/lib/utils";

export function SizeGuide({ type, highlightSize }: { type: string; highlightSize?: string | null }) {
  const [open, setOpen] = useState(false);
  const guide = getSizeGuide(type);
  if (!guide) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide underline underline-offset-4 hover:no-underline"
      >
        <Ruler className="size-4" aria-hidden />
        Size guide
      </button>

      <Drawer open={open} onOpenChange={setOpen} title="Size guide">
        <h3 className="mb-4 text-sm font-semibold">{guide.title}</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-ink text-left text-xs uppercase tracking-wide">
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Size
                </th>
                {guide.columns.map((c) => (
                  <th key={c} scope="col" className="px-2 py-2 font-semibold">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {guide.rows.map((r) => (
                <tr key={r.size} className={cn("border-b border-hairline", highlightSize === r.size && "bg-surface font-semibold")}>
                  <th scope="row" className="py-3 pr-4 text-left font-semibold">
                    {r.size}
                    {highlightSize === r.size && <span className="ml-2 text-[10px] font-semibold uppercase text-muted">selected</span>}
                  </th>
                  {r.values.map((v, i) => (
                    <td key={i} className="px-2 py-3 tabular-nums">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-5 text-xs leading-relaxed text-muted">{guide.note}</p>
      </Drawer>
    </>
  );
}
