// Turns a table into a CSV or Excel file, in the browser. Callers pass rows the
// server already sent for the page, so an export never holds more than the
// person exporting can see.
import { fromDay, today } from "@/lib/due-dates";
import type { IssueView } from "@/lib/issue-view";
import { percentOf } from "@/lib/project-status";
import { parseLabels } from "@/lib/labels";

// A day is "YYYY-MM-DD" and becomes a real date in Excel.
export type ExportCell = string | number | null | { day: string };

export interface ExportColumn<T> {
  header: string;
  value: (row: T) => ExportCell;
  // Of the Excel column, in characters.
  width?: number;
}

export interface ExportTable {
  // Names the file, the Excel sheet and the printed page.
  name: string;
  headers: string[];
  widths: number[];
  rows: ExportCell[][];
}

export function exportTable<T>(name: string, columns: ExportColumn<T>[], rows: T[]): ExportTable {
  return {
    name,
    headers: columns.map((c) => c.header),
    widths: columns.map((c) => c.width ?? 14),
    rows: rows.map((row) => columns.map((c) => c.value(row))),
  };
}

export const day = (value: string | null): ExportCell => (value ? { day: value } : null);
// For a moment in time: the day it was in Dhaka.
export const dayOf = (iso: string | null): ExportCell => (iso ? { day: today(new Date(iso)) } : null);

export const ISSUE_COLUMNS: ExportColumn<IssueView>[] = [
  { header: "ID", value: (i) => i.id, width: 12 },
  { header: "Title", value: (i) => i.title, width: 50 },
  { header: "Project", value: (i) => i.projectName, width: 24 },
  { header: "Team", value: (i) => i.teamIdentifier, width: 10 },
  { header: "Status", value: (i) => i.status },
  // Cancelled issues don't count.
  { header: "Progress %", value: (i) => (i.category === "canceled" ? null : percentOf(i.share, 1)), width: 12 },
  { header: "Priority", value: (i) => i.priority },
  { header: "Assignees", value: (i) => i.assignees.map((a) => a.name).join(", "), width: 28 },
  { header: "Labels", value: (i) => parseLabels(i.labels).join(", "), width: 20 },
  { header: "Milestone", value: (i) => i.milestoneName, width: 18 },
  { header: "Parent", value: (i) => i.parentId, width: 12 },
  { header: "Blocked by", value: (i) => i.blockedBy.join(", "), width: 16 },
  { header: "Due date", value: (i) => day(i.dueDate), width: 12 },
  { header: "Created", value: (i) => dayOf(i.createdAt), width: 12 },
  { header: "Comments", value: (i) => i.commentCount, width: 11 },
];

export function fileName(name: string, extension: string, on = today()) {
  const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return `${safe || "TaskCraft"} ${on}.${extension}`;
}

export function cellText(cell: ExportCell): string {
  if (cell === null) return "";
  return typeof cell === "object" ? cell.day : String(cell);
}

export function toCsv(table: ExportTable): string {
  const write = (cell: ExportCell) => {
    let text = cellText(cell);
    // Excel would run text that starts like this as a formula.
    if (typeof cell === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  // Excel needs the mark at the start to read Bengali and other non-English text.
  return "\uFEFF" + [table.headers, ...table.rows].map((row) => row.map(write).join(",") + "\r\n").join("");
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const MAX_CELL_LENGTH = 32_767;

function xmlText(text: string) {
  return text
    .toWellFormed()
    // Characters that XML doesn't allow at all.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function columnName(index: number): string {
  return (index >= 26 ? columnName(Math.floor(index / 26) - 1) : "") + String.fromCharCode(65 + (index % 26));
}

export function toXlsx(table: ExportTable): Uint8Array<ArrayBuffer> {
  const lastCell = `${columnName(table.headers.length - 1)}${table.rows.length + 1}`;
  const write = (cell: ExportCell, ref: string, style = "") => {
    if (cell === null || cell === "") return "";
    if (typeof cell === "number") return `<c r="${ref}"><v>${cell}</v></c>`;
    // Excel counts days from 30 December 1899.
    if (typeof cell === "object") return `<c r="${ref}" s="2"><v>${fromDay(cell.day).getTime() / 86_400_000 + 25_569}</v></c>`;
    // Stored as text, so it can never run as a formula.
    return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlText(cell.slice(0, MAX_CELL_LENGTH))}</t></is></c>`;
  };
  const rows = [
    `<row r="1">${table.headers.map((h, i) => write(h, `${columnName(i)}1`, ' s="1"')).join("")}</row>`,
    ...table.rows.map((row, r) => `<row r="${r + 2}">${row.map((cell, i) => write(cell, `${columnName(i)}${r + 2}`)).join("")}</row>`),
  ];
  // Excel allows 31 characters, without some signs and without an apostrophe at either end.
  const sheetName = table.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).replace(/^[\s']+|[\s']+$/g, "") || "Export";

  return zip({
    "[Content_Types].xml": `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML}<workbook xmlns="${MAIN}" xmlns:r="${RELS}"><sheets><sheet name="${xmlText(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${RELS}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${RELS}/styles" Target="styles.xml"/></Relationships>`,
    // Styles: 0 plain, 1 bold header, 2 date.
    "xl/styles.xml": `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    // The header row stays in view and has filter buttons.
    "xl/worksheets/sheet1.xml": `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${table.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.join("")}</sheetData><autoFilter ref="A1:${lastCell}"/></worksheet>`,
  });
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// An Excel file is a zip. The parts are stored without compression, which every
// reader accepts and which keeps this small enough not to need a library.
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;

  for (const [path, content] of Object.entries(files)) {
    const name = encoder.encode(path);
    const data = encoder.encode(content);
    // What the local header and the directory entry have in common:
    // version 2.0, no flags, stored, 1 January 1980, checksum, sizes, name length.
    const shared = new Uint8Array(26);
    const view = new DataView(shared.buffer);
    view.setUint16(0, 20, true);
    view.setUint16(8, 0x21, true);
    view.setUint32(10, crc32(data), true);
    view.setUint32(14, data.length, true);
    view.setUint32(18, data.length, true);
    view.setUint16(22, name.length, true);

    // No comment, disk 0, no attributes, then where the local header starts.
    const entry = new Uint8Array(14);
    new DataView(entry.buffer).setUint32(10, offset, true);

    parts.push(new Uint8Array([0x50, 0x4b, 3, 4]), shared, name, data);
    directory.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), shared, entry, name);
    offset += 30 + name.length + data.length;
  }

  const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, directory.length / 4, true);
  endView.setUint16(10, directory.length / 4, true);
  endView.setUint32(12, directorySize, true);
  endView.setUint32(16, offset, true);

  const out = new Uint8Array(offset + directorySize + end.length);
  let at = 0;
  for (const part of [...parts, ...directory, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
