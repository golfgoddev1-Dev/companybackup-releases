// Run: node test/test-pages.mjs   (or npm test)
// The page modules were split out of app.js. This builds each one with fake deps and renders it,
// so a broken split (missing dep, renamed helper, wrong selector) fails here instead of in the UI.
import assert from "node:assert/strict";
import { installDom, all } from "./fake-dom.mjs";

const { el } = installDom();
const { h } = await import("../report.js");
const { createFleetPage } = await import("../pages/fleet.js");
const { createCheckupPage } = await import("../pages/checkup.js");
const { createEmailsPage } = await import("../pages/emails.js");
const { createLicensesPage } = await import("../pages/licenses.js");
const { createScanPage } = await import("../pages/scan.js");

const C = { ok: "#0f0", warn: "#ff0", bad: "#f00", idle: "#999", accent: "#0ff" };
const state = {
  filter: "all", sort: "status", query: "", page: "fleet", pcs: [], info: [], inv: new Map(),
  scans: new Map(), agents: new Map(), scanBusy: new Set(), scanRun: null, key: {}, scansReady: true,
  swLic: new Map(), swLicReady: true, openApp: null, showLicensed: false, openId: null, tab: "overview",
  drawerVersion: null, blocks: [], pending: [], revokes: [], infoReady: true,
};
const list = [
  { id: "SN-1", hostname: "PC-1", info: { owner_name: "สมชาย", department: "ไอที" }, usb: { enabled: true, blocked_count: 0, last_seen: new Date().toISOString() }, pc: { last_seen: new Date().toISOString(), updated_at: "v1" }, inv: { data: { hardware: {} } } },
  { id: "SN-2", hostname: "PC-2", info: {}, usb: null, pc: null, inv: null },
];
const machines = () => list;
const badge = (text, tone = "") => h("span", { class: `badge ${tone}` }, text);
const usbStatus = () => ({ key: "locked", label: "ล็อคอยู่", short: "ล็อคอยู่", dot: "online", tone: "ok", color: C.ok, rank: 3 });
const noop = () => {};
const toasts = [];
const toast = (m) => toasts.push(m);

// ---------------------------------------------------------------- fleet
const fleet = createFleetPage({
  $: (s) => el(s), C, state, h, badge, machines, usbStatus, icon: (n) => h("span", { class: "ico" }, n),
  FILTERS: [{ key: "all", label: "ทั้งหมด", test: () => true }, { key: "none", label: "ไม่มีโปรแกรมล็อค", test: (m) => !m.usb }],
  SORTS: { status: noop, name: noop, owner: noop, recent: noop },
  ageSeconds: () => 0, countUp: (node, v) => { node.textContent = v; }, healthBadge: () => null,
  healthIssues: () => [], healthSeverity: () => null, lastActivity: () => 0, liveOnlineBadge: () => null,
  liveTime: () => "—", openDrawer: noop, ownerLine: (m) => h("div", { class: "owner" }, m.info?.owner_name || "—"),
  relTime: () => "—", rerender: noop, searchText: (m) => m.hostname, serialLine: (id) => h("div", { class: "serial" }, id),
  specLine: () => null, updateRelTimes: noop, duplicateBadge: () => null, outdatedBadge: () => null, getScene: () => null,
});
fleet.renderKpis(list);
fleet.renderChips(list);
fleet.renderGrid(list, false);
fleet.renderHero(list);
assert.equal(el("#kpis").children.length, 7, "one KPI card per KPI_DEFS entry");
assert.equal(el("#chips").children.length, 2, "one chip per filter");
assert.equal(el("#grid").children.length, 2, "one card per machine");
assert.equal(el("#grid").children[0].className, "card glass");
assert.match(el("#heroSub").textContent, /2 เครื่อง/);
assert.equal(fleet.visibleMachines(list).length, 2, "no filter, no query: everything visible");

