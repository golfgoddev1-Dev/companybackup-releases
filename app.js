import { createDeviceScene } from "./scene3d.js";
import { createUsbModel, createCalendarModel, createEnvelopeModel, createLicenseModel } from "./models3d.js";
import { assetXlsx, zip, templateXlsx } from "./xlsx.js";
import { isV2, decryptV2, importPrivateKey } from "./crypto-v2.js";
import { parseImportFile, uploadMachine } from "./import.js";
import { buildSchedule, DEFAULTS as CHECKUP_DEFAULTS, thaiDate, thaiShortDate, thaiTime } from "./checkup-schedule.js";
import { groupEmails, groupStats, ownerName } from "./email-groups.js";
import { healthIssues, healthSeverity, securityChecklist } from "./health.js";
import { adminIssues } from "./admin-status.js";
import { APPROVED_ADMINS } from "./config.js";
import { licenseIssues, appsToVerify } from "./license-rules.js";
import { buildTimeline, ownerTimeline } from "./history.js";
import { SCAN_GIVE_UP_MS, AGENT_OFFLINE_MS } from "./scan-state.js";
import { h } from "./dom.js";
import { printHead, printStats, printNote, printSection, printMachineList } from "./report.js";
import { createPrintPages } from "./print-pages.js";
import { createFleetPage } from "./pages/fleet.js";
import { createCheckupPage } from "./pages/checkup.js";
import { createEmailsPage } from "./pages/emails.js";
import { createLicensesPage } from "./pages/licenses.js";
import { createScanPage } from "./pages/scan.js";
import { createDrawer } from "./drawer.js";
import { createExportImport } from "./export-import.js";
import { icon } from "./icons.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY, PBKDF2_SALT, PBKDF2_ITERATIONS } from "./config.js";
const OFFLINE_AFTER_SEC = 90; // UsbGuard heartbeat is every 30s; three missed beats = offline
const POLL_MS = 60000; // every poll is ~5 API calls, each one a Supabase log line; Realtime covers the urgent events
// Polls fetch only what the fleet view shows; the encrypted inventory (tens of KB per PC)
// is fetched separately, only for rows whose updated_at changed, and only while unlocked.
const LIST_COLUMNS = {
  usbguard_machines: "machine_id,hostname,enabled,blocked_count,last_reason,last_seen,allowed,agent_version,other_hostname,other_seen,must_offline",
  computers: "machine_id,hostname,last_seen,updated_at",
  machine_info: "machine_id,owner_name,first_name,last_name,nickname,department,job_title,updated_at,updated_by",
};
// Owner fields as typed in ITAssetChecker / the drawer form; owner_name is composed from them server-side.
const OWNER_FIELDS = [["first_name", "ชื่อ"], ["last_name", "นามสกุล"], ["nickname", "ชื่อเล่น"], ["department", "แผนก"], ["job_title", "ตำแหน่ง"]];
const PAYLOAD_COLUMNS = "machine_id,updated_at,payload_enc,payload_iv";
const PAYLOAD_BATCH = 40; // ids per request: keeps the ?machine_id=in.(...) URL short

const client = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const C = { ok: "#3fb950", warn: "#d29922", bad: "#f85149", idle: "#6b7482", accent: "#ffb224" };

const state = {
  usb: [], pcs: [], info: [], infoReady: true, swLic: new Map(), swLicReady: true, openApp: null, showLicensed: false,
  key: null, inv: new Map(),
  filter: "all", sort: "status", query: "", page: "fleet", blocks: [], pending: [], revokes: [], channel: null,
  scans: new Map(), scansReady: true, scanBusy: new Set(), agents: new Map(), scanRun: null,
  openId: null, tab: "overview", drawerVersion: null,
  sig: null, timers: [],
  byId: { usb: new Map(), pc: new Map() },
};


const $ = (sel, root = document) => root.querySelector(sel);

// Inline icons live in icons.js; `h` is passed in so the icon map stays dependency-free.

// ---- labels: same Thai wording ITAssetChecker uses (Localization.cs) --------------------
const LABELS = {
  computername: "ชื่อเครื่อง", manufacturer: "ผู้ผลิต", model: "รุ่น", biosserial: "ซีเรียล BIOS",
  oscaption: "ระบบปฏิบัติการ", osversion: "เวอร์ชัน OS", osbuild: "บิลด์ OS", cpuname: "CPU",
  cpucores: "จำนวนคอร์", cputhreads: "จำนวนเธรด", gpus: "การ์ดจอ", physicaldisks: "ดิสก์จริง", totalram: "RAM ทั้งหมด",
  firewalldomain: "ไฟร์วอลล์ (Domain)", firewallprivate: "ไฟร์วอลล์ (Private)", firewallpublic: "ไฟร์วอลล์ (Public)",
  defenderrealtime: "Defender แบบเรียลไทม์", defendersignatureversion: "ฐานข้อมูลไวรัส Defender",
  defenderlastfullscan: "สแกนเต็มครั้งล่าสุด", bitlocker: "BitLocker", latesthotfix: "อัปเดตล่าสุด",
  uacenabled: "UAC", rdpenabled: "RDP", uacstandarduserprompt: "UAC สำหรับผู้ใช้ทั่วไป", uacadminprompt: "UAC สำหรับ Admin",
  uacenablelua: "UAC เปิดใช้งาน (EnableLUA)", currentuserisadmin: "ผู้ใช้ปัจจุบันเป็น Admin",
  enabledadminaccountswithpassword: "บัญชี Admin ที่ใช้งานและตั้งรหัสแล้ว (จำนวน)",
  enabledstandardaccounts: "บัญชีผู้ใช้ทั่วไปที่ใช้งาน (จำนวน)", collectorversion: "เวอร์ชันตัวเก็บข้อมูล", collectedat: "เก็บข้อมูลเมื่อ",
  driveletter: "ไดรฟ์", label: "ชื่อไดรฟ์", filesystem: "ระบบไฟล์", totalgb: "ทั้งหมด (GB)", usedgb: "ใช้แล้ว (GB)",
  freegb: "ว่าง (GB)", freepercent: "ว่าง %", connectionname: "การเชื่อมต่อ", macaddress: "MAC Address", status: "สถานะ",
  ipv4: "IPv4", subnetmask: "ซับเน็ตมาสก์", gateway: "เกตเวย์", dhcpenabled: "DHCP", dhcpserver: "เซิร์ฟเวอร์ DHCP",
  dnsservers: "เซิร์ฟเวอร์ DNS", name: "ชื่อ", version: "เวอร์ชัน", publisher: "ผู้เผยแพร่", installdate: "วันที่ติดตั้ง",
  uninstallstring: "คำสั่งถอนการติดตั้ง", requireslicenseverification: "ต้องตรวจสอบลิขสิทธิ์",
  productname: "ชื่อผลิตภัณฑ์", description: "รายละเอียด", licensestatus: "สถานะลิขสิทธิ์", licensecategory: "ประเภทลิขสิทธิ์",
  partialproductkey: "คีย์บางส่วน", licensefamily: "ตระกูลผลิตภัณฑ์", channel: "ช่องทาง", humanreadablename: "ชื่อที่อ่านง่าย",
  source: "แหล่งที่มา", windowsuser: "ผู้ใช้ Windows", email: "อีเมล", service: "บริการ", fullname: "ชื่อเต็ม",
  enabled: "เปิดใช้งาน", isadmin: "ผู้ดูแล", lastlogon: "ล็อกอินล่าสุด", passwordrequired: "ต้องใช้รหัสผ่าน",
  passwordlastset: "ตั้งรหัสผ่านล่าสุด", iscurrentuser: "ผู้ใช้ปัจจุบัน", command: "คำสั่ง", location: "ตำแหน่ง",
  user: "ผู้ใช้", category: "ประเภท", path: "พาธ", detail: "รายละเอียด", protectionstatus: "สถานะการป้องกัน",
  encryptionmethod: "วิธีเข้ารหัส",
};
const label = key => LABELS[key.toLowerCase()] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());

