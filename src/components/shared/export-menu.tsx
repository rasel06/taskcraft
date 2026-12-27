"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Download, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDay, today } from "@/lib/due-dates";
import { cellText, fileName, toCsv, toXlsx, type ExportTable } from "@/lib/export";
import { cn } from "@/lib/utils";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function download(content: BlobPart, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Some browsers start reading the file only after this returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function ExportMenu({
  table,
  print = false,
  disabled,
  className,
}: {
  // Called when something is chosen, so the file has what is listed then.
  table: () => ExportTable;
  print?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [printed, setPrinted] = React.useState<ExportTable | null>(null);

  function save(format: "xlsx" | "csv") {
    try {
      const data = table();
      if (format === "xlsx") download(toXlsx(data), XLSX_TYPE, fileName(data.name, format));
      else download(toCsv(data), "text/csv;charset=utf-8", fileName(data.name, format));
    } catch (err) {
      console.error(err);
      toast.error("Failed to export");
    }
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" disabled={disabled} className={cn("gap-1.5 text-xs", className)}>
            <Download className="h-3.5 w-3.5" /> Export
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => save("xlsx")}>
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel (.xlsx)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => save("csv")}>
            <FileText className="h-3.5 w-3.5" /> CSV (.csv)
          </DropdownMenuItem>
          {print && (
            <DropdownMenuItem onSelect={() => setPrinted(table())}>
              <Printer className="h-3.5 w-3.5" /> Print / PDF
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {printed && <PrintSheet table={printed} onDone={() => setPrinted(null)} />}
    </>
  );
}

// Seen on paper only. Opens the print window once it is there; globals.css hides
// the rest of the page meanwhile. Always black on white, also in dark mode.
function PrintSheet({ table, onDone }: { table: ExportTable; onDone: () => void }) {
  const done = React.useEffectEvent(onDone);

  React.useEffect(() => {
    const title = document.title;
    // Browsers suggest the title as the PDF's file name.
    document.title = fileName(table.name, "").slice(0, -1);
    const finish = () => done();
    window.addEventListener("afterprint", finish);
    const timer = setTimeout(() => window.print(), 100);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("afterprint", finish);
      document.title = title;
    };
  }, [table]);

  return createPortal(
    <div className="print-sheet hidden bg-white text-black print:block">
      <style>{"@page { size: A4 landscape; margin: 12mm; }"}</style>
      <h1 className="text-base font-semibold">{table.name}</h1>
      <p className="mb-3 text-[10px]">
        {table.rows.length} {table.rows.length === 1 ? "row" : "rows"} · {formatDay(today())}
      </p>
      <table className="w-full border-collapse text-left text-[9px]">
        <thead>
          <tr>
            {table.headers.map((header) => (
              <th key={header} className="border-b border-black px-1 py-1 font-semibold">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => (
            <tr key={r} className="break-inside-avoid align-top">
              {row.map((cell, c) => (
                <td key={c} className={cn("border-b border-neutral-300 px-1 py-1", cell !== null && typeof cell === "object" ? "whitespace-nowrap" : "wrap-anywhere")}>
                  {cellText(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>,
    document.body,
  );
}
