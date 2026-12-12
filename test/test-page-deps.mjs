// Run: node test/test-page-deps.mjs   (or npm test)
// The page modules get everything through `const { ... } = deps`. A name that app.js forgets to pass
// is undefined only on the branch that uses it, which a page load may never reach. This compares the
// two explicit lists: what each module destructures, and what app.js hands to its factory.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const app = read("../app.js");

const MODULES = [
  ["createFleetPage", "../pages/fleet.js"],
  ["createCheckupPage", "../pages/checkup.js"],
  ["createEmailsPage", "../pages/emails.js"],
  ["createLicensesPage", "../pages/licenses.js"],
  ["createScanPage", "../pages/scan.js"],
  ["createDrawer", "../drawer.js"],
  ["createExportImport", "../export-import.js"],
  ["createPrintPages", "../print-pages.js"],
];

/** Names a module pulls out of deps. */
function destructured(src) {
  const m = /const \{([\s\S]*?)\} = deps;/.exec(src);
  assert.ok(m, "module has a `const { ... } = deps;` block");
  return m[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Keys of the object literal passed to `name({ ... })` in app.js. */
function passedKeys(src, name) {
  const at = src.indexOf(name + "({");
  assert.ok(at >= 0, `app.js calls ${name}({...})`);
  const start = at + name.length + 2;
  let depth = 1, i = start;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if ("({[".includes(c)) depth++;
    else if (")}]".includes(c)) depth--;
    i++;
  }
  const body = src.slice(start, i - 1);
  const parts = [];
  let d = 0, cur = "";
  for (const c of body) {
    if ("({[".includes(c)) d++;
    else if (")}]".includes(c)) d--;
    if (c === "," && d === 0) { parts.push(cur); cur = ""; } else cur += c;
  }
  parts.push(cur);
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => p.split(":")[0].trim());
}

// Shared names a module may only use if it takes them from deps. A module that calls client.from()
// without destructuring `client` throws only when that branch runs, which no page load may reach.
const SHARED = ["$", "h", "C", "state", "machines", "client", "toast", "badge", "refresh", "unlock", "icon", "relTime", "openDrawer", "current", "getScene", "cardEntry", "SORTS"];

for (const [factory, path] of MODULES) {
  const src = read(path);
  const wanted = destructured(src);
  const body = src.slice(src.indexOf("} = deps;"));
  // A module may also define the name itself (fleet.js owns cardEntry, drawer.js owns current).
  // A dep that is destructured but never used is a leftover from the split; it is kept alive only by
  // the list below, so this test asks for it to be removed.
  const uses = (n) => (n === "$" ? /\$\s*\(/.test(body) : new RegExp(`\\b${n}\\b`).test(body));
  const unused = wanted.filter((n) => !uses(n));
  assert.deepEqual(unused, [], `${factory}: deps it never uses: ${unused.join(", ")}`);
  const own = (n) => new RegExp(`(function|const|let)\\s+${n.replace("$", "\\$")}\\b`).test(src);
  const undeclared = SHARED.filter((n) => !wanted.includes(n) && !own(n) && new RegExp(`\\b${n.replace("$", "\\$")}[.(]`).test(body));
  assert.deepEqual(undeclared, [], `${factory}: uses ${undeclared.join(", ")} but does not take it from deps`);
  const given = passedKeys(app, factory);
  const missing = wanted.filter((n) => !given.includes(n));
  const extra = given.filter((n) => !wanted.includes(n));
  assert.deepEqual(missing, [], `${factory}: app.js does not pass ${missing.join(", ")}`);
  assert.deepEqual(extra, [], `${factory}: app.js passes unused ${extra.join(", ")}`);
  assert.equal(new Set(wanted).size, wanted.length, `${factory}: no duplicate dep names`);
}

console.log(`test-page-deps: ${MODULES.length} page modules wired correctly`);