// Every AssetData section; unknown sections from newer ITAssetChecker builds get a tab too.
const CATEGORIES = [
  { key: "hardware", label: "ฮาร์ดแวร์", icon: "cpu" },
  { key: "disks", label: "ดิสก์", icon: "disk" },
  { key: "networkAdapters", label: "เครือข่าย", icon: "net" },
  { key: "installedSoftware", label: "โปรแกรมที่ติดตั้ง", icon: "box" },
  { key: "licenses", label: "ลิขสิทธิ์", icon: "key" },
  { key: "emailAccounts", label: "บัญชีอีเมล", icon: "mail" },
  { key: "localUsers", label: "ผู้ใช้ Windows", icon: "users" },
  { key: "security", label: "ความปลอดภัย", icon: "shield" },
  { key: "startupPrograms", label: "โปรแกรมเริ่มอัตโนมัติ", icon: "rocket" },
  { key: "risks", label: "ความเสี่ยง", icon: "alert", alert: true },
  { key: "log", label: "บันทึกการสแกน", icon: "list" },
];

// ---- time ------------------------------------------------------------------------------
const ageSeconds = ts => Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
function relTime(ts) {
  if (!ts) return "—";
  const s = ageSeconds(ts);
  if (s < 10) return "เมื่อสักครู่";
  if (s < 60) return `${Math.floor(s)} วินาทีที่แล้ว`;
  if (s < 3600) return `${Math.floor(s / 60)} นาทีที่แล้ว`;
  if (s < 86400) return `${Math.floor(s / 3600)} ชั่วโมงที่แล้ว`;
  return `${Math.floor(s / 86400)} วันที่แล้ว`;
}
const fmtDate = ts => ts ? new Date(ts).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "—";
// Live-updating relative time; looks the row up again so heartbeats show without a re-render.
const liveTime = (id, src) => h("span", { class: "reltime", dataset: { mid: id, src } }, relTime(rowOf(id, src)?.last_seen));
const rowOf = (id, src) => state.byId[src].get(id);
// Online = any heartbeat (USB guard, PC scan, or the remote-scan agent) within its own freshness window, regardless of lock status.
const onlineOf = id => {
  const usbTs = rowOf(id, "usb")?.last_seen, pcTs = rowOf(id, "pc")?.last_seen;
  if ([usbTs, pcTs].some(t => t && ageSeconds(t) < OFFLINE_AFTER_SEC)) return true;
  const agentTs = state.agents.get(id);
  return !!agentTs && ageSeconds(agentTs) < AGENT_OFFLINE_MS / 1000;
};
const liveOnlineBadge = id => h("span", { class: `badge onlinebadge ${onlineOf(id) ? "ok" : "bad"}`, dataset: { mid: id } }, onlineOf(id) ? "ออนไลน์" : "ออฟไลน์");
function indexRows() {
  state.byId = {
    usb: new Map(state.usb.map(r => [r.machine_id, r])),
    pc: new Map(state.pcs.map(r => [r.machine_id, r])),
  };
}
function updateOnlineBadges() {
  for (const node of document.querySelectorAll(".onlinebadge")) {
    const on = onlineOf(node.dataset.mid);
    node.classList.toggle("ok", on);
    node.classList.toggle("bad", !on);
    node.textContent = on ? "ออนไลน์" : "ออฟไลน์";
  }
}
function updateRelTimes() {
  updateOnlineBadges();
  for (const node of document.querySelectorAll(".reltime")) {
    const row = rowOf(node.dataset.mid, node.dataset.src);
    node.textContent = relTime(row?.last_seen);
    node.title = fmtDate(row?.last_seen);
  }
}

// ---- model -------------------------------------------------------------------------------
function machines() {
  const map = new Map();
  const get = id => { if (!map.has(id)) map.set(id, { id }); return map.get(id); };
  for (const r of state.usb) get(r.machine_id).usb = r;
  for (const r of state.pcs) get(r.machine_id).pc = r;
  for (const r of state.info) get(r.machine_id).info = r;
  for (const m of map.values()) {
    m.hostname = m.usb?.hostname || m.pc?.hostname || m.id;
    m.inv = state.inv.get(m.id);
  }
  return [...map.values()];
}

function usbStatus(m) {
  if (!m.usb) return { key: "none", label: "ยังไม่ได้ติดตั้งโปรแกรมล็อค USB", short: "ไม่มีโปรแกรมล็อค", dot: "none", tone: "", color: C.idle, rank: 2 };
  // A must-offline PC is normally silent; any heartbeat from it means it reached the internet.
  if (m.usb.must_offline && ageSeconds(m.usb.last_seen) < OFFLINE_AFTER_SEC)
    return { key: "breach", label: "เครื่องห้ามต่อเน็ต แต่ตอนนี้ต่ออินเทอร์เน็ตได้!", short: "⛔ ห้ามต่อเน็ต แต่ออนไลน์", dot: "offline", tone: "bad", color: C.bad, rank: -1 };
  if (m.usb.must_offline)
    return { key: "airgap", label: "เครื่องห้ามต่อเน็ต (ออฟไลน์ตามปกติ) ส่งสัญญาณล่าสุดตอนตั้งค่า", short: "เครื่องห้ามต่อเน็ต", dot: "idle", tone: "ok", color: C.ok, rank: 3 };
  if (!m.usb.enabled) return { key: "unlocked", label: "ปิดการล็อค USB อยู่", short: "ไม่ได้ล็อค", dot: "idle", tone: "warn", color: C.warn, rank: 1 };
  if (ageSeconds(m.usb.last_seen) >= OFFLINE_AFTER_SEC)
    return { key: "offline", label: `ล็อคอยู่ แต่ไม่ได้รับสัญญาณเกิน ${OFFLINE_AFTER_SEC} วินาที (ปิดเครื่องหรือออฟไลน์)`, short: "ออฟไลน์", dot: "offline", tone: "bad", color: C.bad, rank: 0 };
  return { key: "locked", label: "ล็อค USB อยู่ และส่งสัญญาณปกติ", short: "ล็อคอยู่", dot: "online", tone: "ok", color: C.ok, rank: 3 };
}

const FILTERS = [
  { key: "all", label: "ทั้งหมด", test: () => true },
  { key: "locked", label: "ล็อคอยู่", test: m => usbStatus(m).key === "locked" },
  { key: "offline", label: "ออฟไลน์", test: m => usbStatus(m).key === "offline" },
  { key: "breach", label: "ห้ามต่อเน็ตแต่ออนไลน์", test: m => usbStatus(m).key === "breach" },
  { key: "unlocked", label: "ไม่ได้ล็อค", test: m => usbStatus(m).key === "unlocked" },
  { key: "none", label: "ยังไม่ลงโปรแกรมล็อค", test: m => !m.usb },
  { key: "blocked", label: "มีอุปกรณ์ถูกบล็อก", test: m => m.usb?.blocked_count > 0 },
  { key: "health", label: "ต้องดูแลเครื่อง", test: m => !!healthSeverity(m.inv?.data) },
  { key: "adminbad", label: "สิทธิ์ admin ยังไม่เรียบร้อย", test: m => !!m.inv?.data && adminIssues(m.inv.data, APPROVED_ADMINS).length > 0 },
  { key: "adminok", label: "สิทธิ์ admin เรียบร้อย", test: m => !!m.inv?.data && adminIssues(m.inv.data, APPROVED_ADMINS).length === 0 },
  { key: "noowner", label: "ยังไม่ระบุเจ้าของ", test: m => !m.info?.owner_name },
  { key: "noscan", label: "ยังไม่มีข้อมูลเครื่อง", test: m => !m.pc },
];

