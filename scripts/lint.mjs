// Project rules that used to live only in SETUP.md, checked by machine. Two groups:
//
// ALL files (.js / .mjs anywhere, test/ and scripts/ included)
//   1. the file parses (node --check)
//   2. every relative import (static `from "..."` or dynamic `import("...")`) points at a real file
//   2b. same check for `.html` files: every `<script type="module">` block, inline or `src=`, must
//       load a real file (test/print-*-sample.html loads ../dom.js and ../report.js this way)
//
// SHIPPED files only (everything the browser loads: root *.js, pages/, backup.js — not test/ or scripts/)
//   3. no select("*") — set the columns explicitly (LIST_COLUMNS / PC_COLUMNS)
//   4. no console.log left behind
//   5. no CDN import outside the two HTML pages (vendor/three is served locally on purpose)
//
// Run: npm run lint
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const skipDirs = new Set(["vendor", "fonts", "node_modules", ".git", ".vercel"]);
const problems = [];

/** Files the browser actually loads. test/ and scripts/ may print and may query anything. */
const isShipped = (rel) => !rel.startsWith("test/") && !rel.startsWith("scripts/");

const walk = (dir, pattern = /\.(js|mjs)$/) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return skipDirs.has(name) ? [] : walk(p, pattern);
    return pattern.test(name) ? [p] : [];
  });

const relPath = (file) => file.slice(root.length).replace(/\\/g, "/");
const lineAt = (src, offset) => src.slice(0, offset).split("\n").length;
// A broken relative import only shows up when the page loads; catch it here instead.
const resolves = (file, target) => existsSync(new URL(target, `file:///${file.replace(/\\/g, "/")}`));
const relativeImports = /(?:from\s*|import\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g;

/** Flag each relative import in `src` that has no file. `lineBase` is the line number of src line 1. */
const checkImports = (rel, src, file, lineBase = 1) => {
  for (const [i, line] of src.split("\n").entries())
    for (const [, target] of line.matchAll(relativeImports))
      if (!resolves(file, target)) problems.push(`${rel}:${lineBase + i}: import target ${target} does not exist`);
};

const files = walk(root);
for (const file of files) {
  const rel = relPath(file);
  const src = readFileSync(file, "utf8");

  // ---- every file
  const syntax = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (syntax.status !== 0) problems.push(`${rel}: syntax error\n${syntax.stderr.trim()}`);
  checkImports(rel, src, file);

  // ---- shipped files only
  if (!isShipped(rel)) continue;
  for (const [i, line] of src.split("\n").entries()) {
    const at = `${rel}:${i + 1}`;
    if (/\.select\(\s*["'`]\*["'`]/.test(line)) problems.push(`${at}: select("*") — list the columns instead`);
    if (/console\.log\(/.test(line)) problems.push(`${at}: console.log in shipped code`);
    if (/from\s+["']https?:\/\//.test(line)) problems.push(`${at}: remote import — vendor the file`);
  }
}

// ---- HTML: a wrong module path here is a blank page in the browser.
const htmlFiles = walk(root, /\.html$/);
for (const file of htmlFiles) {
  const rel = relPath(file);
  const src = readFileSync(file, "utf8");

  for (const block of src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const [tag, attrs, code] = block;
    if (!/type\s*=\s*["']module["']/i.test(attrs)) continue;
    const openEnd = tag.indexOf(">") + 1;

    // <script type="module" src="..."> — the file itself must exist
    const srcAttr = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
    if (srcAttr) {
      if (!resolves(file, srcAttr[1])) problems.push(`${rel}:${lineAt(src, block.index)}: script src ${srcAttr[1]} does not exist`);
      continue;
    }

    // inline block — imports resolve against the HTML file's folder
    checkImports(rel, code, file, lineAt(src, block.index + openEnd));
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`lint: ${files.length} files + ${htmlFiles.length} HTML OK`);
