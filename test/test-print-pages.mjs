// Run: node test/test-print-pages.mjs   (or npm test)
// print-pages.js was split out of app.js. This drives createPrintPages() with fake deps, so the
// three reports are still checked end to end: pages built, sections numbered, rows counted, the
// print dialog asked for once, the document title restored, and the "nothing to print" path.
import assert from "node:assert/strict";
import { installDom, all } from "./fake-dom.mjs";

const { doc, calls, el } = installDom({ title: "ชื่อเดิมของแท็บ" });

// dom.js, report.js and print-pages.js need the fake DOM in place, so import them after installDom().
const { h } = await import("../dom.js");
const { printHead, printStats, printNote, printSection, printMachineList } = await import("../report.js");
const { thaiDate, thaiShortDate, thaiTime } = await import("../checkup-schedule.js");
const { createPrintPages } = await import("../print-pages.js");

// ---------------------------------------------------------------- fake app state + helpers
const toasts = [];
const state = { key: {} }; // unlocked
const machines = () => [
  { id: "SN-1", hostname: "PC-1", info: { owner_name: "สมชาย ใจดี", department: "ฝ่ายไอที" }, inv: { data: { hardware: { osCaption: "Windows 10 Pro" } } }, pc: { last_seen: null } },
  { id: "SN-2", hostname: "PC-2", info: {}, inv: { data: { hardware: { osCaption: "Windows 11 Pro" } } }, pc: { last_seen: null } },
];

// Fixtures the fake licenseData() / emailData() hand back (the real ones read decrypted rows).
const fixtures = { license: null, email: null };

const printer = createPrintPages({
  $: (sel) => el(sel), h, state, machines,
  checkupSettings: () => ({ slotMin: 30 }),
  licenseData: () => fixtures.license,
  emailData: () => fixtures.email,
  groupStats: (g) => ({ emails: g.rows.length, machines: new Set(g.rows.map((r) => r.id)).size, departments: new Set(g.rows.map((r) => r.department)).size }),
  ownerName: (info) => info?.owner_name || "ยังไม่ระบุ",
  personCell: (r) => (r.name ? r.name : "ยังไม่ระบุ"),
  emailCells: (r) => [r.email, r.hostname],
  EMAIL_HEAD: ["อีเมล", "ชื่อเครื่อง"],
  toast: (msg) => toasts.push(msg),
  thaiDate, thaiShortDate, thaiTime,
  printHead, printStats, printNote, printSection, printMachineList,
});

const report = () => el("#printReport");
const sections = () => report().children.filter((c) => c.className?.includes("print-page"));
const reset = () => { report().replaceChildren(); calls.print = 0; toasts.length = 0; doc.title = "ชื่อเดิมของแท็บ"; };

// ---------------------------------------------------------------- 1. check-up appointment slips
printer.printCheckup([{ date: new Date(2026, 11, 7), items: [
  { at: new Date(2026, 11, 7, 9, 0), owner: "สมชาย ใจดี", hostname: "PC-1", id: "SN-1", lastScan: null },
  { at: new Date(2026, 11, 7, 9, 30), owner: "", hostname: "PC-2", id: "SN-2", lastScan: new Date(2026, 10, 1) },
] }]);
assert.equal(calls.print, 1, "asks the browser for the print dialog once");
assert.equal(doc.title, "ชื่อเดิมของแท็บ", "document title restored (it is the default PDF file name)");
assert.equal(sections().length, 1, "one page per visit day");
const slip = sections()[0];
assert.equal(slip.className, "print-page print-wide");
assert.equal(all(slip, "h1")[0].textContent, "ใบนัดเข้าตรวจเช็คคอมพิวเตอร์");
assert.deepEqual(all(slip, "th").slice(0, 3).map((t) => t.textContent), ["ลำดับ", "เวลาเข้าตรวจ", "ชื่อเจ้าของเครื่อง"]);
const slipRows = all(slip, "tbody")[0].children;
assert.equal(slipRows.length, 2, "one row per machine in the visit");
assert.equal(slipRows[0].children.length, 7, "number + time, owner, machine, serial, last scan, signature");
assert.equal(slipRows[0].children[0].textContent, "1", "running number column");
assert.equal(slipRows[0].children[2].textContent, "สมชาย ใจดี");
assert.equal(slipRows[0].children[3].textContent, "PC-1");
assert.equal(slipRows[0].children[4].textContent, "SN-1");
assert.equal(slipRows[0].children[5].textContent, "ยังไม่เคยสแกน");
assert.equal(slipRows[1].children[2].textContent, "-", "no owner shows a dash");
assert.ok(all(slip, "div").some((d) => d.className === "print-sign"), "signature block present");
reset();

// Two visit days -> two pages.
printer.printCheckup([
  { date: new Date(2026, 11, 7), items: [{ at: new Date(2026, 11, 7, 9, 0), owner: "ก", hostname: "PC-1", id: "SN-1", lastScan: null }] },
  { date: new Date(2026, 11, 8), items: [{ at: new Date(2026, 11, 8, 9, 0), owner: "ข", hostname: "PC-2", id: "SN-2", lastScan: null }] },
]);
assert.equal(sections().length, 2, "two visit days, two slips");
reset();