// ---------------------------------------------------------------- check-up
const visit = { date: new Date(2026, 11, 7), items: [{ at: new Date(2026, 11, 7, 9, 0), owner: "สมชาย", hostname: "PC-1", id: "SN-1", lastScan: null, dueAt: new Date(2026, 11, 1), status: "overdue" }] };
const checkup = createCheckupPage({
  $: (s) => el(s), CHECKUP_DEFAULTS: { cycleDays: 90, aheadDays: 30, groupDays: 7, startTime: "09:00", endTime: "16:30", slotMin: 30 },
  badge, buildSchedule: () => ({ due: [{ status: "overdue" }], visits: [visit] }), client: {}, h, machines, state,
  thaiDate: () => "วันจันทร์ที่ 7 ธันวาคม 2569", thaiShortDate: () => "7 ธ.ค. 2569", thaiTime: () => "09:00 น.",
  toast, printCheckup: noop,
});
state.page = "checkup";
checkup.renderCheckup(list);
assert.equal(el("#checkupCount").textContent, "1", "due count in the nav chip");
assert.equal(el("#checkupList").children.length, 1, "one section per visit day");
assert.match(el("#checkupSummary").textContent, /เลยกำหนด/);
assert.equal(checkup.checkupSettings().cycleDays, 90, "defaults when nothing is stored");

// ---------------------------------------------------------------- emails
const emails = createEmailsPage({
  $: (s) => el(s), h, state, thaiShortDate: () => "7 ธ.ค. 2569",
  groupEmails: () => [{ domain: "company.co.th", rows: [{ email: "a@company.co.th", id: "SN-1", hostname: "PC-1", department: "ไอที", name: "สมชาย", nickname: "", lastScan: null, sources: ["Windows"], windowsUsers: ["user"] }] }],
  groupStats: () => ({ emails: 1, machines: 1, departments: 1 }),
});
state.page = "emails";
emails.renderEmails(list);
assert.equal(el("#emailsList").children.length, 1, "one section per domain");
assert.match(el("#emailsSummary").textContent, /@company\.co\.th 1 อีเมล/);
assert.deepEqual(emails.emailCells({ email: "a@b.c", name: "", department: "", jobTitle: "", hostname: "PC", id: "SN", sources: [], windowsUsers: [], lastScan: null }).slice(0, 2), ["a@b.c", "ยังไม่ระบุ"]);

// ---------------------------------------------------------------- licences
const licenses = createLicensesPage({
  $: (s) => el(s), badge, h, machines, state, toast, showBanner: noop, client: {}, searchText: (m) => m.hostname,
  openDrawer: noop, licenseIssues: () => [{ key: "windows", label: "Windows 10 หมดซัพพอร์ต", sev: "bad" }],
  appsToVerify: () => [{ key: "autocad", name: "AutoCAD", publisher: "Autodesk", machines: [], open: [] }],
});
state.page = "licenses";
licenses.renderLicenses(list);
assert.equal(el("#licensesList").children.length, 1, "problem machines (an app with nothing open is hidden)");
assert.match(el("#licensesSummary").textContent, /Windows หมดซัพพอร์ต 1 เครื่อง/);
assert.equal(licenses.licenseData(list).rows.length, 1, "only the machine with decrypted inventory is checked");

// ---------------------------------------------------------------- scan
const scan = createScanPage({
  $: (s) => el(s), C, SCAN_GIVE_UP_MS: 600000, badge, h, machines, state, toast, refresh: noop,
  relTime: () => "—", openDrawer: noop, current: () => list[0], getScene: () => null,
});
state.page = "scan";
scan.renderScanPage(list);
assert.equal(el("#scanOnlineCount").textContent, "0", "no agent heartbeat yet");
assert.equal(el("#scanTable").children.length, 2, "header + body");
assert.equal(el("#scanTable").children[1].children.length, 2, "one row per machine");
assert.equal(el("#scanAllBtn").disabled, true, "nothing online: the bulk button stays disabled");

console.log("test-pages: all passed");
