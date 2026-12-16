// Drives the real backup page (backup.html loaded with test/backup-harness-mock.js) and writes the
// results as JSON into #results, which test/browser-check.mjs reads from the dumped DOM.
// backup.js exports nothing, so every check goes through the DOM and window.__rpc.
import { run } from "./harness/backup-checks.js";

const out = [];
const errors = [];
const check = (name, ok, detail) => out.push({ name, ok: !!ok, detail: detail == null ? "" : String(detail) });
const $ = (s) => document.querySelector(s);
const text = (s) => ($(s) ? $(s).textContent : "");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const btn = (label) => [...document.querySelectorAll("button")].find((b) => b.textContent.includes(label));

window.addEventListener("error", (e) => errors.push(String(e.message)));
window.addEventListener("unhandledrejection", (e) => errors.push("promise: " + String((e.reason && (e.reason.message || e.reason)) || "")));

function finish() {
  const pre = document.createElement("pre");
  pre.id = "results";
  pre.textContent = JSON.stringify({ checks: out, errors });
  document.body.append(pre);
}

(async () => {
  if (window.frameElement) return; // the phone-width check loads this page again inside an iframe
  await wait(2500); // route(): getSession -> MFA level -> startApp -> refresh + loadAudit
  try { await run({ $, text, wait, check, btn }); }
  catch (e) { errors.push("driver: " + e.message); }
  finish();
})();