function hw(m) { return m.inv?.data?.hardware; }
function specLine(m) {
  const x = hw(m);
  if (!x) return null;
  const cpu = (x.cpuName || "").replace(/\((R|TM)\)/gi, "").replace(/\s*CPU\s*@.*$/i, "").replace(/\s+/g, " ").trim();
  return [[x.manufacturer, x.model].filter(Boolean).join(" "), cpu, x.totalRAM].filter(Boolean).join(" · ");
}
function searchText(m) {
  const d = m.inv?.data;
  const extra = d ? [specLine(m), d.hardware?.osCaption, ...(d.networkAdapters || []).flatMap(n => [n.iPv4, n.ipv4, n.macAddress])] : [];
  return [m.hostname, m.id, m.info?.owner_name, m.info?.department, m.info?.job_title, ...extra].filter(Boolean).join(" ").toLowerCase();
}
const lastActivity = m => Math.max(...[m.usb?.last_seen, m.pc?.last_seen].filter(Boolean).map(t => new Date(t).getTime()), 0);
const SORTS = {
  status: (a, b) => usbStatus(a).rank - usbStatus(b).rank || a.hostname.localeCompare(b.hostname, "th"),
  name: (a, b) => a.hostname.localeCompare(b.hostname, "th"),
  owner: (a, b) => (a.info?.owner_name || "￿").localeCompare(b.info?.owner_name || "￿", "th") || a.hostname.localeCompare(b.hostname, "th"),
  recent: (a, b) => lastActivity(b) - lastActivity(a),
};

// ---- crypto (mirror of ITAssetChecker's SupabaseExporter) -------------------------------
async function deriveKey(passphrase) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode(PBKDF2_SALT), iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
// key = { legacy: CryptoKey|null (old passphrase), priv: CryptoKey|null (v2 private key) }; v2 blobs are JSON in payload_enc.
async function decryptPayload(key, enc, iv) {
  if (isV2(enc)) { if (!key.priv) throw new Error("no key"); return decryptV2(enc, key.priv); }
  if (!key.legacy) throw new Error("no key");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(iv) }, key.legacy, b64(enc)));
}
async function fetchPayloads(ids) {
  const { data, error } = await client.from("computers").select(PAYLOAD_COLUMNS).in("machine_id", ids);
  if (error) throw error;
  return data;
}
const yieldToUi = () => new Promise(r => setTimeout(r, 0));

// Decrypts only inventories that are new or changed since last time, a batch at a time,
// yielding between batches so the page never freezes while hundreds of PCs unlock.
async function decryptChanged() {
  if (!state.key) return false;
  const stale = state.pcs.filter(pc => state.inv.get(pc.machine_id)?.version !== pc.updated_at).map(pc => pc.machine_id);
  let done = 0;
  for (let i = 0; i < stale.length; i += PAYLOAD_BATCH) {
    const key = state.key;
    for (const row of await fetchPayloads(stale.slice(i, i + PAYLOAD_BATCH))) {
      let entry;
      try { entry = { data: JSON.parse(await decryptPayload(key, row.payload_enc, row.payload_iv)), version: row.updated_at }; }
      catch { entry = { error: true, version: row.updated_at }; }
      if (state.key !== key) return false; // locked again mid-way
      state.inv.set(row.machine_id, entry);
      if (++done % 8 === 0) await yieldToUi(); // keep each chunk of work well under one frame budget
    }
  }
  return stale.length > 0;
}

// passphrase = legacy inventory passphrase; keyFile + keyPass = v2 private.enc.pem (kept in memory only).
// Checks against a real row first (when we hold the matching key kind), so a typo is reported right away.
async function unlock({ passphrase = "", keyFile = null, keyPass = "" }) {
  let key;
  try {
    key = { legacy: passphrase ? await deriveKey(passphrase) : null,
      priv: keyFile ? await importPrivateKey(await keyFile.text(), keyPass) : null };
  } catch { toast("เปิดไฟล์ private key ไม่ได้ (รหัสไม่ถูกต้องหรือไฟล์ผิด)", "bad"); return false; }
  if (!key.legacy && !key.priv) return false;
  if (state.pcs.length) {
    try {
      const [sample] = await fetchPayloads([state.pcs[0].machine_id]);
      if (isV2(sample.payload_enc) ? key.priv : key.legacy) await decryptPayload(key, sample.payload_enc, sample.payload_iv);
    } catch { toast("รหัสถอดข้อมูลไม่ตรงกับข้อมูลที่อัปโหลดไว้", "bad"); return false; }
  }
  state.key = key;
  state.inv.clear();
  drawerPage.clearHistory();
  updateLockChip();
  toast("กำลังถอดรหัสข้อมูลเครื่อง…");
  await decryptChanged();
  rerender();
  toast("ปลดล็อคข้อมูลเครื่องแล้ว", "ok");
  return true;
}
function relock() {
  state.key = null;
  state.inv.clear();
  drawerPage.clearHistory();
  updateLockChip();
  rerender();
  toast("ล็อคข้อมูลเครื่องแล้ว");
}

// ---- feedback ------------------------------------------------------------------------------
function toast(msg, tone = "") {
  const t = h("div", { class: `toast ${tone}`, role: "status" },
    icon(tone === "bad" ? "alert" : tone === "ok" ? "check" : "info", 18), h("span", null, msg));
  $("#toasts").append(t);
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 400); }, 3600);
}
function showBanner(msg, tone = "") {
  const b = $("#banner");
  b.textContent = msg;
  b.className = "banner " + tone;
}
const hideBanner = () => $("#banner").classList.add("hidden");

function countUp(node, to) {
  const from = Number(node.dataset.v || 0);
  node.dataset.v = to;
  if (reduceMotion || from === to) { node.textContent = to; return; }
  const start = performance.now(), dur = 900;
  const step = now => {
    const p = Math.min(1, (now - start) / dur);
    node.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("คัดลอกแล้ว", "ok"); }
  catch { toast("คัดลอกไม่สำเร็จ", "bad"); }
}

// ---- small view pieces ------------------------------------------------------------------
const badge = (text, tone = "") => h("span", { class: `badge ${tone}` }, text);
function serialLine(id) {
  return h("div", { class: "serial", title: "ซีเรียลเครื่อง (BIOS) หรือรหัสเครื่องของ Windows" },
    icon("cpu", 13), h("span", { class: "mono" }, id),
    h("button", { class: "copy", type: "button", title: "คัดลอก", "aria-label": "คัดลอกซีเรียล",
      on: { click: e => { e.stopPropagation(); copyText(id); } } }, icon("copy", 13)));
}
function ownerLine(m) {
  const name = m.info?.owner_name;
  const work = [m.info?.department, m.info?.job_title].filter(Boolean).join(" · ");
  return h("div", { class: "owner" + (name || work ? "" : " none") }, icon("user", 14),
    name || (work ? "" : "ยังไม่ระบุเจ้าของเครื่อง"), work ? h("span", { class: "owner-work" }, work) : null);
}
function tone(v) {
  const s = String(v).toLowerCase();
  if (v === true || /^(on|enabled|true|yes|protected|protection on|1)$/.test(s) || s.includes("เปิด")) return "ok";
  if (v === false || /^(off|disabled|false|no|unprotected|protection off|0)$/.test(s) || s.includes("ปิด")) return "bad";
  return "";
}

function rerender(animate = false) {
  const list = machines();
  renderKpis(list);
  renderChips(list);
  renderGrid(list, animate);
  renderHero(list);
  renderUsbPage(list);
  renderCheckup(list);
  renderEmails(list);
  renderLicenses(list);
  renderScanPage(list);
  if (state.openId) renderDrawer();
}

