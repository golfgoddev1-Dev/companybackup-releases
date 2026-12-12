// Shared fixtures for the page render tests. One copy of the fake deps means a module that grows a
// new dep is fixed in one place, not in every test that builds the page.
import { h } from "../report.js";

export const C = { ok: "#0f0", warn: "#ff0", bad: "#f00", idle: "#999", accent: "#0ff" };
export const noop = () => {};
export const badge = (text, tone = "") => h("span", { class: `badge ${tone}` }, text);
export const icon = (name) => h("span", { class: "ico" }, name);
export const usbStatus = () => ({ key: "locked", label: "ล็อคอยู่", short: "ล็อคอยู่", dot: "online", tone: "ok", color: C.ok, rank: 3 });

/** The live state object app.js keeps, with the fields the pages read. */
export function createState(over = {}) {
  return {
    filter: "all", sort: "status", query: "", page: "fleet", pcs: [], info: [], inv: new Map(),
    scans: new Map(), agents: new Map(), scanBusy: new Set(), scanRun: null, key: {}, scansReady: true,
    swLic: new Map(), swLicReady: true, openApp: null, showLicensed: false, openId: null, tab: "overview",
    drawerVersion: null, blocks: [], pending: [], revokes: [], infoReady: true,
    ...over,
  };
}

/** A toast that records its messages: `toast.calls` lists them. */
export function toastSpy() {
  const calls = [];
  const toast = (m) => calls.push(m);
  toast.calls = calls;
  return toast;
}

/** Two machines: one fully reported, one barely started. */
export const sampleMachines = () => [
  { id: "SN-1", hostname: "PC-1", info: { owner_name: "สมชาย", department: "ไอที" },
    usb: { enabled: true, blocked_count: 0, last_seen: new Date().toISOString() },
    pc: { last_seen: new Date().toISOString(), updated_at: "v1" }, inv: { data: { hardware: {} } } },
  { id: "SN-2", hostname: "PC-2", info: {}, usb: null, pc: null, inv: null },
];

/** Decrypted inventory for one machine, shaped like what ITAssetChecker uploads. */
export const sampleInventory = (osCaption, emailUser) => ({
  hardware: { manufacturer: "Dell", model: "XPS", cpuName: "i7", totalRAM: "16 GB", osCaption },
  disks: [], security: {}, risks: [],
  emailAccounts: emailUser ? [{ email: `${emailUser}@company.co.th`, source: "Windows", windowsUser: "user" }] : [],
});
