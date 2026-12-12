// Run: node test/test-xlsx.mjs   (or npm test)
// xlsx.js is a hand port of ITAssetChecker's ExcelExporter.cs, and a broken file only shows up when
// Excel refuses to open it. This pins the package structure, the shared-string escaping and the
// zip/unzip round trip, so a change here cannot silently break the export.
import assert from "node:assert/strict";
import { ownerSheet, templateSheets, xlsxParts, zip, unzip, templateXlsx } from "../xlsx.js";

const utf8 = new TextEncoder();

// ---- sheet shape ------------------------------------------------------------------------------
const sheets = templateSheets();
assert.deepEqual(sheets[0][0], "Summary", "first sheet is the same Summary sheet ExcelExporter writes");
assert.deepEqual(sheets.at(-1)[0], "Owner", "template appends an Owner sheet");
assert.ok(sheets.length > 2, "asset sheets plus Owner");
for (const [name, rows] of sheets) {
  assert.equal(typeof name, "string");
  assert.ok(Array.isArray(rows) && rows.every((r) => Array.isArray(r) && r.every((c) => typeof c === "string")), `${name}: rows are string[][]`);
}

const owner = ownerSheet({ firstName: "สมชาย", lastName: "ใจดี" });
assert.deepEqual(owner[0], "Owner");
assert.deepEqual(owner[1][0], ["Property", "Value"]);
assert.deepEqual(owner[1][1], ["First Name", "สมชาย"]);
assert.deepEqual(owner[1][2], ["Last Name", "ใจดี"]);

// ---- package parts ----------------------------------------------------------------------------
const parts = xlsxParts(sheets);
const names = parts.map(([n]) => n);
for (const required of ["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml", "xl/styles.xml", "xl/workbook.xml"]) {
  assert.ok(names.includes(required), `missing part ${required}`);
}
const sheetParts = names.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
assert.equal(sheetParts.length, sheets.length, "one worksheet part per sheet");
assert.equal(new Set(names).size, names.length, "no duplicate part names");

const workbook = parts.find(([n]) => n === "xl/workbook.xml")[1];
for (const [name] of sheets) assert.ok(workbook.includes(`name="${name}"`), `workbook.xml lists ${name}`);
const contentTypes = parts.find(([n]) => n === "[Content_Types].xml")[1];
assert.ok(contentTypes.includes("spreadsheetml.sheet.main+xml"));

// Thai text survives, and XML special characters are escaped.
const thaiParts = xlsxParts([ownerSheet({ firstName: "สมชาย", department: "ฝ่ายไอที" })]);
const shared = thaiParts.find(([n]) => n === "xl/sharedStrings.xml")[1];
assert.ok(shared.includes("สมชาย") && shared.includes("ฝ่ายไอที"), "Thai text in sharedStrings (UTF-8)");
const exotic = xlsxParts([["S", [["A&B <C> \"D\""]]]]).find(([n]) => n === "xl/sharedStrings.xml")[1];
assert.ok(exotic.includes("A&amp;B &lt;C&gt;"), exotic);
assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;|#)/.test(exotic), "no bare ampersand left in the XML");

// ---- zip round trip ---------------------------------------------------------------------------
const entries = parts.map(([name, xml]) => ({ name, data: utf8.encode(xml) }));
const packed = await zip(entries, { deflate: true });
const back = await unzip(packed);
assert.equal(back.size, entries.length, "every part comes back");
for (const [name, xml] of parts) {
  assert.equal(new TextDecoder().decode(back.get(name)), xml, `${name} round-trips byte for byte`);
}

// The real export path (templateXlsx deflates and writes a zip) gives the same parts.
const file = await templateXlsx();
assert.ok(file.length > 0 && file[0] === 0x50 && file[1] === 0x4b, "starts with the ZIP magic 'PK'");
assert.equal((await unzip(file)).size, parts.length);

console.log("test-xlsx: all passed");
