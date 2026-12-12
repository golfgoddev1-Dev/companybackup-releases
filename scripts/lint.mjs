// Project rules that used to live only in SETUP.md, checked by machine. Two groups:
//
// ALL files (.js / .mjs anywhere, test/ and scripts/ included)
//   1. the file parses (node --check)
//   2. every relative import (static `from "..."` or dynamic `import("...")`) points at a real file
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

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return skipDirs.has(name) ? [] : walk(p);
    return /\.(js|mjs)$/.test(name) ? [p] : [];
  });

const files = walk(root);
for (const file of files) {
  const rel = file.slice(root.length).replace(/\\/g, "/");
  const src = readFileSync(file, "utf8");

  // ---- every file
  const syntax = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (syntax.status !== 0) problems.push(`${rel}: syntax error\n${syntax.stderr.trim()}`);

  for (const [i, line] of src.split("\n").entries()) {
    const at = `${rel}:${i + 1}`;
    // A broken relative import only shows up when the page loads; catch it here instead.
    for (const [, target] of line.matchAll(/(?:from\s*|import\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
      if (!existsSync(new URL(target, `file:///${file.replace(/\\/g, "/")}`))) problems.push(`${at}: import target ${target} does not exist`);
    }

    // ---- shipped files only
    if (!isShipped(rel)) continue;
    if (/\.select\(\s*["'`]\*["'`]/.test(line)) problems.push(`${at}: select("*") — list the columns instead`);
    if (/console\.log\(/.test(line)) problems.push(`${at}: console.log in shipped code`);
    if (/from\s+["']https?:\/\//.test(line)) problems.push(`${at}: remote import — vendor the file`);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`lint: ${files.length} files OK`);