// ---- watcher capabilities and identity warnings ---------------------------------------------
// Must match StatusReporter.AgentVersion: older watchers never pick up allow/revoke commands.
const REQUIRED_AGENT = 3;
// The newest watcher (StatusReporter.AgentVersion). 4 adds temporary approvals: a v3 watcher would
// apply one as permanent, so the 1-hour button needs v4.
const LATEST_AGENT = 5;
const agentVer = m => m?.usb?.agent_version ?? 0;
const agentOk = m => agentVer(m) >= REQUIRED_AGENT;
const canTempAllow = m => agentVer(m) >= 4;
const OUTDATED_TEXT = "ตัวบล็อกรุ่นเก่า ต้องอัปเดต (เปิดการบล็อกใหม่ด้วยชุดโปรแกรมล่าสุด)";
function outdatedBadge(m) {
  if (!m?.usb) return null;
  if (!agentOk(m)) return h("span", { class: "badge warn", title: "เครื่องนี้ยังรับคำสั่งอนุญาต/ถอนจากเว็บไม่ได้" }, "รุ่นเก่า ต้องอัปเดต");
  if (agentVer(m) < LATEST_AGENT) return h("span", { class: "badge info", title: "ใช้งานได้ แต่ยังไม่มีฟีเจอร์ล่าสุด (อนุญาตชั่วคราว, แฟลชไดรฟ์ช่าง, สาย LAN แบบ USB)" }, `v${agentVer(m)} · มีรุ่นใหม่ v${LATEST_AGENT}`);
  return h("span", { class: "badge", title: "รุ่นตัวบล็อกของเครื่องนี้" }, `v${agentVer(m)}`);
}
// Disk space / firewall / Defender / BitLocker / RDP / UAC, worst issue shown with how many more.
function healthBadge(m) {
  const issues = healthIssues(m.inv?.data);
  if (!issues.length) return null;
  const extra = issues.length > 1 ? ` (+${issues.length - 1})` : "";
  return badge(issues[0].label + extra, issues[0].sev);
}
// Another hostname reported this machine id in the last day: probably two PCs cloned from one image.
function duplicateBadge(m) {
  const u = m?.usb;
  if (!u?.other_seen || ageSeconds(u.other_seen) > 86400) return null;
  return h("span", { class: "badge bad", title: "มีสองเครื่องส่งรหัสเครื่องเดียวกัน (มักเกิดจากโคลน Windows) หรือเพิ่งเปลี่ยนชื่อเครื่อง — ข้อมูลของสองเครื่องจะปนกัน ควรทำ sysprep หรือเปลี่ยน MachineGuid" },
    `รหัสเครื่องซ้ำกับ ${u.other_hostname}`);
}
// Windows makes up an ID for a device without a serial: USBSTOR ones change with the USB port,
// and USB\VID..&PID.. ones match every unit of that model (DeviceKey.cs: WeakId).
function idScope(deviceId) {
  const parts = String(deviceId || "").split("\\");
  const inst = parts[2] || "";
  if (/^USBSTOR$/i.test(parts[0]) && (inst.match(/&/g) || []).length >= 2) return "port";
  if (/^USB$/i.test(parts[0]) && /VID_[0-9A-F]{4}&PID_[0-9A-F]{4}/i.test(parts[1] || "") && inst.includes("&")) return "model";
  return null;
}
const SCOPE_TEXT = {
  port: "ไม่มี serial: อนุญาตได้เฉพาะพอร์ต USB ที่เสียบอยู่ตอนนี้ ย้ายพอร์ตจะถูกบล็อกใหม่",
  model: "ไม่มี serial: อนุญาตแล้วจะใช้ได้กับอุปกรณ์รุ่นเดียวกันทุกตัว",
};
const scopeNote = id => idScope(id) ? h("div", { class: "meta warn-text" }, "⚠ " + SCOPE_TEXT[idScope(id)]) : null;

// ---- USB devices page: per machine, what is allowed and what got blocked ------------------
const BLOCK_EVENTS_LIMIT = 2000;
async function fetchBlocks() {
  const { data, error } = await client.from("usbguard_block_events")
    .select(EVENT_COLUMNS)
    .order("blocked_at", { ascending: false }).limit(BLOCK_EVENTS_LIMIT);
  if (error) { showBanner("โหลดประวัติการบล็อก USB ไม่สำเร็จ (รัน supabase/schema.sql ใหม่หรือยัง?): " + error.message, "warn"); return; }
  state.blocks = data;
}

function usbMachineSection(m, blocks) {
  const st = usbStatus(m);
  const allowed = Array.isArray(m.usb?.allowed) ? m.usb.allowed : [];
  const blockRows = blocks.map(b => ({
    "เวลา": fmtDate(b.blocked_at), "อุปกรณ์": b.device_name || b.device_id, "เหตุผล": b.reason, "สถานะ": decisionText(b), "Device ID": b.device_id,
  }));
  return h("details", { class: "usb-machine glass", open: blocks.length > 0 },
    h("summary", null,
      h("span", { class: "dot " + st.dot, title: st.label }),
      h("h3", null, m.hostname),
      ownerLine(m),
      badge(st.short, st.tone),
      duplicateBadge(m), outdatedBadge(m),
      badge(`อนุญาต ${allowed.length}`, "ok"),
      badge(`ถูกบล็อก ${blocks.length} ครั้ง`, blocks.length ? "bad" : "")),
    serialLine(m.id),
    h("h4", null, "รายการ USB ที่อนุญาต"),
    m.usb?.allowed == null ? h("p", { class: "muted" }, "เครื่องนี้ยังไม่ได้ส่งรายการอนุญาต (UsbGuard รุ่นเก่า หรือยังไม่ได้เปิดการบล็อก)")
      : allowed.length ? allowedTable(m, allowed) : h("p", { class: "muted" }, "ยังไม่มีอุปกรณ์ที่อนุญาต"),
    h("h4", null, "อุปกรณ์ที่เสียบแล้วถูกบล็อก"),
    blockRows.length ? renderTable(blockRows) : h("p", { class: "muted" }, "ยังไม่มีการบล็อก"));
}

// The watcher reports its allow-list; the same device can sit there more than once, show it once.
function allowedTable(m, allowed) {
  const seen = new Set();
  const rows = allowed.filter(a => { const k = (a.device_id || a.name || "").toUpperCase(); return !seen.has(k) && seen.add(k); });
  const head = ["อุปกรณ์", "ประเภท", "ผู้ขอ", "เหตุผล", "อนุญาตเมื่อ", "โดย", "Device ID", ""];
  return h("div", { class: "table-wrap" }, h("table", null,
    h("thead", null, h("tr", null, head.map(t => h("th", null, t)))),
    h("tbody", null, rows.map(a => {
      const waiting = state.revokes.some(r => r.machine_id === m.id && r.device_id === a.device_id);
      return h("tr", null,
        h("td", null, a.name || a.device_id,
          a.expires ? h("div", { class: "warn-text" }, "⏱ ชั่วคราว ถึง " + fmtDate(a.expires.replace(" ", "T") + "Z")) : null,
          idScope(a.device_id) ? h("div", { class: "warn-text", title: SCOPE_TEXT[idScope(a.device_id)] },
          idScope(a.device_id) === "port" ? "⚠ เฉพาะพอร์ตนี้" : "⚠ ทั้งรุ่น") : null),
        [a.kind, a.requester, a.reason, a.added, a.by].map(v => h("td", null, v || "—")),
        h("td", { class: "mono" }, a.device_id || "—"),
        h("td", null, waiting ? badge("กำลังถอน รอเครื่องรับคำสั่ง", "warn")
          : !agentOk(m) ? h("span", { class: "badge warn", title: OUTDATED_TEXT }, "ต้องอัปเดตก่อน")
          : a.device_id ? h("button", { class: "btn small", type: "button", on: { click: e => revokeDevice(m, a, e.currentTarget) } }, "ถอนออก") : null));
    }))));
}

async function revokeDevice(m, a, btn) {
  const name = a.name || a.device_id;
  if (!confirm(`ถอน "${name}" ออกจากรายการอนุญาตของเครื่อง ${m.hostname}?\nถ้าเสียบอยู่จะถูกบล็อกทันที และจะใช้ได้อีกเมื่อกดอนุญาตใหม่`)) return;
  btn.disabled = true;
  const row = { machine_id: m.id, entry_key: a.entry ?? null, device_id: a.device_id, device_name: a.name ?? null };
  const { error } = await client.from("usbguard_revocations").insert(row);
  if (error) { btn.disabled = false; toast("ถอนไม่สำเร็จ: " + error.message, "bad"); return; }
  toast(`ส่งคำสั่งถอน ${name} แล้ว รอเครื่อง ${m.hostname} รับคำสั่ง`, "ok");
  state.revokes.push(row);
  renderUsbPage(machines());
}

async function fetchRevokes() {
  const { data, error } = await client.from("usbguard_revocations").select("id,machine_id,device_id,device_name,applied_at")
    .is("applied_at", null).limit(500);
  if (!error) state.revokes = data;
}