// Nothing scheduled: a toast, no print, no pages.
printer.printCheckup([]);
assert.equal(calls.print, 0, "no print dialog for an empty schedule");
assert.match(toasts.at(-1), /ยังไม่มีนัดตรวจเช็ค/);
assert.equal(sections().length, 0);
reset();

// ---------------------------------------------------------------- 2. email report
fixtures.email = {
  groups: [{ domain: "company.co.th", rows: [
    { email: "a@company.co.th", name: "สมชาย", nickname: "", department: "ฝ่ายไอที", id: "SN-1", hostname: "PC-1", lastScan: null },
    { email: "b@company.co.th", name: "", nickname: "บี", department: "ฝ่ายขาย", id: "SN-2", hostname: "PC-2", lastScan: null },
  ] }],
  missing: [{ id: "SN-3", hostname: "PC-3", info: {}, pc: null, inv: null }],
  noEmail: [{ id: "SN-4", hostname: "PC-4", info: { owner_name: "ปิยะ" }, pc: { last_seen: null }, inv: { data: {} } }],
};
printer.printEmails();
assert.equal(calls.print, 1);
assert.equal(sections().length, 3, "summary + one page per domain + the missing-machines page");
const summary = sections()[0];
assert.match(all(summary, "h1")[0].textContent, /รายงานอีเมลผู้ใช้งาน แยกตามโดเมน/);
const domainPage = sections()[1];
assert.equal(all(domainPage, "h1")[0].textContent, "อีเมล @company.co.th");
const emailRows = all(domainPage, "tbody")[0].children;
assert.equal(emailRows.length, 2);
assert.deepEqual(emailRows[0].children.slice(1).map((c) => c.textContent), ["a@company.co.th", "PC-1"]);
const missingPage = sections()[2];
assert.match(all(missingPage, "h1")[0].textContent, /เครื่องที่ไม่มีข้อมูลอีเมล/);
assert.match(missingPage.textContent, /ยังไม่เคยสแกนด้วย ITAssetChecker/);
assert.match(missingPage.textContent, /สแกนแล้ว ไม่พบอีเมล/);
reset();

// Locked and no emails at all: toast, no print.
fixtures.email = { groups: [], missing: [], noEmail: [] };
printer.printEmails();
assert.equal(calls.print, 0);
assert.match(toasts.at(-1), /ยังไม่พบอีเมล/);
reset();

// ---------------------------------------------------------------- 3. licence report
fixtures.license = {
  scanned: machines(),
  rows: [
    { m: machines()[0], issues: [{ key: "windows", label: "Windows 10 หมดซัพพอร์ต", sev: "bad" }] },
    { m: machines()[1], issues: [{ key: "license", label: "Office ไม่มีลิขสิทธิ์", sev: "bad" }] },
  ],
  apps: [{ key: "autocad", name: "AutoCAD 2024", publisher: "Autodesk",
    machines: [{ owner: "สมชาย ใจดี", hostname: "PC-1", status: "unchecked" }],
    open: [{ owner: "สมชาย ใจดี", hostname: "PC-1", status: "unchecked" }] }],
};
printer.printLicenses();
assert.equal(calls.print, 1);
assert.equal(sections().length, 1, "licence report is one long page");
const lic = sections()[0];
assert.match(all(lic, "h1")[0].textContent, /รายงานลิขสิทธิ์ซอฟต์แวร์/);
assert.deepEqual(all(lic, "h2").map((n) => n.textContent), [
  "1. Windows ที่หมดซัพพอร์ตหรือควรอัปเกรด",
  "2. เครื่องที่พบปัญหาลิขสิทธิ์ซอฟต์แวร์",
  "3. โปรแกรมที่ยังต้องตรวจสอบลิขสิทธิ์ (ไม่รวมเครื่องที่ยืนยันว่ามีลิขสิทธิ์แล้ว)",
]);
assert.match(lic.textContent, /Windows 10 หมดซัพพอร์ต/);
assert.match(lic.textContent, /Office ไม่มีลิขสิทธิ์/);
assert.match(lic.textContent, /AutoCAD 2024/);
assert.match(lic.textContent, /สมชาย ใจดี · PC-1/, "owner name before the hostname in the app list");
assert.match(lic.textContent, /Windows 10 Pro/);
reset();

// Nothing to report: toast, no print.
fixtures.license = { scanned: [], rows: [], apps: [] };
printer.printLicenses();
assert.equal(calls.print, 0);
assert.match(toasts.at(-1), /ไม่พบปัญหาลิขสิทธิ์/);
reset();

// Locked browser: the toast asks for the passphrase instead.
state.key = null;
printer.printLicenses();
assert.match(toasts.at(-1), /ปลดล็อคข้อมูลเครื่องก่อน/);
state.key = {};

console.log("test-print-pages: all passed");
