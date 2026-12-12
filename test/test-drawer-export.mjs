// Run: node test/test-drawer-export.mjs   (or npm test)
// Smoke test for the two biggest modules split out of app.js: opening the machine drawer and the
// export dialog must build their DOM with the deps app.js passes (no missing helper, no bad selector).
import assert from "node:assert/strict";
import { installDom, all } from "./fake-dom.mjs";

const { el } = installDom();
const { h } = await import("../report.js");
const { createDrawer } = await import("../drawer.js");
const { createExportImport } = await import("../export-import.js");

const C = { ok: "#0f0", warn: "#ff0", bad: "#f00", idle: "#999", accent: "#0ff" };
const machine = {
  id: "SN-1", hostname: "PC-1", info: { owner_name: "สมชาย", department: "ไอที", updated_by: "admin", updated_at: "2026-12-01" },
  usb: { enabled: true, blocked_count: 0, last_seen: new Date().toISOString(), allowed: [] },
  pc: { last_seen: new Date().toISOString(), updated_at: "v1" },
  inv: { data: { hardware: { manufacturer: "Dell", model: "XPS", cpuName: "i7", totalRAM: "16 GB", osCaption: "Windows 11 Pro" }, disks: [], security: {}, risks: [] } },
};
const state = {
  openId: null, tab: "overview", drawerVersion: null, key: {}, infoReady: true, scansReady: true,
  scans: new Map(), agents: new Map(), inv: new Map([["SN-1", { data: machine.inv.data, version: "v1" }]]),
  pcs: [machine.pc], info: [machine.info], swLic: new Map(), swLicReady: true, openApp: null, showLicensed: false,
};
const machines = () => [machine];
const badge = (text, tone = "") => h("span", { class: `badge ${tone}` }, text);
const usbStatus = () => ({ key: "locked", label: "ล็อคอยู่", short: "ล็อคอยู่", dot: "online", tone: "ok", color: C.ok, rank: 3 });
const noop = () => {};
const toasts = [];

const drawer = createDrawer({
  $: (s) => el(s), CATEGORIES: [{ key: "hardware", label: "ฮาร์ดแวร์", icon: "cpu" }],
  OWNER_FIELDS: [["first_name", "ชื่อ"], ["department", "แผนก"]], badge, h, machines, state, toast: (m) => toasts.push(m),
  buildTimeline: () => [], ownerTimeline: () => [], client: {}, copyText: noop, decryptPayload: async () => "{}",
  createDeviceScene: () => ({ setScreen: noop, dispose: noop }), fmtDate: () => "1 ธ.ค. 2569", icon: (n) => h("span", { class: "ico" }, n),
  label: (k) => k, liveTime: () => "—", refresh: noop, securityChecklist: () => ({ score: 80, passed: 4, known: 5, grade: { tone: "ok", label: "ดี" }, items: [] }),
  serialLine: (id) => h("div", { class: "serial" }, id), syncScenes: noop, thaiShortDate: () => "1 ธ.ค. 2569",
  thaiTime: () => "09:00 น.", tone: () => "", unlock: noop, usbStatus, exportMachines: noop, openExport: noop, requestScan: noop,
  AGENT_BADGE: { online: ["ออนไลน์", "ok"], offline: ["ออฟไลน์", "bad"], unknown: ["ยังไม่เปิด", ""] },
  SCAN_BUTTON: { idle: ["สแกนตอนนี้", false], waiting: ["รอ", false], scanning: ["กำลังสแกน", true], failed: ["ลองใหม่", false] },
  SCAN_HINT: "hint", agentOf: () => "online", scanOf: () => "idle",
});

drawer.openDrawer("SN-1");
const panel = el("#drawerPanel");
assert.ok(panel.children.length >= 3, "drawer shell built (head, tabs, body)");
assert.equal(el("#dTitle").textContent, "PC-1", "title shows the hostname");
assert.equal(el("#dTabs").children.length, 8, "overview + history + 4 inventory tabs + raw + the ink bar");
assert.ok(el("#dBody").children.length >= 1, "overview pane rendered");
assert.match(el("#dBody").textContent, /สเปกเครื่อง/);
assert.equal(el("#ownerForm").elements.first_name.value, "", "owner form filled from machine_info");
assert.equal(drawer.current().id, "SN-1", "current() finds the open machine");
drawer.closeDrawer();
assert.equal(state.openId, null, "closeDrawer clears the selection");

// ---------------------------------------------------------------- export dialog
const exportImport = createExportImport({
  $: (s) => el(s), C, SORTS: { name: noop }, SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "k",
  assetXlsx: async () => new Uint8Array([1]), cardEntry: (m) => ({ text: m.hostname.toLowerCase() }), client: {},
  h, icon: (n) => h("span", { class: "ico" }, n), machines, parseImportFile: async () => ({}), refresh: noop,
  relTime: () => "—", state, templateXlsx: async () => new Uint8Array([1]), toast: (m) => toasts.push(m),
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