function onRevokeChange({ eventType, new: r }) {
  if (eventType === "INSERT" && !r.applied_at) upsertEvent(state.revokes, r);
  if (eventType === "UPDATE" && r.applied_at) {
    state.revokes = state.revokes.filter(x => x.id !== r.id && !(x.id == null && x.machine_id === r.machine_id && x.device_id === r.device_id));
    toast(`${hostOf(r.machine_id)?.hostname || r.machine_id}: ถอน ${r.device_name || "อุปกรณ์"} ออกจากรายการอนุญาตแล้ว`, "ok");
    refresh(); // the machine reports its new allow-list right after applying
  }
  renderUsbPage(machines());
}

function renderUsbPage(list) {
  if (state.page !== "usb") return;
  const byMachine = new Map();
  for (const b of state.blocks) {
    if (!byMachine.has(b.machine_id)) byMachine.set(b.machine_id, []);
    byMachine.get(b.machine_id).push(b);
  }
  const q = state.query.trim().toLowerCase();
  const shown = list
    .filter(m => m.usb || byMachine.has(m.id))
    .filter(m => !q || [m.hostname, m.id, m.info?.owner_name, m.info?.department, m.info?.job_title, ...(m.usb?.allowed || []).map(a => a.name),
      ...(byMachine.get(m.id) || []).map(b => b.device_name)].some(t => String(t ?? "").toLowerCase().includes(q)))
    .sort((a, b) => (byMachine.get(b.id)?.length || 0) - (byMachine.get(a.id)?.length || 0) || a.hostname.localeCompare(b.hostname, "th"));
  $("#usbList").replaceChildren(...shown.map(m => usbMachineSection(m, byMachine.get(m.id) || [])));
  const empty = $("#usbEmpty");
  empty.classList.toggle("hidden", shown.length > 0);
  empty.textContent = q ? "ไม่พบเครื่องหรืออุปกรณ์ที่ตรงกับการค้นหา" : "ยังไม่มีเครื่องที่ติดตั้ง UsbGuard รายงานเข้ามา";
}

// ---- live alerts + approve/deny -------------------------------------------------------------
// Only "not on the allow-list" blocks can be approved: Wi-Fi and devices hiding behind a
// keyboard/mouse stay blocked whatever the allow-list says (BlockReasonEngine.cs).
const REASON_NOT_ALLOWED = "ไม่อยู่ในรายการที่อนุญาต";
// USB-LAN / dock / phone tethering (BlockReasonEngine.ReasonWiredNet): allowable, but it puts the PC online.
const REASON_WIRED_NET = "อุปกรณ์เครือข่ายแบบสาย (ต่ออินเทอร์เน็ตได้) ไม่อยู่ในรายการที่อนุญาต";
const DECIDABLE = [REASON_NOT_ALLOWED, REASON_WIRED_NET];
const REASON_ONLINE = "เครื่องห้ามต่อเน็ต แต่ต่ออินเทอร์เน็ตได้"; // StatusReporter.ReasonOnline
const NET_WARNING = "อุปกรณ์นี้ทำให้เครื่องต่ออินเทอร์เน็ตได้ ห้ามอนุญาตบนเครื่องที่ต้องไม่มีเน็ต";
const PENDING_DAYS = 7;
const EVENT_COLUMNS = "id,machine_id,device_id,device_name,reason,blocked_at,decision,decided_by,decided_at,applied_at,apply_note,allow_hours";
const canDecide = e => !e.decision && DECIDABLE.includes(e.reason) && ageSeconds(e.blocked_at) < PENDING_DAYS * 86400;
const hostOf = id => machines().find(m => m.id === id);

function decisionText(e) {
  if (e.decision === "allow" && e.apply_note?.startsWith("IGNORED")) return "เครื่องไม่รับคำสั่ง: อุปกรณ์ไม่ได้ถูกบล็อกในเครื่องนี้ (รหัสเครื่องอาจซ้ำ)";
  if (e.decision === "allow" && e.allow_hours) return `อนุญาตชั่วคราว ${e.allow_hours} ชม.${e.applied_at ? "" : " รอเครื่องรับคำสั่ง"} (${e.decided_by || "admin"})`;
  if (e.decision === "allow") return e.applied_at ? `อนุญาตแล้ว ใช้งานได้ (${e.decided_by || "admin"})` : `อนุญาตแล้ว รอเครื่องรับคำสั่ง (${e.decided_by || "admin"})`;
  if (e.decision === "deny") return `ไม่อนุญาต (${e.decided_by || "admin"})`;
  if (e.reason === REASON_ONLINE) return "⛔ เครื่องห้ามต่อเน็ตออนไลน์";
  return DECIDABLE.includes(e.reason) ? "รอตัดสินใจ" : "อนุญาตไม่ได้ (นโยบายความปลอดภัย)";
}

async function fetchPending() {
  const since = new Date(Date.now() - PENDING_DAYS * 86400e3).toISOString();
  const { data, error } = await client.from("usbguard_block_events").select(EVENT_COLUMNS)
    .is("decision", null).in("reason", DECIDABLE).gte("blocked_at", since)
    .order("blocked_at", { ascending: false }).limit(200);
  if (!error) state.pending = data;
}

// One entry per machine + device: re-plugging the same stick adds events but needs one decision.
function pendingGroups() {
  const map = new Map();
  for (const e of state.pending.filter(canDecide)) {
    const k = e.machine_id + "\n" + e.device_id;
    if (!map.has(k)) map.set(k, { ...e, count: 0 });
    map.get(k).count++;
  }
  return [...map.values()];
}

function renderAlerts() {
  const groups = pendingGroups();
  const count = $("#alertCount");
  count.textContent = groups.length;
  count.classList.toggle("count-off", !groups.length);
  $("#alertBtn").classList.toggle("ringing", groups.length > 0);
  const pop = $("#alertPop");
  if (pop.classList.contains("hidden")) return;
  pop.replaceChildren(
    h("p", null, groups.length ? "อุปกรณ์ที่ถูกบล็อกเพราะไม่อยู่ในรายการอนุญาต กดอนุญาตแล้วเครื่องจะเปิดใช้ได้ภายในไม่กี่วินาที" : "ไม่มีอุปกรณ์ที่รอตัดสินใจ"),
    ...groups.map(g => {
      const m = hostOf(g.machine_id);
      return h("div", { class: "alert-item" },
        h("b", null, g.device_name || g.device_id),
        h("div", { class: "meta" }, `${m?.hostname || g.machine_id}${m?.info?.owner_name ? " · " + m.info.owner_name : ""} · ${relTime(g.blocked_at)}` +
          (g.count > 1 ? ` · เสียบ ${g.count} ครั้ง` : "")),
        h("div", { class: "meta mono" }, g.device_id),
        scopeNote(g.device_id),
        g.reason === REASON_WIRED_NET ? h("div", { class: "meta bad-text" }, "⛔ " + NET_WARNING) : null,
        m && !agentOk(m) ? h("div", { class: "meta warn-text" }, "⚠ " + OUTDATED_TEXT + " จึงยังอนุญาตจากเว็บไม่ได้") : null,
        h("div", { class: "actions" },
          h("button", { class: "btn primary small", type: "button", disabled: !!m && !agentOk(m), on: { click: e => decide(g, "allow", e.currentTarget) } }, icon("check", 14), "อนุญาต"),
          h("button", { class: "btn small", type: "button", disabled: !canTempAllow(m), title: canTempAllow(m) ? "ใช้ได้ 1 ชั่วโมง แล้วถูกบล็อกอัตโนมัติ" : "ต้องอัปเดตตัวบล็อกเป็น v4 ก่อน",
            on: { click: e => decide(g, "allow", e.currentTarget, 1) } }, "อนุญาต 1 ชม."),
          h("button", { class: "btn small", type: "button", on: { click: e => decide(g, "deny", e.currentTarget) } }, "ไม่อนุญาต")));
    }));
}

