// Run: node test/test-pc-columns.mjs   (or npm test)
// backup.js reads pc_status rows through the explicit PC_COLUMNS list (no select("*")). If someone
// later renders a new column, the query would silently return undefined for it. This scans the real
// source for every field read off a pc_status row and fails when PC_COLUMNS does not cover it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PC_COLUMNS } from "../backup-warn.js";

const src = readFileSync(new URL("../backup.js", import.meta.url), "utf8");
const columns = PC_COLUMNS.split(",").map((c) => c.trim()).filter(Boolean);
const known = new Set(columns);

// field -> line where it is first read
const used = new Map();
const add = (field, line) => { if (!used.has(field)) used.set(field, line); };

src.split("\n").forEach((text, i) => {
  const line = i + 1;
  // Rows are bound to `pc` by the render/action functions (renderPcs, openHistory, openBrowser, ...).
  for (const m of text.matchAll(/\bpc\.([a-z_][a-z0-9_]*)/g)) add(m[1], line);
  // ...and to a short alias inside S.pcs.map/filter/find/some(...) on the same line.
  if (!text.includes("S.pcs")) return;
  for (const m of text.matchAll(/\(\s*(\w+)\s*\)\s*=>/g)) {
    const alias = m[1];
    for (const f of text.matchAll(new RegExp(`\\b${alias}\\.([a-z_][a-z0-9_]*)`, "g"))) add(f[1], line);
  }
});

assert.ok(used.size >= 10, `scan found only ${used.size} pc_status reads — did backup.js change shape?`);

const missing = [...used].filter(([field]) => !known.has(field));
assert.deepEqual(
  missing.map(([field, line]) => `${field} (backup.js:${line})`),
  [],
  "PC_COLUMNS in backup-warn.js must list every column backup.js reads",
);

// The other direction: a column nobody reads is dead weight in every poll.
const unused = columns.filter((c) => !used.has(c));
assert.deepEqual(unused, [], "PC_COLUMNS lists columns backup.js never reads");

assert.equal(new Set(columns).size, columns.length, "PC_COLUMNS has no duplicate names");
assert.ok(!columns.includes("*"), "PC_COLUMNS is an explicit list");

console.log(`test-pc-columns: ${used.size} columns read, all covered`);
