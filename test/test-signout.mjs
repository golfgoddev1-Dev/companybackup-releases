// Run: node test/test-signout.mjs   (or npm test)
// Sign-out used to call cardCache.clear() after the card cache had moved into pages/fleet.js, so the
// handler threw a ReferenceError and the screen stayed on the app. This guards the whole class of bug:
// app.js must not touch a name that exists only inside a page module, and it must clear the card cache
// through the fleet page. The live behaviour is also checked by test/browser-check.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const app = stripComments(read("../app.js"));

const MODULES = [
  "../pages/fleet.js", "../pages/checkup.js", "../pages/emails.js", "../pages/licenses.js",
  "../pages/scan.js", "../drawer.js", "../export-import.js", "../print-pages.js",
];

/** Names app.js can see: imported, or declared in its own file. */
function visibleInApp(name) {
  const imp = new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(app);
  const dec = new RegExp(`(?:function|const|let|var|class)\\s+${name}\\b`).test(app);
  return imp || dec;
}

const offenders = [];
for (const path of MODULES) {
  const src = read(path);
  const exported = new Set();
  for (const m of src.matchAll(/return \{([^}]*)\};/g)) {
    for (const part of m[1].split(",")) {
      const name = part.split("//")[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) exported.add(name);
    }
  }
  const topLevel = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=/gm;
  for (const m of src.matchAll(topLevel)) {
    const name = m[1] || m[2];
    if (!name || exported.has(name) || /^export\s/.test(m[0])) continue; // exported or imported by app.js
    if (visibleInApp(name)) continue; // app.js has its own version
    if (new RegExp(`\\b${name}\\b`).test(app)) offenders.push(`${basename(path)}: ${name}`);
  }
}
assert.deepEqual(offenders, [], `app.js uses names that only exist inside a page module: ${offenders.join(", ")}`);

// The sign-out handler clears the card cache through the fleet page, not through a private name.
assert.match(app, /fleet\.clearCards\(\)/, "sign-out clears the fleet card cache via clearCards()");
assert.doesNotMatch(app, /\bcardCache\b/, "app.js does not touch the fleet-internal cardCache");

// Everything sign-out touches must still be wired: the handler also resets check-up state and closes
// the drawer, both of which moved into modules.
for (const call of ["checkupPage.reset()", "closeDrawer()", "fleet.clearCards()"]) {
  assert.ok(app.includes(call), `sign-out still calls ${call}`);
}

console.log("test-signout: sign-out wiring is safe");