async function decide(g, decision, btn, hours = null) {
  const host = hostOf(g.machine_id)?.hostname || g.machine_id;
  const scope = idScope(g.device_id) ? "\n\n⚠ " + SCOPE_TEXT[idScope(g.device_id)] : "";
  const net = g.reason === REASON_WIRED_NET ? "\n\n⛔ " + NET_WARNING : "";
  const how = hours ? `ใช้ได้ ${hours} ชั่วโมง แล้วจะถูกบล็อกอัตโนมัติ` : "อยู่ในรายการอนุญาตของเครื่องนี้ถาวร";
  if (decision === "allow" && !confirm(`อนุญาต "${g.device_name || g.device_id}" บนเครื่อง ${host}?\nอุปกรณ์นี้จะใช้งานได้ทันที และ${how}${scope}${net}`)) return;
  btn.disabled = true;
  // Every pending event of this device on this machine gets the same answer.
  const { error } = await client.from("usbguard_block_events").update(hours ? { decision, allow_hours: hours } : { decision })
    .eq("machine_id", g.machine_id).eq("device_id", g.device_id).is("decision", null);
  if (error) { btn.disabled = false; toast("บันทึกไม่สำเร็จ: " + error.message, "bad"); return; }
  toast(decision === "allow" ? `อนุญาต ${g.device_name || "อุปกรณ์"} แล้ว รอเครื่อง ${host} เปิดใช้งาน` : `ไม่อนุญาต ${g.device_name || "อุปกรณ์"} อุปกรณ์จะยังถูกบล็อก`, "ok");
  state.pending = state.pending.filter(e => !(e.machine_id === g.machine_id && e.device_id === g.device_id));
  renderAlerts();
}

function toggleAlerts() {
  const pop = $("#alertPop");
  if (!pop.classList.contains("hidden")) { pop.classList.add("hidden"); return; }
  if ("Notification" in window && Notification.permission === "default") Notification.requestPermission(); // needs a click
  const r = $("#alertBtn").getBoundingClientRect();
  pop.style.top = r.bottom + 10 + "px";
  pop.style.left = Math.max(12, Math.min(window.innerWidth - 412, r.right - 400)) + "px";
  pop.classList.remove("hidden");
  renderAlerts();
}

function notifyBlock(e) {
  const m = hostOf(e.machine_id);
  const text = e.reason === REASON_ONLINE ? `⛔ ${m?.hostname || e.machine_id}: เครื่องห้ามต่อเน็ต แต่ต่ออินเทอร์เน็ตได้!`
    : `${m?.hostname || e.machine_id}: บล็อก ${e.device_name || e.device_id}`;
  toast(text + (canDecide(e) ? " — กดกระดิ่งเพื่ออนุญาต" : ""), "bad");
  if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
    const n = new Notification("USB ถูกบล็อก", { body: `${text}\n${e.reason || ""}`, tag: "usb-" + e.id });
    n.onclick = () => { window.focus(); toggleAlerts(); };
  }
}

function upsertEvent(list, e) {
  const i = list.findIndex(x => x.id === e.id);
  if (i >= 0) list[i] = { ...list[i], ...e }; else list.unshift(e);
}

function onEventChange({ eventType, new: e, old }) {
  if (eventType === "INSERT") {
    upsertEvent(state.blocks, e);
    if (canDecide(e)) upsertEvent(state.pending, e);
    notifyBlock(e);
  } else if (eventType === "UPDATE") {
    const before = state.blocks.find(x => x.id === e.id);
    upsertEvent(state.blocks, e);
    state.pending = state.pending.filter(x => x.id !== e.id || canDecide(e));
    if (e.applied_at && !before?.applied_at) {
      const host = hostOf(e.machine_id)?.hostname || e.machine_id;
      if (e.apply_note?.startsWith("IGNORED")) toast(`${host}: ไม่รับคำสั่งอนุญาต ${e.device_name || "อุปกรณ์"} เพราะไม่ได้ถูกบล็อกในเครื่องนี้ (รหัสเครื่องอาจซ้ำ)`, "bad");
      else toast(`${host}: ${e.device_name || "อุปกรณ์"} ใช้งานได้แล้ว`, "ok");
    }
  } else if (eventType === "DELETE") {
    state.blocks = state.blocks.filter(x => x.id !== old.id);
    state.pending = state.pending.filter(x => x.id !== old.id);
  }
  renderAlerts();
  renderUsbPage(machines());
}

function subscribeEvents() {
  if (state.channel) return;
  state.channel = client.channel("usb-block-events")
    .on("postgres_changes", { event: "*", schema: "public", table: "usbguard_block_events" }, onEventChange)
    .on("postgres_changes", { event: "*", schema: "public", table: "usbguard_revocations" }, onRevokeChange)
    .subscribe(status => {
      state.rtOk = status === "SUBSCRIBED";
      // Polling still catches up every minute; this only tells the admin alerts may be late.
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") showBanner("การแจ้งเตือนแบบเรียลไทม์เชื่อมต่อไม่ได้ ระบบจะอัปเดตทุก 60 วินาทีแทน", "warn");
    });
}

function unsubscribeEvents() {
  if (state.channel) client.removeChannel(state.channel);
  state.channel = null;
  state.rtOk = false;
}

// Only the page actually on screen (and not behind the drawer) keeps a live 3D scene: built fresh
// every time its page is shown, disposed the moment it's left — the same build-on-open/dispose-on-close
// pattern the machine drawer already used, instead of pausing/resuming one scene across visibility
// changes (relying on ResizeObserver/IntersectionObserver to resume it reliably turned out not to work).
const SCENE_OPTS = { compact: true, camera: [0, 2.5, 6.9] };
function syncScenes() {
  const covered = !!state.openId;
  const slots = [
    { id: "heroCanvas", page: "fleet", get: () => heroScene, set: v => { heroScene = v; }, make: c => createDeviceScene(c, SCENE_OPTS) },
    { id: "scanCanvas", page: "scan", get: () => scanScene, set: v => { scanScene = v; }, make: c => createDeviceScene(c, SCENE_OPTS) },
    { id: "checkupCanvas", page: "checkup", get: () => checkupScene, set: v => { checkupScene = v; }, make: c => createCalendarModel(c) },
    { id: "emailsCanvas", page: "emails", get: () => emailsScene, set: v => { emailsScene = v; }, make: c => createEnvelopeModel(c) },
    { id: "licensesCanvas", page: "licenses", get: () => licensesScene, set: v => { licensesScene = v; }, make: c => createLicenseModel(c) },
    { id: "usbCanvas", page: "usb", get: () => usbScene, set: v => { usbScene = v; }, make: c => createUsbModel(c) },
  ];
  for (const s of slots) {
    const on = !covered && state.page === s.page;
    if (!on) { s.get()?.dispose(); s.set(null); continue; }
    if (s.get()) continue; // already built for this page
    const fresh = h("canvas", { id: s.id, class: "scene", "aria-hidden": "true" });
    document.getElementById(s.id).replaceWith(fresh);
    s.set(s.make(fresh));
  }
}
async function setPage(page) {
  state.page = page;
  for (const b of document.querySelectorAll(".page-nav .chip[data-page]")) {
    b.classList.toggle("active", b.dataset.page === page);
    b.setAttribute("aria-pressed", String(b.dataset.page === page));
  }
  $("#fleetPage").classList.toggle("hidden", page !== "fleet");
  $("#usbPage").classList.toggle("hidden", page !== "usb");
  $("#checkupPage").classList.toggle("hidden", page !== "checkup");
  $("#emailsPage").classList.toggle("hidden", page !== "emails");
  $("#licensesPage").classList.toggle("hidden", page !== "licenses");
  $("#scanPage").classList.toggle("hidden", page !== "scan");
  syncScenes();
  if (page === "licenses") { await fetchLicenses(); renderLicenses(machines()); }
  if (page === "usb") { await fetchBlocks(); renderUsbPage(machines()); }
  if (page === "checkup") renderCheckup(machines());
  if (page === "emails") renderEmails(machines());
  if (page === "scan") renderScanPage(machines());
}

