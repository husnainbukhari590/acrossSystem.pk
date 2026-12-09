"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Download, Loader2, Plus, RefreshCw, XCircle } from "lucide-react";
import { importProductsAction } from "@/app/admin/products/actions";
import { Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { CSV_MAX_BYTES } from "@/lib/admin/product-csv-limits";
import type { ImportProductResult, ImportReport } from "@/lib/admin/products";
import { cn } from "@/lib/utils";

type Phase = "idle" | "previewing" | "preview" | "importing" | "done";

const rowLabel = (row: number | null) => (row === null ? "File" : `Row ${row}`);

function StatusCell({ status }: { status: ImportProductResult["status"] }) {
  if (status === "created")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
        <Plus className="size-4" aria-hidden /> New
      </span>
    );
  if (status === "updated")
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
        <RefreshCw className="size-4" aria-hidden /> Update
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sale">
      <XCircle className="size-4" aria-hidden /> Error
    </span>
  );
}

export function CsvImport({ template }: { template: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [fileName, setFileName] = useState("");
  const [text, setText] = useState("");
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  function reset() {
    setPhase("idle");
    setFileName("");
    setText("");
    setReport(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  function run(content: string, commit: boolean) {
    setError(null);
    setPhase(commit ? "importing" : "previewing");
    startTransition(async () => {
      try {
        const res = await importProductsAction(content, commit);
        if (!res.ok) {
          setError(res.message);
          setPhase(commit ? "preview" : "idle");
          return;
        }
        setReport(res.report);
        setPhase(commit ? "done" : "preview");
      } catch {
        setError("We couldn't reach the server. Check your connection and try again.");
        setPhase(commit ? "preview" : "idle");
      }
    });
  }

  async function onFile(file: File | undefined) {
    setReport(null);
    setError(null);
    if (!file) return reset();
    if (file.size > CSV_MAX_BYTES) {
      setPhase("idle");
      setError(`That file is ${Math.round(file.size / 1024)} KB — the limit is ${Math.round(CSV_MAX_BYTES / 1024)} KB. Split it into smaller files and import them one by one.`);
      return;
    }
    const content = await file.text();
    setFileName(file.name);
    setText(content);
    run(content, false);
  }

  const importable = report ? report.totals.created + report.totals.updated : 0;
  const busy = phase === "previewing" || phase === "importing";
  const committed = phase === "done" && report?.committed;
  const stray = report ? report.fileIssues : [];

  return (
    <div className="space-y-6">
      <Panel title="1 · Get the template" description="One row per variant (colour × size). Rows with the same slug form one product.">
        <Button variant="outline" asChild>
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`} download="products-template.csv">
            <Download aria-hidden /> Download template
          </a>
        </Button>
      </Panel>

      <Panel title="2 · Choose your file" description="You'll see exactly what would happen before anything is saved.">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="csv-file" className="sr-only">
            CSV file
          </label>
          <input
            ref={inputRef}
            id="csv-file"
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={(e) => void onFile(e.target.files?.[0])}
            className="block text-sm file:mr-3 file:cursor-pointer file:border file:border-ink file:bg-white file:px-4 file:py-2.5 file:text-xs file:font-semibold file:uppercase file:tracking-wide hover:file:bg-ink hover:file:text-white"
          />
          {fileName && !busy && (
            <button type="button" onClick={reset} className="text-xs font-semibold underline underline-offset-4 hover:no-underline">
              Clear
            </button>
          )}
          {phase === "previewing" && (
            <span role="status" className="inline-flex items-center gap-2 text-sm text-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Checking {fileName}…
            </span>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-3 border border-sale px-3 py-2 text-sm text-sale">
            {error}
          </p>
        )}
      </Panel>

      {report && (
        <Panel
          title={committed ? "Import finished" : "3 · Preview"}
          description={
            committed
              ? `${report.totals.created} new and ${report.totals.updated} updated product${report.totals.created + report.totals.updated === 1 ? "" : "s"}${report.totals.failed ? `, ${report.totals.failed} could not be saved` : ""}.`
              : `${report.dataRows} row${report.dataRows === 1 ? "" : "s"} read · ${report.totals.created} new · ${report.totals.updated} to update · ${report.totals.failed} with problems`
          }
        >
          {report.warnings.map((w) => (
            <p key={w} className="mb-3 flex items-start gap-2 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {w}
            </p>
          ))}

          {stray.length > 0 && (
            <div role="alert" className="mb-4 border border-sale p-3 text-sm">
              <p className="font-semibold text-sale">{stray.some((i) => i.row === null) ? "This file can't be imported yet" : "Some rows were skipped"}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {stray.map((i, k) => (
                  <li key={k}>
                    <span className="font-semibold">{rowLabel(i.row)}:</span> {i.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {report.products.length > 0 && (
            <div className="relative overflow-x-auto border border-hairline">
              <table className="w-full min-w-160 border-collapse text-sm">
                <caption className="sr-only">Products found in the file</caption>
                <thead className="bg-surface text-left text-xs uppercase tracking-wide">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-semibold">Result</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Product</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Variant rows</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">New variants</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {report.products.map((p) => (
                    <tr key={p.slug} className={cn("border-t border-hairline align-top", p.status === "error" && "bg-surface/60")}>
                      <td className="px-3 py-2.5">
                        <StatusCell status={p.status} />
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-semibold">{p.title ?? p.slug}</span>
                        <span className="block text-xs text-muted">{p.slug}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{p.fileVariants}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{p.status === "error" ? "—" : p.newVariants}</td>
                      <td className="px-3 py-2.5">
                        {p.issues.length === 0 ? (
                          <span className="text-muted">{p.status === "updated" ? "Existing product — blank cells keep current values" : ""}</span>
                        ) : (
                          <ul className="space-y-0.5 text-xs">
                            {p.issues.map((i, k) => (
                              <li key={k}>
                                <span className="font-semibold">{rowLabel(i.row)}:</span> {i.message}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!committed && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button disabled={importable === 0 || busy} onClick={() => run(text, true)}>
                {phase === "importing" && <Loader2 className="animate-spin" aria-hidden />}
                {phase === "importing" ? "Importing…" : `Import ${importable} product${importable === 1 ? "" : "s"}`}
              </Button>
              <Button variant="outline" onClick={reset} disabled={busy}>
                Choose another file
              </Button>
              {report.totals.failed > 0 && importable > 0 && <p className="text-sm text-muted">{report.totals.failed} product{report.totals.failed === 1 ? " has" : "s have"} problems and will be skipped.</p>}
              {importable === 0 && <p className="text-sm text-muted">Fix the problems above in your spreadsheet, then choose the file again.</p>}
            </div>
          )}

          {committed && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <p role="status" className="flex items-center gap-2 text-sm font-medium">
                <CheckCircle2 className="size-4" aria-hidden /> The storefront has been refreshed.
              </p>
              <Button asChild>
                <Link href="/admin/products">View products</Link>
              </Button>
              <Button variant="outline" onClick={reset}>
                Import another file
              </Button>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
