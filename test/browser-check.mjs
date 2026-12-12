// Run: node test/browser-check.mjs   (needs Chrome; not part of npm test)
// Loads the real index.html with test/harness-mock.js (fake Supabase rows, no account, no network),
// drives it with test/harness-driver.js in headless Chrome, and reports what passed.
// Then opens the print samples in test/print-*-sample.html, so a broken module path in their inline
// <script type="module"> shows up here (lint catches it earlier, this proves the page really paints).
// Last, it lays each print sample out at the printed width and checks that no text or table line
// reaches into the page margin.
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

// Load one page in headless Chrome and hand back the dumped DOM.
const dump = (path) => new Promise((resolve, reject) => {
  const args = ["--headless=new", "--disable-gpu", "--no-sandbox", "--virtual-time-budget=30000", "--dump-dom", `http://127.0.0.1:${port}/${path}`];
  const p = spawn(CHROME, args, { stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  p.stdout.on("data", (d) => { out += d; });
  p.stderr.on("data", (d) => { err += d; });
  p.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`chrome exit ${code}\n${err.slice(-800)}`))));
});

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** What a page wrote into <pre id="results">, or null when it did not get that far. */
const results = (page) => {
  const m = /<pre id="results">([\s\S]*?)<\/pre>/.exec(page);
  return m ? JSON.parse(unescape(m[1])) : null;
};

const dom = await dump(HARNESS);
try { unlinkSync(join(root, HARNESS)); } catch {}
const started = results(dom);
if (!started) {
  console.error("no #results in the page — the driver did not finish");
  console.error(dom.slice(0, 1200));
  process.exit(1);
}
const { checks, errors } = started;
const check = (name, ok, detail = "") => checks.push({ name, ok: !!ok, detail: String(detail) });

// ---- print samples: they load ../dom.js, ../report.js and ../checkup-schedule.js by relative path,
// so a wrong path leaves the page blank. Each line names the title it must print and the least rows
// it prints with no URL parameters.
const SAMPLES = [
  { name: "report", file: "test/print-report-sample.html", title: "รายงานลิขสิทธิ์ซอฟต์แวร์", minRows: 100 },
  { name: "checkup", file: "test/print-checkup-sample.html", title: "ใบนัดเข้าตรวจเช็คคอมพิวเตอร์", minRows: 30 },
  { name: "email", file: "test/print-email-sample.html", title: "รายงานอีเมลผู้ใช้งาน", minRows: 80 },
];
// ---- printed layout: the print rules sit in "@media print", so this script turns them on, gives the
// report the printed width ("@page wide" is A4 landscape, 297mm - 2 x 10mm side margins = 277mm) and
// writes every element that sticks out of that box into #results. Such an element lands in the
// margin of the printout, where it is cut off.
const MEASURE = `
(async () => {
  const pre = document.createElement("pre");
  pre.id = "results";
  const done = (data) => { pre.textContent = JSON.stringify(data); document.body.append(pre); };
  try {
    for (const sheet of document.styleSheets)
      for (const rule of sheet.cssRules)
        if (rule.media && rule.media.mediaText === "print") rule.media.mediaText = "all";
    const box = document.getElementById("printReport");
    box.style.width = "277mm";
    // Timers, not fonts.ready or rAF: Chrome's virtual time runs timers out at once, and only that
    // way is the dump taken after the measuring script has answered.
    for (let i = 0; i < 100 && document.readyState !== "complete"; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 500));
    const br = box.getBoundingClientRect();
    const bad = [...box.querySelectorAll("*")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.right > br.right + 1 || r.left < br.left - 1 || el.scrollWidth > el.clientWidth + 1);
    }).map((el) => el.tagName.toLowerCase() + (el.className ? "." + String(el.className).split(" ")[0] : ""));
    // A page is 186mm of content (A4 landscape 210mm minus 2 x 12mm), so a row taller than that has
    // to be cut in two. The other two answers say the CSS still keeps rows whole and repeats headers.
    const PAGE_H = 703;
    const rows = [...box.querySelectorAll("tr")];
    const split = rows.filter((tr) => tr.getBoundingClientRect().height > PAGE_H)
      .map((tr) => [...tr.children].slice(0, 2).map((c) => c.textContent.trim()).join(" ") || "header row");
    done({
      width: Math.round(br.width), rows: rows.length, count: bad.length, bad: bad.slice(0, 3),
      split: split.length, splitRows: split.slice(0, 3),
      headsRepeat: [...box.querySelectorAll("thead")].every((t) => getComputedStyle(t).display === "table-header-group"),
      rowsWhole: rows.every((tr) => getComputedStyle(tr).breakInside === "avoid"),
    });
  } catch (e) { done({ error: String((e && e.message) || e) }); }
})();`;

for (const s of SAMPLES) {
  let page;
  try { page = await dump(s.file); }
  catch (e) { check(`sample ${s.name}: page opens`, false, e.message); continue; }

  const painted = page.includes('<section class="print-page');
  check(`sample ${s.name}: modules load`, painted, painted ? "" : "no .print-page — a module path is broken");

  const rows = (page.match(/<tr\b/g) || []).length;
  check(`sample ${s.name}: prints content (${rows} rows)`, page.includes(s.title) && rows >= s.minRows,
    rows < s.minRows ? `expected at least ${s.minRows} rows` : "report title missing");

  // The same page again, now with the measuring script and at the printed width.
  const file = `_print-${s.name}.html`;
  writeFileSync(join(root, file), readFileSync(join(root, s.file), "utf8").replace("</body>", `<script>${MEASURE}</script>\n</body>`));
  let printed = null;
  try { printed = results(await dump(file)); }
  catch (e) { printed = { error: e.message }; }
  finally { try { unlinkSync(join(root, file)); } catch {} }

  check(`sample ${s.name}: print fits the page (${printed && printed.width ? `${printed.width}px wide, ${printed.rows} rows` : "no measurement"})`,
    !!printed && printed.count === 0,
    !printed ? "the measuring script did not answer" : printed.error || (printed.count ? `${printed.bad.join(", ")} past the 277mm content box` : ""));

  check(`sample ${s.name}: page breaks keep rows whole`,
    !!printed && printed.split === 0 && printed.headsRepeat && printed.rowsWhole,
    !printed ? "the measuring script did not answer" : printed.error || (printed.split ? `${printed.split} row(s) taller than one page, so they are cut: ${printed.splitRows.join(", ")}`
      : !printed.headsRepeat ? "a table header would not repeat on the next page"
        : !printed.rowsWhole ? "a row could be cut in half (break-inside is not avoid)" : ""));
}
server.close();

let failed = 0;
for (const c of checks) {
  if (!c.ok) failed++;
  console.log(`${c.ok ? "PASS" : "FAIL"} ${c.name}${c.ok || !c.detail ? "" : `  -> ${c.detail}`}`);
}
if (errors.length) { console.log("\npage errors:"); for (const e of errors) console.log("  " + e); }
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