// ---- data ----------------------------------------------------------------------------------
let refreshing = null;
function refresh(full = true) {
  refreshing ??= doRefresh(full).finally(() => { refreshing = null; }); // never two polls at once
  return refreshing;
}
// full = false: timer polls skip what Realtime already pushes (pending blocks, revocations).
async function doRefresh(full) {
  let [usb, pcs, info] = await Promise.all(
    Object.entries(LIST_COLUMNS).map(([table, cols]) => client.from(table).select(cols)));
  // schema.sql not re-run yet: keep the fleet view working with the original columns.
  if (usb.error && /column/.test(usb.error.message))
    usb = await client.from("usbguard_machines").select("machine_id,hostname,enabled,blocked_count,last_reason,last_seen");
  const fatal = usb.error || pcs.error;
  if (fatal) { showBanner("โหลดข้อมูลไม่สำเร็จ: " + fatal.message); return; }
  if (info.error && /column/.test(info.error.message)) // schema.sql not re-run yet: owner name only
    info = await client.from("machine_info").select("machine_id,owner_name,updated_at,updated_by");
  state.infoReady = !info.error;
  if (info.error) showBanner("ยังไม่ได้สร้างตาราง machine_info (รัน supabase/schema.sql ใหม่) — ช่องเจ้าของเครื่องจะยังใช้ไม่ได้", "warn");
  else hideBanner();
  const breached = state.usb.filter(r => r.must_offline && ageSeconds(r.last_seen) < OFFLINE_AFTER_SEC);
  if (breached.length) showBanner("⛔ เครื่องห้ามต่อเน็ตกำลังออนไลน์: " + breached.map(r => r.hostname).join(", ") + " — ตรวจสายแลน / Wi-Fi / มือถือ ที่เครื่องนี้ทันที", "bad");

  state.usb = usb.data;
  state.pcs = pcs.data;
  state.info = info.data || [];
  if (state.page === "usb") await fetchBlocks(); // history is only fetched while its page is open
  const live = !full && state.rtOk;
  await Promise.all([live ? null : fetchPending(), live ? null : fetchRevokes(), fetchScans(), fetchAgents()]);
  renderAlerts();
  indexRows();
  try { await decryptChanged(); }
  catch (e) { showBanner("ดึงข้อมูลเครื่องที่เข้ารหัสไม่สำเร็จ: " + e.message); }
  for (const id of state.inv.keys()) if (!state.byId.pc.has(id)) state.inv.delete(id); // row deleted

  const list = machines();
  notifyScans(list);
  const sig = JSON.stringify([
    list.map(m => scanOf(m)),
    list.map(m => agentOf(m)),
    list.map(m => [m.id, m.hostname, m.usb?.enabled, m.usb?.blocked_count, m.usb?.last_reason, m.pc?.updated_at,
      m.info?.owner_name, m.info?.updated_at, usbStatus(m).key, !!m.inv?.data, m.usb?.allowed]),
    state.page === "usb" ? state.blocks.map(b => [b.id, b.decision, b.applied_at]) : null,
    state.revokes.map(r => r.id),
  ]);
  if (sig !== state.sig) {
    const first = state.sig === null;
    state.sig = sig;
    rerender(first);
  } else {
    updateRelTimes();
  }
}

// ---- lock chip & popover -------------------------------------------------------------------
function updateLockChip() {
  const chip = $("#lockChip");
  chip.classList.toggle("unlocked", !!state.key);
  chip.replaceChildren(icon(state.key ? "unlock" : "lock", 15), state.key ? "ข้อมูลเครื่อง: ปลดล็อคแล้ว" : "ข้อมูลเครื่อง: ล็อคอยู่");
}
function togglePopover() {
  const pop = $("#unlockPop");
  if (!pop.classList.contains("hidden")) { pop.classList.add("hidden"); return; }
  if (state.key) {
    pop.replaceChildren(h("p", null, "ข้อมูลเครื่องถูกถอดรหัสไว้ในหน่วยความจำของแท็บนี้เท่านั้น"),
      h("button", { class: "btn", type: "button", on: { click: () => { relock(); pop.classList.add("hidden"); } } }, icon("lock", 15), "ล็อคอีกครั้ง"));
  } else {
    const input = h("input", { class: "input", type: "password", placeholder: "รหัสเก่า (ข้อมูลรุ่นก่อน ถ้ามี)", autocomplete: "off" });
    const file = h("input", { class: "input", type: "file", accept: ".pem" });
    const keyPass = h("input", { class: "input", type: "password", placeholder: "passphrase ของ private key", autocomplete: "off" });
    pop.replaceChildren(h("p", null, "เลือกไฟล์ private.enc.pem แล้วใส่ passphrase (ข้อมูลใหม่) และ/หรือรหัสเก่า ทั้งหมดอยู่ในเบราว์เซอร์เท่านั้น"),
      h("form", { style: { display: "grid", gap: "10px" }, on: { submit: async e => {
        e.preventDefault(); const p = input.value, kp = keyPass.value, f = file.files[0] || null;
        input.value = ""; keyPass.value = ""; file.value = "";
        if ((p || f) && await unlock({ passphrase: p, keyFile: f, keyPass: kp })) pop.classList.add("hidden");
      } } }, file, keyPass, input, h("button", { class: "btn primary", type: "submit" }, icon("unlock", 15), "ปลดล็อค")));
    setTimeout(() => input.focus(), 30);
  }
  pop.classList.remove("hidden");
  // The chip sits at the bottom of the side bar: open upward when there is no room below it.
  const r = $("#lockChip").getBoundingClientRect(), ph = pop.offsetHeight;
  pop.style.left = Math.max(12, Math.min(window.innerWidth - 332, r.left)) + "px";
  pop.style.top = Math.max(12, r.bottom + 10 + ph > window.innerHeight - 12 ? r.top - 10 - ph : r.bottom + 10) + "px";
}

// ---- page modules ---------------------------------------------------------------------------
// Each page lives in its own file (pages/*.js, drawer.js, export-import.js). They receive the shared
// helpers and the live state from here, so their function bodies are the same as before the split.
// Cross-page calls go through the `let` bindings below, which are assigned before the app starts.
let fleet, checkupPage, emailsPage, licensesPage, scanPage, drawerPage, exportPage;

// The two live 3D scenes: built and disposed by syncScenes() below, read by the fleet and scan pages
// through getScene(). Declared here because the page factories close over them.
let heroScene = null;
let scanScene = null;
let usbScene = null;
let checkupScene = null;
let emailsScene = null;
let licensesScene = null;
// The drawer is created after fleet/licenses/scan, so those three call it through this one arrow.
const openDrawerDeferred = (id) => drawerPage.openDrawer(id);

fleet = createFleetPage({
  $, C, FILTERS, SORTS, badge, countUp, h, healthBadge, healthIssues, healthSeverity,
  lastActivity, liveOnlineBadge, liveTime, ownerLine, relTime, rerender, searchText, serialLine,
  specLine, state, updateRelTimes, usbStatus, duplicateBadge, outdatedBadge, getScene: () => heroScene,
  openDrawer: openDrawerDeferred,
});
const { renderKpis, renderChips, renderGrid, renderHero, setFilter, setView, cardEntry, visibleMachines } = fleet;

emailsPage = createEmailsPage({ $, groupEmails, groupStats, h, state, thaiShortDate });
const { emailData, personCell, EMAIL_HEAD, emailCells, renderEmails } = emailsPage;

licensesPage = createLicensesPage({
  $, appsToVerify, badge, client, h, licenseIssues, machines, searchText, showBanner, state, toast,
  openDrawer: openDrawerDeferred,
});
const { fetchLicenses, licenseData, renderLicenses } = licensesPage;

scanPage = createScanPage({
  $, C, SCAN_GIVE_UP_MS, badge, client, h, machines, refresh, relTime, state, toast, getScene: () => scanScene,
  openDrawer: openDrawerDeferred,
  current: () => drawerPage.current(),
});
const { fetchScans, fetchAgents, notifyScans, requestScanBulk, renderScanPage, scanOf, agentOf } = scanPage;

