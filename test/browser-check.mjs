// Run: node test/browser-check.mjs   (needs Chrome; not part of npm test)
// Loads the real index.html with test/harness-mock.js (fake Supabase rows, no account, no network),
// drives it with test/harness-driver.js in headless Chrome, and reports what passed.
import { readFileSync, writeFileSync, unlinkSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { extname, join } from "node:path";

const root = process.cwd();
const HARNESS = "_harness.html";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

const CHROME = [
  process.env.CHROME,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
].filter(Boolean).find((p) => existsSync(p));
if (!CHROME) { console.error("Chrome not found; set CHROME=/path/to/chrome"); process.exit(2); }

// index.html with the CDN supabase replaced by the mock, plus the driver after app.js.
let html = readFileSync(join(root, "index.html"), "utf8");
html = html.replace(/<script src="https:\/\/cdn\.jsdelivr\.net[^>]*><\/script>/, '<script src="test/harness-mock.js"></script>');
html = html.replace('<script type="module" src="app.js"></script>',
  '<script type="module" src="app.js"></script>\n<script type="module" src="test/harness-driver.js"></script>');
if (!html.includes("harness-mock.js")) { console.error("could not inject the mock into index.html"); process.exit(2); }
writeFileSync(join(root, HARNESS), html);

const server = createServer((req, res) => {
  const path = join(root, decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
  try {
    const body = readFileSync(path);
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(body);
  } catch { res.writeHead(404); res.end("not found"); }
});

const port = await new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server.address().port)));

const dom = await new Promise((resolve, reject) => {
  const args = ["--headless=new", "--disable-gpu", "--no-sandbox", "--virtual-time-budget=30000", "--dump-dom", `http://127.0.0.1:${port}/${HARNESS}`];
  const p = spawn(CHROME, args, { stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  p.stdout.on("data", (d) => { out += d; });
  p.stderr.on("data", (d) => { err += d; });
  p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`chrome exit ${code}\n${err.slice(-800)}`))));
});

server.close();
try { unlinkSync(join(root, HARNESS)); } catch {}

const m = /<pre id="results">([\s\S]*?)<\/pre>/.exec(dom);
if (!m) {
  console.error("no #results in the page — the driver did not finish");
  console.error(dom.slice(0, 1200));
  process.exit(1);
}
const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const { checks, errors } = JSON.parse(unescape(m[1]));

let failed = 0;
for (const c of checks) {
  if (!c.ok) failed++;
  console.log(`${c.ok ? "PASS" : "FAIL"} ${c.name}${c.ok || !c.detail ? "" : `  -> ${c.detail}`}`);
}
if (errors.length) { console.log("\npage errors:"); for (const e of errors) console.log("  " + e); }
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
