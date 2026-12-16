// Run: node test/test-drawer-export.mjs   (or npm test)
// Smoke test for the two biggest modules split out of app.js: opening the machine drawer and the
// export dialog must build their DOM with the deps app.js passes (no missing helper, no bad selector).
import assert from "node:assert/strict";
import { installDom, all } from "./fake-dom.mjs";
import { C, badge, createState, icon, noop, toastSpy, usbStatus } from "./fake-app.mjs";

const { el } = installDom();
const { h } = await import("../dom.js");
const { createDrawer } = await import("../drawer.js");
const { createExportImport } = await import("../export-import.js");

const machine = {
  id: "SN-1", hostname: "PC-1", info: { owner_name: "สมชาย", department: "ไอที", updated_by: "admin", updated_at: "2026-12-01" },
  usb: { enabled: true, blocked_count: 0, last_seen: new Date().toISOString(), allowed: [] },
  pc: { last_seen: new Date().toISOString(), updated_at: "v1" },
  inv: { data: { hardware: { manufacturer: "Dell", model: "XPS", cpuName: "i7", totalRAM: "16 GB", osCaption: "Windows 11 Pro" }, disks: [], security: {}, risks: [] } },
};
const state = createState({
  inv: new Map([["SN-1", { data: machine.inv.data, version: "v1" }]]),
  pcs: [machine.pc], info: [machine.info],
});
const machines = () => [machine];
const toast = toastSpy();

// Fake Supabase query chain for the AdminFix tab: from().select().eq().order().limit() resolves to the rows.
const fixRows = [{ run_at: "2026-12-16T09:00:00Z", run_by: "it", findings_before: 3, findings_after: 0,
  actions: [{ kind: "CreateAdmin", target: "itadmin", ok: true }, { kind: "Demote", target: "somchai", ok: false }] }];
let fixResult = { data: fixRows, error: null };
const fakeClient = { from: () => { const q = { select: () => q, eq: () => q, order: () => q, limit: async () => fixResult }; return q; } };
const tick = () => new Promise(r => setTimeout(r, 0));

const drawer = createDrawer({
  $: (s) => el(s), CATEGORIES: [{ key: "hardware", label: "ฮาร์ดแวร์", icon: "cpu" }],
  OWNER_FIELDS: [["first_name", "ชื่อ"], ["department", "แผนก"]], badge, h, machines, state, toast,
  buildTimeline: () => [], ownerTimeline: () => [], client: fakeClient, copyText: noop, decryptPayload: async () => "{}",
  createDeviceScene: () => ({ setScreen: noop, dispose: noop }), fmtDate: () => "1 ธ.ค. 2569", icon,
  label: (k) => k, liveTime: () => "—", refresh: noop, securityChecklist: () => ({ score: 80, passed: 4, known: 5, grade: { tone: "ok", label: "ดี" }, items: [] }),
  serialLine: (id) => h("div", { class: "serial" }, id), syncScenes: noop, thaiShortDate: () => "1 ธ.ค. 2569",
  thaiTime: () => "09:00 น.", tone: () => "", unlock: noop, usbStatus, exportMachines: noop, openExport: noop, requestScan: noop,
  AGENT_BADGE: { online: ["ออนไลน์", "ok"], offline: ["ออฟไลน์", "bad"], unknown: ["ยังไม่เปิด", ""] },
  SCAN_BUTTON: { idle: ["สแกนตอนนี้", false], waiting: ["รอ", false], scanning: ["กำลังสแกน", true], failed: ["ลองใหม่", false] },
  SCAN_HINT: "hint", agentOf: () => "online", scanOf: () => "idle",
});

// Opens the AdminFix tab for SN-1 with the given query result; returns the loading and final body text.
const openAdminFix = async (result) => {
  fixResult = result;
  drawer.clearHistory();
  drawer.closeDrawer();
  drawer.openDrawer("SN-1");
  state.tab = "adminfix"; state.drawerVersion = null; drawer.renderDrawer();
  const loading = el("#dBody").textContent;
  await tick();
  return { loading, text: el("#dBody").textContent };
};

drawer.openDrawer("SN-1");
const panel = el("#drawerPanel");
assert.ok(panel.children.length >= 3, "drawer shell built (head, tabs, body)");
assert.equal(el("#dTitle").textContent, "PC-1", "title shows the hostname");
assert.equal(el("#dTabs").children.length, 9, "overview + adminfix + history + 4 inventory tabs + raw + the ink bar");
assert.ok(el("#dBody").children.length >= 1, "overview pane rendered");
assert.match(el("#dBody").textContent, /สเปกเครื่อง/);
assert.equal(el("#ownerForm").elements.first_name.value, "", "owner form filled from machine_info");
assert.equal(drawer.current().id, "SN-1", "current() finds the open machine");
const okFix = await openAdminFix({ data: fixRows, error: null });
assert.match(okFix.loading, /กำลังโหลด/, "AdminFix tab fetches on open");
assert.match(okFix.text, /ปัญหา 3 → 0/, "AdminFix run shows findings before -> after");
assert.match(okFix.text, /สร้างบัญชี admin \(itadmin\)/, "action kind is translated");
assert.match(okFix.text, /เอาออกจาก Administrators \(somchai\) — ไม่สำเร็จ/, "failed action is marked");
assert.match(okFix.text, /1 ธ.ค. 2569 09:00 น\./, "run time uses thaiShortDate + thaiTime");

