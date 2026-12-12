// Project rules that used to live only in SETUP.md, checked by machine:
//   1. every .js parses (node --check)
//   2. no select("*") — set the columns explicitly (LIST_COLUMNS / PC_COLUMNS)
//   3. no console.log left in shipped code
//   4. no CDN import outside the two HTML pages (vendor/three is served locally on purpose)
// Run: npm run lint
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const skipDirs = new Set(["vendor", "fonts", "node_modules", ".git", ".vercel", "test"]);
const problems = [];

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

  const syntax = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (syntax.status !== 0) problems.push(`${rel}: syntax error\n${syntax.stderr.trim()}`);

  const tooling = rel.startsWith("scripts/");
  for (const [i, line] of src.split("\n").entries()) {
    const at = `${rel}:${i + 1}`;
    if (/\.select\(\s*["'`]\*["'`]/.test(line)) problems.push(`${at}: select("*") — list the columns instead`);
    if (!tooling && /console\.log\(/.test(line)) problems.push(`${at}: console.log in shipped code`);
    if (/from\s+["']https?:\/\//.test(line)) problems.push(`${at}: remote import — vendor the file`);
    // A broken relative import only shows up when the page loads; catch it here instead.
    for (const [, target] of line.matchAll(/from\s+["'](\.{1,2}\/[^"']+)["']/g)) {
      if (!existsSync(new URL(target, `file:///${file.replace(/\\/g, "/")}`))) problems.push(`${at}: import target ${target} does not exist`);
    }
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`lint: ${files.length} files OK`);