drawerPage = createDrawer({
  $, CATEGORIES, OWNER_FIELDS, badge, buildTimeline, client, copyText, createDeviceScene, decryptPayload,
  fmtDate, h, icon, label, liveTime, machines, ownerTimeline, refresh, securityChecklist, serialLine, state,
  syncScenes, thaiShortDate, thaiTime, toast, tone, unlock, usbStatus,
  AGENT_BADGE: scanPage.AGENT_BADGE, SCAN_BUTTON: scanPage.SCAN_BUTTON, SCAN_HINT: scanPage.SCAN_HINT,
  agentOf: scanPage.agentOf, scanOf: scanPage.scanOf,
  exportMachines: (ids, onProgress) => exportPage.exportMachines(ids, onProgress),
  openExport: (preselect) => exportPage.openExport(preselect),
  requestScan: scanPage.requestScan,
});
const { openDrawer, closeDrawer, current, renderDrawer, renderTable } = drawerPage;

exportPage = createExportImport({
  $, C, SORTS, SUPABASE_ANON_KEY, SUPABASE_URL, assetXlsx, client, h, icon, machines, parseImportFile,
  refresh, relTime, state, templateXlsx, toast, unlock, uploadMachine, yieldToUi, zip,
  cardEntry: fleet.cardEntry,
});
const { openExport, openImport, closeExport, closeImport } = exportPage;

// Printed reports. checkupSettings lives in the check-up page below, so it reads through this arrow
// instead of a value; everything else is ready by now.
const printers = createPrintPages({
  $, h, state, machines, licenseData, emailData, groupStats, ownerName, personCell, emailCells, EMAIL_HEAD,
  toast, thaiDate, thaiShortDate, thaiTime, printHead, printStats, printNote, printSection, printMachineList,
  checkupSettings: () => checkupPage.checkupSettings(),
});

checkupPage = createCheckupPage({
  $, CHECKUP_DEFAULTS, badge, buildSchedule, client, h, machines, state, thaiDate, thaiShortDate, thaiTime,
  toast, printCheckup: printers.printCheckup,
});
const { checkupSettings, loadCheckupSettings, checkupSchedule, renderCheckup, fillCheckupForm, saveCheckupForm } = checkupPage;

// ---- views ---------------------------------------------------------------------------------
let loginScene = null;
function showLogin() {
  $("#appView").classList.add("hidden");
  $("#loginView").classList.remove("hidden");
  loginScene?.dispose();
  const fresh = h("canvas", { id: "loginCanvas", class: "scene", "aria-hidden": "true" });
  $("#loginCanvas").replaceWith(fresh);
  loginScene = createDeviceScene(fresh, { compact: true, camera: [0, 2.5, 6.9] }); // default screen = shield only, no fleet data
  setTimeout(() => $("#email").focus(), 300);
}

async function showApp() {
  loginScene?.dispose();
  loginScene = null;
  $("#loginView").classList.add("hidden");
  $("#appView").classList.remove("hidden");
  updateLockChip();
  $("#grid").replaceChildren(...Array.from({ length: 6 }, () => h("div", { class: "skeleton" })));
  heroScene?.dispose(); heroScene = null;
  scanScene?.dispose(); scanScene = null;
  usbScene?.dispose(); usbScene = null;
  checkupScene?.dispose(); checkupScene = null;
  emailsScene?.dispose(); emailsScene = null;
  licensesScene?.dispose(); licensesScene = null;
  syncScenes(); // builds whichever of the two (state.page defaults to "fleet") is actually on screen
  state.sig = null;
  await loadCheckupSettings();
  await refresh();
  subscribeEvents();
  state.timers.forEach(clearInterval);
  // No polling while the tab is in the background; catch up as soon as it's visible again.
  state.timers = [setInterval(() => { if (!document.hidden) refresh(false); }, POLL_MS), setInterval(updateRelTimes, 10000)];
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && state.timers.length) { refresh(); updateRelTimes(); }
});

$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = e.submitter || $("#loginForm button");
  $("#loginError").textContent = "";
  btn.disabled = true;
  const { error } = await client.auth.signInWithPassword({ email: $("#email").value.trim(), password: $("#password").value });
  btn.disabled = false;
  if (error) { $("#loginError").textContent = "เข้าสู่ระบบไม่สำเร็จ: " + error.message; return; }
  $("#password").value = "";
  const passphrase = $("#passphrase").value;
  $("#passphrase").value = "";
  await showApp();
  if (passphrase) await unlock({ passphrase });
});

$("#signOut").addEventListener("click", async () => {
  unsubscribeEvents();
  await client.auth.signOut();
  $("#alertPop").classList.add("hidden");
  state.pending = []; renderAlerts();
  state.timers.forEach(clearInterval);
  state.timers = [];
  closeDrawer();
  drawerPage.clearHistory(); // decrypted change history, cached in drawer.js
  state.key = null; state.inv.clear(); state.sig = null; checkupPage.reset();
  fleet.clearCards();
  heroScene?.dispose(); heroScene = null;
  scanScene?.dispose(); scanScene = null;
  usbScene?.dispose(); usbScene = null;
  checkupScene?.dispose(); checkupScene = null;
  emailsScene?.dispose(); emailsScene = null;
  licensesScene?.dispose(); licensesScene = null;
  $("#kpis").replaceChildren();
  showLogin();
});

$("#lockChip").addEventListener("click", togglePopover);
$("#alertBtn").addEventListener("click", toggleAlerts);
for (const b of document.querySelectorAll(".page-nav .chip[data-page]")) b.addEventListener("click", () => setPage(b.dataset.page));
$("#exportBtn").addEventListener("click", () => openExport());
$("#importBtn").addEventListener("click", () => openImport());
$("#importModal").addEventListener("click", e => { if (e.target.classList.contains("modal-backdrop")) closeImport(); });
fillCheckupForm();
$("#checkupSettings").addEventListener("input", saveCheckupForm);
$("#checkupSettings").addEventListener("submit", e => e.preventDefault());
$("#checkupPrintAll").addEventListener("click", () => printers.printCheckup(checkupSchedule(machines()).visits));
$("#emailsPrint").addEventListener("click", () => printers.printEmails());
$("#licensesPrint").addEventListener("click", () => printers.printLicenses());
$("#scanAllBtn").addEventListener("click", () => {
  const ids = machines().filter(m => agentOf(m) === "online" && !["waiting", "scanning"].includes(scanOf(m))).map(m => m.id);
  requestScanBulk(ids);
});
$("#viewCardBtn").addEventListener("click", () => setView("card"));
$("#viewTableBtn").addEventListener("click", () => setView("table"));
$("#exportModal").addEventListener("click", e => { if (e.target.classList.contains("modal-backdrop")) closeExport(); });
let searchTimer = 0;
$("#search").addEventListener("input", e => {
  state.query = e.target.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { const list = machines(); renderGrid(list, false); renderUsbPage(list); renderEmails(list); renderLicenses(list); }, 120); // one render per pause in typing
});
$("#sort").addEventListener("change", e => { state.sort = e.target.value; renderGrid(machines(), false); });
$("#drawer").addEventListener("click", e => { if (e.target.classList.contains("drawer-backdrop")) closeDrawer(); });
document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    $("#unlockPop").classList.add("hidden");
    $("#alertPop").classList.add("hidden");
    if (!$("#importModal").classList.contains("hidden")) closeImport(); // close the top-most layer only
    else if (!$("#exportModal").classList.contains("hidden")) closeExport();
    else closeDrawer();
  }
  if (e.key === "/" && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName) && !$("#appView").classList.contains("hidden")) {
    e.preventDefault(); $("#search").focus();
  }
});
document.addEventListener("click", e => {
  const pop = $("#unlockPop");
  if (!pop.classList.contains("hidden") && !pop.contains(e.target) && !$("#lockChip").contains(e.target)) pop.classList.add("hidden");
  const ap = $("#alertPop");
  // confirm() dialogs and re-rendered buttons are not inside the popover any more; only close on real outside clicks.
  if (!ap.classList.contains("hidden") && e.target.isConnected && !ap.contains(e.target) && !$("#alertBtn").contains(e.target)) ap.classList.add("hidden");
});

if (["localhost", "127.0.0.1"].includes(location.hostname)) window.__fleet = { client, state, refresh, historySize: drawerPage.historySize }; // test hook, local only

const { data } = await client.auth.getSession();
if (data.session) showApp(); else showLogin();