// error state: a failed query shows the message instead of the run list
const errFix = await openAdminFix({ data: null, error: { message: "permission denied" } });
assert.match(errFix.loading, /กำลังโหลด/, "AdminFix fetches again after the cache is cleared");
assert.match(errFix.text, /โหลดไม่สำเร็จ: permission denied/, "AdminFix error state shows the server message");

// null findings: no "null" in the badge, the rest of the run still shows
const runWith = (findings, actions = [{ kind: "FixUac", target: "", ok: true }]) => ({ run_at: "2026-12-16T09:00:00Z", run_by: "it", ...findings, actions });
const nullFix = await openAdminFix({ data: [runWith({ findings_before: null, findings_after: null })], error: null });
assert.doesNotMatch(nullFix.text, /null/, "null findings never show as text");
assert.equal(el("#dBody").querySelectorAll(".badge").length, 0, "both findings null -> no badge");
assert.match(nullFix.text, /ตั้งค่า UAC/, "actions still show");
assert.match(nullFix.text, /โดย it/, "run_by still shows");

// one side null keeps the number that is known
const onlyAfter = await openAdminFix({ data: [runWith({ findings_before: null, findings_after: 2 })], error: null });
assert.match(onlyAfter.text, /ปัญหา \? → 2/, "null before shows ? and keeps after");
assert.doesNotMatch(onlyAfter.text, /null/);
const onlyBefore = await openAdminFix({ data: [runWith({ findings_before: 3, findings_after: null })], error: null });
assert.match(onlyBefore.text, /ปัญหา 3 → \?/, "null after shows ? and keeps before");
assert.doesNotMatch(onlyBefore.text, /null/);
assert.ok(el("#dBody").querySelectorAll(".badge")[0].classList.contains("warn"), "unknown after count is not a pass");

// findings_after as the string "0" still counts as zero (ok tone)
const strZero = await openAdminFix({ data: [{ ...fixRows[0], findings_before: "2", findings_after: "0" }], error: null });
assert.match(strZero.text, /ปัญหา 2 → 0/);
const zeroBadge = el("#dBody").querySelectorAll(".badge")[0];
assert.ok(zeroBadge.classList.contains("ok"), "string \"0\" gets the ok tone, not warn");
assert.ok(!zeroBadge.classList.contains("warn"));

// a run with no actions says so instead of an empty list
const noActions = await openAdminFix({ data: [{ ...fixRows[0], actions: [] }], error: null });
assert.match(noActions.text, /ไม่ได้แก้รายการใด/, "a run with no actions shows its own text");

// empty state: no runs yet
const emptyFix = await openAdminFix({ data: [], error: null });
assert.match(emptyFix.text, /ยังไม่เคยรัน AdminFix บนเครื่องนี้/, "AdminFix empty state has its own text");

state.tab = "overview";
drawer.closeDrawer();
assert.equal(state.openId, null, "closeDrawer clears the selection");

// ---------------------------------------------------------------- export dialog
const exportImport = createExportImport({
  $: (s) => el(s), C, SORTS: { name: noop }, SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "k",
  assetXlsx: async () => new Uint8Array([1]), cardEntry: (m) => ({ text: m.hostname.toLowerCase() }), client: {},
  h, icon: (n) => h("span", { class: "ico" }, n), machines, parseImportFile: async () => ({}), refresh: noop,
  relTime: () => "—", state, templateXlsx: async () => new Uint8Array([1]), toast,
  unlock: noop, uploadMachine: async () => {}, yieldToUi: async () => {}, zip: async () => new Uint8Array([1]),
});

exportImport.openExport();
const exportPanel = el("#exportPanel");
assert.ok(exportPanel.children.length >= 3, "export dialog built (heading, tools, list, footer)");
assert.match(exportPanel.textContent, /ส่งออกข้อมูลเครื่องเป็น Excel/);
assert.match(exportPanel.textContent, /เลือก 0 จาก 1 เครื่อง/, "one machine is exportable");
assert.equal(all(exportPanel, "label").length, 1, "one pick row per machine");
exportImport.closeExport();

state.key = null;
exportImport.openExport();
assert.match(el("#exportPanel").textContent, /ต้องปลดล็อคข้อมูลเครื่องก่อน/, "locked export asks for the passphrase");
state.key = {};

console.log("test-drawer-export: all passed");
