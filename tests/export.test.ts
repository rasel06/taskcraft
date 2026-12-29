import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { test } from "node:test";
import { dayOf, exportTable, fileName, ISSUE_COLUMNS, toCsv, toXlsx, type ExportCell } from "@/lib/export";
import type { IssueView } from "@/lib/issue-view";

const table = (rows: ExportCell[][], name = "Test") => ({ name, headers: ["A", "B"], widths: [10, 10], rows });

// Reads the zip through its directory, as Excel does, and checks every checksum.
function unzip(bytes: Uint8Array) {
  const file = Buffer.from(bytes);
  const end = file.length - 22;
  assert.equal(file.readUInt32LE(end), 0x06054b50);
  const parts: Record<string, string> = {};
  let at = file.readUInt32LE(end + 16);
  for (let i = 0; i < file.readUInt16LE(end + 10); i++) {
    assert.equal(file.readUInt32LE(at), 0x02014b50);
    const [size, nameLength, local] = [file.readUInt32LE(at + 24), file.readUInt16LE(at + 28), file.readUInt32LE(at + 42)];
    const name = file.toString("utf8", at + 46, at + 46 + nameLength);
    assert.equal(file.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + file.readUInt16LE(local + 26);
    const data = file.subarray(start, start + size);
    assert.equal(crc32(data), file.readUInt32LE(at + 16), name);
    parts[name] = data.toString("utf8");
    at += 46 + nameLength;
  }
  assert.equal(at, end);
  return parts;
}
const sheet = (rows: ExportCell[][]) => unzip(toXlsx(table(rows)))["xl/worksheets/sheet1.xml"];

test("CSV quotes what needs it, keeps Bengali readable in Excel, and never holds a formula", () => {
  assert.equal(toCsv(table([['say "hi", ok', "two\nlines"], ["বাংলা", { day: "2026-12-27" }], [null, -5]])),
    '\uFEFFA,B\r\n"say ""hi"", ok","two\nlines"\r\nবাংলা,2026-12-27\r\n,-5\r\n');
  for (const text of ["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1"]) {
    assert.match(toCsv(table([[text, null]])).split("\r\n").slice(1).join("\r\n"), /^"?'/, JSON.stringify(text));
  }
});

test("Excel files hold text, numbers and real dates", () => {
  const xml = sheet([["=1+1 <b>&", 7], ["বাংলা\u0000\u000b\ud800", { day: "2026-12-27" }], [null, 0]]);
  assert.ok(xml.includes('<c r="A2" t="inlineStr"><is><t xml:space="preserve">=1+1 &lt;b&gt;&amp;</t></is></c><c r="B2"><v>7</v></c>'));
  assert.ok(xml.includes(">বাংলা\ufffd</t>"));
  assert.ok(xml.includes('<c r="B3" s="2"><v>46383</v></c>'));
  assert.ok(xml.includes('<row r="4"><c r="B4"><v>0</v></c></row>'));
  assert.ok(!xml.includes("<f>"));
  assert.ok(xml.includes('<autoFilter ref="A1:B4"/>'));
  assert.ok(sheet([["x".repeat(40_000), null]]).includes(`>${"x".repeat(32_767)}<`));
});

test("columns after Z and awkward names work", () => {
  const wide = { name: "'Q1: a/b [x]?' & a very long project name", headers: Array.from({ length: 28 }, (_, i) => `H${i}`), widths: Array(28).fill(5), rows: [] };
  const parts = unzip(toXlsx(wide));
  assert.ok(parts["xl/worksheets/sheet1.xml"].includes('<autoFilter ref="A1:AB1"/>'));
  const name = parts["xl/workbook.xml"].match(/sheet name="([^"]*)"/)![1].replace("&amp;", "&");
  assert.ok(name.length <= 31 && !/[\\/?*[\]:]|^'|'$/.test(name), name);
  assert.equal(fileName('a/b: "c"', "csv", "2026-12-27"), "a b c 2026-12-27.csv");
  assert.equal(fileName("///", "csv", "2026-12-27"), "TaskCraft 2026-12-27.csv");
});

test("issues are exported as listed, with days as they were in Dhaka", () => {
  const issue = {
    id: "T-1", title: "Fix", projectName: "Alpha", teamIdentifier: "T", status: "Doing", category: "started", share: 0.5, priority: "High", labels: "bug,ui", milestoneName: null, parentId: "T-9", blockedBy: ["T-7", "T-8"],
    dueDate: "2026-12-31", createdAt: "2026-12-26T20:00:00.000Z", commentCount: 2, assignees: [{ id: "1", name: "Ann", avatarUrl: null }, { id: "2", name: "Bob", avatarUrl: null }],
  } as unknown as IssueView;
  const { headers, rows } = exportTable("x", ISSUE_COLUMNS, [issue, { ...issue, id: "T-0" }]);
  assert.deepEqual(rows[0], ["T-1", "Fix", "Alpha", "T", "Doing", 50, "High", "Ann, Bob", "bug, ui", null, "T-9", "T-7, T-8", { day: "2026-12-31" }, { day: "2026-12-27" }, 2]);
  assert.deepEqual([headers.length, rows[1][0]], [15, "T-0"]);
  assert.equal(dayOf(null), null);
});
