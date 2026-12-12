import { createDeviceScene } from "./scene3d.js";
import { assetXlsx, zip, templateXlsx } from "./xlsx.js";
import { isV2, decryptV2, importPrivateKey } from "./crypto-v2.js";
import { parseImportFile, uploadMachine } from "./import.js";
import { buildSchedule, DEFAULTS as CHECKUP_DEFAULTS, thaiDate, thaiShortDate, thaiTime } from "./checkup.js";
import { groupEmails, groupStats, ownerName } from "./emails.js";
import { healthIssues, healthSeverity, securityChecklist } from "./health.js";
import { licenseIssues, appsToVerify } from "./licenses.js";
import { buildTimeline, ownerTimeline } from "./history.js";
import { scanState, agentState, SCAN_GIVE_UP_MS, AGENT_OFFLINE_MS } from "./scan.js";
import { h, printHead, printStats, printNote, printSection, printMachineList } from "./report.js";
import { createPrintPages } from "./print-pages.js";
import { icon as makeIcon } from "./icons.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY, PBKDF2_SALT, PBKDF2_ITERATIONS } from "./config.js";
const OFFLINE_AFTER_SEC = 90; // UsbGuard heartbeat is every 30s; three missed beats = offline
const POLL_MS = 15000;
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
const C = { ok: "#3fb950", warn: "#d29922", bad: "#f85149", idle: "#6b7482", accent: "#2dd4bf" };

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
const icon = (name, size = 16) => makeIcon(h, name, size);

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
  histCache.clear();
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
  histCache.clear();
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

// ---- KPIs, chips, grid, hero ---------------------------------------------------------------
const KPI_DEFS = [
  { key: "all", label: "เครื่องทั้งหมด", color: C.accent, value: list => list.length },
  { key: "locked", label: "ล็อค USB อยู่", color: C.ok, value: list => list.filter(m => usbStatus(m).key === "locked").length },
  { key: "offline", label: "ออฟไลน์ (ล็อคไว้)", color: C.bad, value: list => list.filter(m => usbStatus(m).key === "offline").length },
  { key: "unlocked", label: "ไม่ได้ล็อค USB", color: C.warn, value: list => list.filter(m => usbStatus(m).key === "unlocked").length },
  { key: "none", label: "ยังไม่ลงโปรแกรมล็อค", color: C.idle, value: list => list.filter(m => !m.usb).length },
  { key: "blocked", label: "อุปกรณ์ที่ถูกบล็อกตอนนี้", color: "#a371f7", value: list => list.reduce((s, m) => s + (m.usb?.blocked_count || 0), 0) },
  { key: "health", label: "ต้องดูแลเครื่อง", color: C.bad, value: list => list.filter(m => !!healthSeverity(m.inv?.data)).length },
];
function renderKpis(list) {
  const box = $("#kpis");
  if (!box.children.length) {
    for (const d of KPI_DEFS) {
      const card = h("button", { class: "kpi glass", type: "button", dataset: { key: d.key }, style: { "--kpi-color": d.color },
        on: { click: () => setFilter(state.filter === d.key ? "all" : d.key) } },
        h("div", { class: "label" }, h("i"), d.label), h("div", { class: "value" }, "0"), h("div", { class: "bar", style: { width: "0%" } }));
      box.append(card);
    }
  }
  for (const d of KPI_DEFS) {
    const card = box.querySelector(`[data-key="${d.key}"]`);
    const v = d.value(list);
    countUp(card.querySelector(".value"), v);
    const pct = d.key === "blocked" ? Math.min(100, v * 10) : list.length ? (v / list.length) * 100 : 0;
    card.querySelector(".bar").style.width = pct + "%";
    card.classList.toggle("active", state.filter === d.key && d.key !== "all");
  }
}

function renderChips(list) {
  const box = $("#chips");
  box.replaceChildren(...FILTERS.map(f => h("button", {
    class: "chip" + (state.filter === f.key ? " active" : ""), type: "button", "aria-pressed": String(state.filter === f.key),
    on: { click: () => setFilter(f.key) },
  }, f.label, h("span", { class: "count" }, list.filter(f.test).length))));
}

function setFilter(key) { state.filter = key; rerender(); }

// Cards are built once per machine and reused until that machine's data changes, so typing
// in search or switching filters only re-orders existing nodes.
const cardCache = new Map(); // id -> { sig, el, text }
function cardEntry(m) {
  const sig = JSON.stringify([m.hostname, usbStatus(m).key, m.usb?.blocked_count, m.info?.owner_name, !!m.pc,
    specLine(m), m.inv?.data?.risks?.length ?? null, healthIssues(m.inv?.data), m.usb?.agent_version, m.usb?.other_seen]);
  let entry = cardCache.get(m.id);
  if (!entry || entry.sig !== sig) {
    entry = { sig, el: machineCard(m), text: searchText(m) };
    cardCache.set(m.id, entry);
  }
  return entry;
}

function visibleMachines(list) {
  const q = state.query.trim().toLowerCase();
  const f = FILTERS.find(x => x.key === state.filter) ?? FILTERS[0];
  return list.filter(f.test).filter(m => !q || cardEntry(m).text.includes(q)).sort(SORTS[state.sort]);
}

function machineCard(m) {
  const st = usbStatus(m);
  const spec = specLine(m);
  const card = h("article", {
    class: "card glass", tabindex: "0", role: "button", "aria-label": `เปิดรายละเอียด ${m.hostname}`,
    style: { "--status-color": st.color },
    on: {
      click: () => openDrawer(m.id),
      keydown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDrawer(m.id); } },
      animationend: e => e.currentTarget.classList.remove("enter"), // lets the hover tilt take over
    },
  },
    h("div", { class: "card-head" }, h("span", { class: "dot " + st.dot, title: st.label }), h("h3", { title: m.hostname }, m.hostname)),
    ownerLine(m),
    serialLine(m.id),
    spec ? h("div", { class: "specs", title: spec }, spec) : null,
    h("div", { class: "badges" },
      liveOnlineBadge(m.id),
      badge(st.short, st.tone),
      m.usb?.blocked_count > 0 ? badge(`บล็อกอยู่ ${m.usb.blocked_count} อุปกรณ์`, "bad") : null,
      duplicateBadge(m), outdatedBadge(m),
      m.pc ? badge("มีข้อมูลเครื่อง", "info") : badge("ยังไม่มีข้อมูลเครื่อง"),
      m.inv?.data?.risks?.length ? badge(`ความเสี่ยง ${m.inv.data.risks.length}`, "warn") : null,
      healthBadge(m)),
    h("div", { class: "card-foot" },
      h("span", null, "USB: ", m.usb ? liveTime(m.id, "usb") : "—"),
      h("span", null, "สแกน: ", m.pc ? liveTime(m.id, "pc") : "—")));
  return card;
}

let viewMode = "card";
try { viewMode = localStorage.getItem("fc.view") === "table" ? "table" : "card"; } catch { /* storage blocked: keep the default */ }
function setView(mode) {
  viewMode = mode;
  try { localStorage.setItem("fc.view", mode); } catch { /* preference just isn't remembered */ }
  rerender();
}
function syncViewButtons() {
  for (const [id, mode] of [["#viewCardBtn", "card"], ["#viewTableBtn", "table"]]) {
    $(id).classList.toggle("active", viewMode === mode);
    $(id).setAttribute("aria-pressed", String(viewMode === mode));
  }
}
function renderMachinesTable(shown) {
  const head = ["สถานะ", "ชื่อเครื่อง", "เจ้าของ", "แผนก", "สเปก", "สุขภาพเครื่อง", "ถูกบล็อก", "ส่งข้อมูลล่าสุด"];
  const rows = shown.map(m => {
    const st = usbStatus(m), act = lastActivity(m);
    const open = () => openDrawer(m.id);
    return h("tr", { tabindex: "0", on: { click: open, keydown: e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } } } },
      h("td", null, h("span", { style: { display: "inline-flex", gap: "8px", alignItems: "center", whiteSpace: "nowrap" } }, h("span", { class: "dot " + st.dot }), badge(st.short, st.tone), liveOnlineBadge(m.id))),
      h("td", { class: "mname" }, m.hostname),
      h("td", null, m.info?.owner_name || "—"),
      h("td", null, m.info?.department || "—"),
      h("td", null, specLine(m) || "—"),
      h("td", null, m.inv?.data ? (healthBadge(m) || badge("ปกติ", "ok")) : "—"),
      h("td", { class: "num" }, m.usb?.blocked_count > 0 ? badge(String(m.usb.blocked_count), "bad") : "0"),
      h("td", null, act ? relTime(act) : "—"));
  });
  $("#machinesTable").replaceChildren(h("thead", null, h("tr", null, ...head.map(t => h("th", null, t)))), h("tbody", null, ...rows));
}

function renderGrid(list, animate) {
  const ids = new Set(list.map(m => m.id));
  for (const id of cardCache.keys()) if (!ids.has(id)) cardCache.delete(id);
  const shown = visibleMachines(list);
  syncViewButtons();
  $("#grid").classList.toggle("hidden", viewMode === "table");
  $("#machinesTableWrap").classList.toggle("hidden", viewMode !== "table");
  if (viewMode === "table") renderMachinesTable(shown);
  else {
    const els = shown.map(m => cardEntry(m).el);
    if (animate) els.forEach((el, i) => { el.classList.add("enter"); el.style.animationDelay = Math.min(i * 45, 700) + "ms"; });
    $("#grid").replaceChildren(...els);
  }
  const empty = $("#gridEmpty");
  empty.classList.toggle("hidden", shown.length > 0);
  empty.textContent = list.length ? "ไม่พบเครื่องที่ตรงกับการค้นหาหรือตัวกรอง" : "ยังไม่มีเครื่องรายงานเข้ามา — ติดตั้ง UsbGuard หรือส่งข้อมูลจาก ITAssetChecker";
  updateRelTimes();
}

let heroScene = null;
let scanScene = null;
function renderHero(list) {
  const withUsb = list.filter(m => m.usb);
  const locked = withUsb.filter(m => usbStatus(m).key === "locked").length;
  const pct = withUsb.length ? Math.round((locked / withUsb.length) * 100) : 0;
  const color = !withUsb.length ? C.accent : pct >= 90 ? C.ok : pct >= 60 ? C.warn : C.bad;
  heroScene?.setScreen({ mode: "gauge", percent: pct, label: "ล็อค USB และออนไลน์", sub: `${locked} จาก ${withUsb.length} เครื่องที่มีโปรแกรมล็อค`, color });
  const owners = list.filter(m => m.info?.owner_name).length;
  $("#heroSub").textContent = `${list.length} เครื่อง · ระบุเจ้าของแล้ว ${owners} · มีข้อมูลเครื่อง ${state.pcs.length}` +
    (state.key ? " · ปลดล็อคข้อมูลแล้ว" : " · ข้อมูลเครื่องยังล็อคอยู่");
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

// ---- remote scan: the PC's hidden ITAssetChecker --poll task picks requests up within a minute ----
async function fetchScans() {
  const { data, error } = await client.from("scan_requests").select("machine_id,requested_at,claimed_at");
  state.scansReady = !error; // schema.sql not re-run yet: the button stays disabled
  state.scans = new Map((data || []).map(r => [r.machine_id, r]));
}
const scanOf = m => scanState(state.scans.get(m.id), m.pc?.updated_at);

async function fetchAgents() {
  const { data, error } = await client.from("scan_agents").select("machine_id,last_seen");
  if (!error) state.agents = new Map(data.map(r => [r.machine_id, r.last_seen]));
}
const agentOf = m => agentState(state.agents.get(m.id));

// Toast once when a scan this page was waiting on has landed.
function notifyScans(list) {
  for (const m of list) {
    const s = scanOf(m);
    if (s === "waiting" || s === "scanning") state.scanBusy.add(m.id);
    else if (state.scanBusy.delete(m.id))
      toast(s === "idle" ? `${m.hostname}: สแกนเสร็จ ข้อมูลล่าสุดขึ้นเว็บแล้ว` : `${m.hostname}: สแกนไม่สำเร็จ ลองกดสแกนใหม่`, s === "idle" ? "ok" : "bad");
  }
}

const SCAN_BUTTON = {
  idle: ["สแกนตอนนี้", false],
  waiting: ["รอเครื่องรับคำสั่ง… (กดเพื่อส่งใหม่)", false], // PC may be off for days: keep re-sendable
  scanning: ["กำลังสแกน…", true],
  failed: ["สแกนไม่สำเร็จ · ลองใหม่", false],
};
const SCAN_HINT = "สั่งให้เครื่องสแกนแล้วส่งข้อมูลล่าสุดขึ้นเว็บแบบเงียบๆ (ไม่มีหน้าต่างเด้ง)\nเครื่องต้องเปิดอยู่และเปิด \"สแกนจากเว็บ\" ใน ITAssetChecker ไว้แล้ว — ดูสถานะออนไลน์/ออฟไลน์ก่อนกด\nหมายเหตุ: สแกนจากเว็บไม่เห็นบัญชีอีเมล ต้องให้คนที่เครื่องนั้นกดสแกนเองเป็นครั้งคราว";
const AGENT_BADGE = {
  online: ["ออนไลน์ (สแกนจากเว็บได้)", "ok"],
  offline: ["ไม่ออนไลน์ (ปิดอยู่หรือสลีป)", "bad"],
  unknown: ["ยังไม่เปิดสแกนจากเว็บ", ""],
};

async function requestScan() {
  const m = current();
  if (!m) return;
  const btn = $("#drawerScan");
  btn.disabled = true;
  const { error } = await client.rpc("request_scan", { p_machine_id: m.id });
  if (error) { btn.disabled = false; toast("สั่งสแกนไม่สำเร็จ: " + error.message, "bad"); return; }
  toast(`ส่งคำสั่งสแกนแล้ว รอเครื่อง ${m.hostname} รับคำสั่ง (ประมาณ 1 นาที)`, "ok");
  await refresh();
}

// ---- สแกนเครื่อง page: request_scan on every machine whose agent is online right now ----------
async function requestScanBulk(ids) {
  if (!ids.length) return;
  state.scanRun = { ids: new Set(ids), startedAt: Date.now() };
  renderScanPage(machines());
  const failed = [];
  for (const id of ids) {
    const { error } = await client.rpc("request_scan", { p_machine_id: id });
    if (error) failed.push(id);
  }
  if (failed.length === ids.length) { state.scanRun = null; toast("สั่งสแกนไม่สำเร็จ: " + failed.length + " เครื่อง", "bad"); renderScanPage(machines()); return; }
  toast(`ส่งคำสั่งสแกนแล้ว ${ids.length - failed.length} จาก ${ids.length} เครื่อง รอเครื่องรับคำสั่ง`, "ok");
  await refresh();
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
      // Polling still catches up every 15 s; this only tells the admin alerts may be late.
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") showBanner("การแจ้งเตือนแบบเรียลไทม์เชื่อมต่อไม่ได้ ระบบจะอัปเดตทุก 15 วินาทีแทน", "warn");
    });
}

function unsubscribeEvents() {
  if (state.channel) client.removeChannel(state.channel);
  state.channel = null;
}

// Only the page actually on screen (and not behind the drawer) keeps a live 3D scene: built fresh
// every time its page is shown, disposed the moment it's left — the same build-on-open/dispose-on-close
// pattern the machine drawer already used, instead of pausing/resuming one scene across visibility
// changes (relying on ResizeObserver/IntersectionObserver to resume it reliably turned out not to work).
const SCENE_OPTS = { compact: true, camera: [0, 2.5, 6.9] };
function syncScenes() {
  const covered = !!state.openId;
  for (const canvasId of ["heroCanvas", "scanCanvas"]) {
    const page = canvasId === "heroCanvas" ? "fleet" : "scan";
    const on = !covered && state.page === page;
    const cur = canvasId === "heroCanvas" ? heroScene : scanScene;
    if (!on) {
      cur?.dispose();
      if (canvasId === "heroCanvas") heroScene = null; else scanScene = null;
      continue;
    }
    if (cur) continue; // already built for this page
    const old = document.getElementById(canvasId);
    const fresh = h("canvas", { id: canvasId, class: "scene", "aria-hidden": "true" });
    old.replaceWith(fresh);
    const sc = createDeviceScene(fresh, SCENE_OPTS);
    if (canvasId === "heroCanvas") heroScene = sc; else scanScene = sc;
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

// ---- check-up appointments: due = last ITAssetChecker scan + cycle, printed as a PDF ----------
// Settings are kept in the admin's Supabase account (auth user_metadata.checkup), so every browser
// that logs in with that account sees the same values. No table or schema change needed.
// shortcut: one shared set per login account; if several admins ever need their own, move it to a table.
let checkupStore = {};
const checkupSettings = () => ({ ...CHECKUP_DEFAULTS, ...checkupStore });
async function loadCheckupSettings() {
  const { data, error } = await client.auth.getUser(); // fresh from the server, not this browser's cached session
  if (error) { toast("โหลดค่าตั้งนัดตรวจเช็คไม่สำเร็จ ใช้ค่าเริ่มต้นไปก่อน", "bad"); return; }
  checkupStore = data.user?.user_metadata?.checkup || {};
  fillCheckupForm();
}
let checkupSaveTimer = 0;
let checkupNotified = false;
function checkupSchedule(list) {
  return buildSchedule(list.map(m => ({ id: m.id, hostname: m.hostname, owner: m.info?.owner_name || "", lastScan: m.pc?.last_seen || null })), checkupSettings());
}
function renderCheckup(list) {
  const { due, visits } = checkupSchedule(list);
  const overdue = due.filter(m => m.status === "overdue").length;
  const count = $("#checkupCount");
  count.textContent = due.length;
  count.classList.toggle("count-off", !due.length);
  count.style.background = overdue ? "rgba(239, 68, 68, 0.35)" : "";
  if (!checkupNotified && due.length) {
    checkupNotified = true;
    toast(`ถึงกำหนดตรวจเช็ค ${due.length} เครื่อง` + (overdue ? ` (เลยกำหนดแล้ว ${overdue})` : "") + " · ดูที่หน้า นัดตรวจเช็ค", overdue ? "bad" : "");
  }
  if (state.page !== "checkup") return;
  $("#checkupSummary").textContent = due.length
    ? `เลยกำหนด/ยังไม่เคยสแกน ${overdue} เครื่อง · ใกล้ถึงกำหนด ${due.length - overdue} เครื่อง · ${visits.length} วันนัด`
    : "";
  $("#checkupEmpty").classList.toggle("hidden", visits.length > 0);
  $("#checkupList").replaceChildren(...visits.map(v => h("section", { class: "usb-machine glass" },
    h("div", { class: "checkup-day" },
      h("h3", null, thaiDate(v.date)),
      h("span", { class: "muted" }, `${v.items.length} เครื่อง · ${thaiTime(v.items[0].at)} – ${thaiTime(v.items.at(-1).at)}`),
      h("button", { class: "btn small", type: "button", on: { click: () => printCheckup([v]) } }, "พิมพ์ / PDF วันนี้")),
    h("div", { class: "table-wrap" }, h("table", null,
      h("thead", null, h("tr", null, ...["เวลา", "เจ้าของเครื่อง", "ชื่อเครื่อง", "ซีเรียล", "สแกนล่าสุด", "ครบกำหนด", "สถานะ"].map(t => h("th", null, t)))),
      h("tbody", null, ...v.items.map(m => h("tr", null,
        h("td", null, thaiTime(m.at)),
        h("td", null, m.owner || "ยังไม่ระบุเจ้าของ"),
        h("td", null, m.hostname),
        h("td", { class: "mono" }, m.id),
        h("td", null, m.lastScan ? thaiShortDate(new Date(m.lastScan)) : "ยังไม่เคยสแกน"),
        h("td", null, thaiShortDate(m.dueAt)),
        h("td", null, m.status === "overdue" ? badge("เลยกำหนด", "bad") : badge("ใกล้ถึง", "warn"))))))))));
}
function fillCheckupForm() {
  const s = checkupSettings(), form = $("#checkupSettings");
  for (const [k, v] of Object.entries(s)) if (form.elements[k]) form.elements[k].value = v;
}
function saveCheckupForm() {
  const form = $("#checkupSettings");
  if (!form.checkValidity()) return; // keep the last good settings while a field is half-typed
  const s = {};
  for (const k of Object.keys(CHECKUP_DEFAULTS)) s[k] = form.elements[k].type === "number" ? Number(form.elements[k].value) : form.elements[k].value;
  checkupStore = s;
  renderCheckup(machines());
  clearTimeout(checkupSaveTimer);
  checkupSaveTimer = setTimeout(async () => { // one save per pause in typing
    const { error } = await client.auth.updateUser({ data: { checkup: s } });
    toast(error ? "บันทึกค่าตั้งนัดตรวจเช็คไม่สำเร็จ: " + error.message : "บันทึกค่าตั้งนัดตรวจเช็คแล้ว", error ? "bad" : "ok");
  }, 800);
}

// Printed reports live in print-pages.js; the factory is built on the first click so every value it
// reads (state, machines()) is the live one.
let printPages = null;
const printers = () => printPages ??= createPrintPages({
  $, h, state, machines, checkupSettings, licenseData, emailData, groupStats, ownerName,
  personCell, emailCells, EMAIL_HEAD, toast, thaiDate, thaiShortDate, thaiTime,
  printHead, printStats, printNote, printSection, printMachineList,
});
function printCheckup(visits) { return printers().printCheckup(visits); }
function printLicenses() { return printers().printLicenses(); }
function printEmails() { return printers().printEmails(); }

// ---- email accounts by domain (from the decrypted ITAssetChecker scan) -------------------------
function emailData(list) {
  const scanned = list.filter(m => m.inv?.data);
  const missing = list.filter(m => !m.inv?.data); // locked, wrong key, or never scanned
  const groups = groupEmails(scanned.map(m => ({ id: m.id, hostname: m.hostname, info: m.info, lastScan: m.pc?.last_seen,
    emails: (m.inv.data.emailAccounts || []).map(e => ({ email: e.email, source: e.source, windowsUser: e.windowsUser })) })));
  const noEmail = scanned.filter(m => !groups.some(g => g.rows.some(r => r.id === m.id)));
  return { groups, missing, noEmail };
}
const personCell = r => r.name ? (r.nickname ? `${r.name} (ชื่อเล่น)` : r.name) : "ยังไม่ระบุ";
const EMAIL_HEAD = ["อีเมล", "ผู้ใช้", "แผนก", "ตำแหน่ง", "ชื่อเครื่อง", "ซีเรียล", "พบที่", "ผู้ใช้ Windows", "สแกนล่าสุด"];
const emailCells = r => [r.email, personCell(r), r.department || "-", r.jobTitle || "-", r.hostname, r.id,
  r.sources.join(", ") || "-", r.windowsUsers.join(", ") || "-", r.lastScan ? thaiShortDate(new Date(r.lastScan)) : "-"];
function renderEmails(list) {
  if (state.page !== "emails") return;
  const { groups, missing } = emailData(list);
  const q = state.query.trim().toLowerCase();
  const shown = groups.map(g => ({ ...g, rows: g.rows.filter(r => !q || emailCells(r).join(" ").toLowerCase().includes(q)) })).filter(g => g.rows.length);
  $("#emailsSummary").textContent = groups.map(g => `@${g.domain} ${groupStats(g).emails} อีเมล`).join(" · ") +
    (missing.length ? ` · ยังไม่มีข้อมูลเครื่อง/ยังล็อค ${missing.length} เครื่อง` : "");
  const empty = $("#emailsEmpty");
  empty.textContent = !state.key ? "ข้อมูลเครื่องยังล็อคอยู่ กดปุ่มปลดล็อคด้านบนก่อน จึงจะเห็นอีเมล" : q ? "ไม่พบอีเมลที่ตรงกับคำค้น" : "ยังไม่พบอีเมลในข้อมูลเครื่อง";
  empty.classList.toggle("hidden", shown.length > 0);
  $("#emailsList").replaceChildren(...shown.map(g => {
    const st = groupStats(g);
    return h("section", { class: "usb-machine glass" },
      h("div", { class: "checkup-day" }, h("h3", null, "@" + g.domain),
        h("span", { class: "muted" }, `${st.emails} อีเมล · ${st.machines} เครื่อง · ${st.departments} แผนก`)),
      h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, ...EMAIL_HEAD.map(t => h("th", null, t)))),
        h("tbody", null, ...g.rows.map(r => h("tr", null, ...emailCells(r).map((c, i) => h("td", { class: i === 5 ? "mono" : "" }, c))))))));
  }));
}
// ---- licences & Windows support (from the decrypted ITAssetChecker scan) ----------------------
const LIC_STATUS = { licensed: ["มีลิขสิทธิ์", "ok"], unlicensed: ["ไม่มีลิขสิทธิ์", "bad"], unchecked: ["ยังไม่ตรวจ", "warn"] };
async function fetchLicenses() {
  const { data, error } = await client.from("software_licenses").select("machine_id,app_key,licensed");
  state.swLicReady = !error;
  state.swLic = new Map((data || []).map(r => [`${r.machine_id}|${r.app_key}`, r.licensed]));
}
// licensed: true / false, or null to clear back to "not checked".
async function saveLicense(machineId, app, licensed) {
  const q = licensed === null
    ? client.from("software_licenses").delete().eq("machine_id", machineId).eq("app_key", app.key)
    : client.from("software_licenses").upsert({ machine_id: machineId, app_key: app.key, app_name: app.name, licensed }, { onConflict: "machine_id,app_key" });
  const { error } = await q;
  if (error) { toast("บันทึกไม่สำเร็จ: " + error.message, "bad"); return; }
  if (licensed === null) state.swLic.delete(`${machineId}|${app.key}`); else state.swLic.set(`${machineId}|${app.key}`, licensed);
  renderLicenses(machines());
}
function licenseData(list) {
  const scanned = list.filter(m => m.inv?.data);
  const rows = scanned.map(m => ({ m, issues: licenseIssues(m.inv.data) })).filter(r => r.issues.length)
    .sort((a, b) => b.issues.filter(i => i.sev === "bad").length - a.issues.filter(i => i.sev === "bad").length || a.m.hostname.localeCompare(b.m.hostname, "th"));
  const apps = appsToVerify(scanned.map(m => ({ id: m.id, hostname: m.hostname, owner: m.info?.owner_name, data: m.inv.data })), state.swLic);
  return { scanned, rows, apps };
}
function renderLicenses(list) {
  if (state.page !== "licenses") return;
  const q = state.query.trim().toLowerCase();
  const d = licenseData(list);
  const rows = d.rows.filter(r => !q || searchText(r.m).includes(q));
  const apps = d.apps.filter(a => a.open.length || state.openApp === a.key)
    .filter(a => !q || a.name.toLowerCase().includes(q) || a.machines.some(m => m.hostname.toLowerCase().includes(q)));
  const eol = rows.filter(r => r.issues.some(i => i.key === "windows")).length;
  $("#licensesSummary").textContent = `${rows.length} เครื่องมีปัญหา · Windows หมดซัพพอร์ต ${eol} เครื่อง · โปรแกรมที่ยังต้องตรวจลิขสิทธิ์ ${d.apps.filter(a => a.open.length).length} รายการ` +
    (list.length > d.scanned.length ? ` · ยังไม่มีข้อมูล/ยังล็อค ${list.length - d.scanned.length} เครื่อง` : "");
  if (!state.swLicReady) showBanner("ยังไม่ได้สร้างตาราง software_licenses (รัน supabase/schema.sql ใหม่) — ปุ่มยืนยันลิขสิทธิ์จะยังบันทึกไม่ได้", "warn");
  const empty = $("#licensesEmpty");
  empty.textContent = !state.key ? "ข้อมูลเครื่องยังล็อคอยู่ กดปุ่มปลดล็อคด้านบนก่อน จึงจะเห็นรายงาน" : "ไม่พบปัญหาลิขสิทธิ์หรือ Windows หมดซัพพอร์ต";
  empty.classList.toggle("hidden", rows.length > 0 || apps.length > 0);
  const head = (title, sub) => h("div", { class: "checkup-day" }, h("h3", null, title), h("span", { class: "muted" }, sub));
  const tbl = (cols, body) => h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, ...cols.map(t => h("th", null, t)))), h("tbody", null, ...body)));
  const btn = (text, onClick, cls = "ghost") => h("button", { class: `btn ${cls} small`, type: "button", on: { click: onClick } }, text);
  const appSection = a => {
    const open = state.openApp === a.key;
    const licensed = a.machines.length - a.open.length;
    const shown = state.showLicensed ? a.machines : a.open;
    return h("section", { class: "usb-machine glass" },
      h("button", { class: "checkup-day", type: "button", "aria-expanded": String(open),
        style: { width: "100%", textAlign: "left", background: "none", border: "0", color: "inherit", cursor: "pointer" },
        on: { click: () => { state.openApp = open ? null : a.key; renderLicenses(machines()); } } },
        h("h3", null, (open ? "▾ " : "▸ ") + a.name),
        h("span", { class: "muted" }, `${a.publisher || "-"} · ยังต้องตรวจ ${a.open.length} จาก ${a.machines.length} เครื่อง` + (licensed ? ` · ยืนยันมีลิขสิทธิ์แล้ว ${licensed}` : ""))),
      open ? h("div", null,
        licensed ? h("label", { class: "muted" },
          h("input", { type: "checkbox", checked: state.showLicensed, on: { change: e => { state.showLicensed = e.target.checked; renderLicenses(machines()); } } }),
          ` แสดงเครื่องที่ยืนยันมีลิขสิทธิ์แล้ว (${licensed})`) : null,
        tbl(["ชื่อเครื่อง", "เจ้าของ", "สถานะ", "ยืนยัน"], shown.map(m => h("tr", null,
          h("td", null, btn(m.hostname, () => openDrawer(m.id))), h("td", null, m.owner || "-"),
          h("td", null, badge(...LIC_STATUS[m.status])),
          h("td", null, h("div", { class: "pills" },
            m.status !== "licensed" ? btn("มีลิขสิทธิ์", () => saveLicense(m.id, a, true), "primary") : null,
            m.status !== "unlicensed" ? btn("ไม่มีลิขสิทธิ์", () => saveLicense(m.id, a, false)) : null,
            m.status !== "unchecked" ? btn("ล้าง", () => saveLicense(m.id, a, null)) : null)))))) : null);
  };
  $("#licensesList").replaceChildren(
    ...(rows.length ? [h("section", { class: "usb-machine glass" }, head("เครื่องที่มีปัญหา", `${rows.length} เครื่อง`),
      tbl(["ชื่อเครื่อง", "เจ้าของ", "ปัญหา"], rows.map(r => h("tr", null, h("td", null, r.m.hostname), h("td", null, r.m.info?.owner_name || "-"),
        h("td", null, h("div", { class: "pills" }, r.issues.map(i => badge(i.label, i.sev))))))))] : []),
    ...(apps.length ? [h("h3", null, "โปรแกรมที่ต้องตรวจลิขสิทธิ์ (กดชื่อโปรแกรมเพื่อดูเครื่องและยืนยัน)"), ...apps.map(appSection)] : []));
}

function renderScanPage(list) {
  if (state.page !== "scan") return;
  const online = list.filter(m => agentOf(m) === "online");
  const sendable = online.filter(m => !["waiting", "scanning"].includes(scanOf(m)));
  const chip = $("#scanOnlineCount");
  chip.textContent = online.length;
  chip.classList.toggle("count-off", !online.length);
  $("#scanSub").textContent = state.scansReady
    ? `ออนไลน์พร้อมสแกน ${online.length} จาก ${list.length} เครื่อง`
    : "ยังไม่ได้สร้างตาราง scan_requests (รัน supabase/schema.sql ใหม่)";
  $("#scanAllBtn").disabled = !state.scansReady || !sendable.length;

  if (state.scanRun) {
    const byId = new Map(list.map(m => [m.id, m]));
    const ids = [...state.scanRun.ids];
    const done = ids.filter(id => scanOf(byId.get(id) || {}) !== "waiting").length;
    const timedOut = Date.now() - state.scanRun.startedAt > SCAN_GIVE_UP_MS;
    if (done === ids.length || timedOut) {
      state.scanRun = null;
      toast(timedOut ? `หมดเวลารอ: ${ids.length - done} เครื่องยังไม่รับคำสั่ง` : `สแกนครบ ${ids.length} เครื่องแล้ว`, timedOut ? "bad" : "ok");
    } else {
      scanScene?.setScreen({ mode: "gauge", percent: Math.round((done / ids.length) * 100), label: "กำลังสแกน…",
        sub: `${done} จาก ${ids.length} เครื่องรับคำสั่งแล้ว`, color: C.accent });
    }
  }
  if (!state.scanRun) scanScene?.setScreen({ mode: "gauge", percent: 0, label: "พร้อมสั่งสแกน", sub: `${online.length} เครื่องออนไลน์`, color: C.accent });

  const rows = list.slice()
    .sort((a, b) => (agentOf(b) === "online") - (agentOf(a) === "online") || a.hostname.localeCompare(b.hostname, "th"))
    .map(m => {
      const [agentLabel, agentTone] = AGENT_BADGE[agentOf(m)];
      const [scanLabel, scanBusy] = SCAN_BUTTON[scanOf(m)];
      const canSend = agentOf(m) === "online" && !scanBusy;
      const lastSeen = state.agents.get(m.id);
      return h("tr", null,
        h("td", null, h("button", { class: "btn ghost small", type: "button", on: { click: () => openDrawer(m.id) } }, m.hostname)),
        h("td", null, m.info?.owner_name || "—"),
        h("td", null, badge(agentLabel, agentTone)),
        h("td", null, badge(scanLabel, scanBusy ? "warn" : "")),
        h("td", null, lastSeen ? relTime(lastSeen) : "—"),
        h("td", null, h("button", { class: "btn small", type: "button", disabled: !canSend || !state.scansReady,
          on: { click: () => requestScanBulk([m.id]) } }, "สแกน")));
    });
  $("#scanTable").replaceChildren(
    h("thead", null, h("tr", null, ...["ชื่อเครื่อง", "เจ้าของ", "สถานะเครื่อง", "สถานะสแกน", "ออนไลน์ล่าสุด", ""].map(t => h("th", null, t)))),
    h("tbody", null, ...rows));
  $("#scanEmpty").classList.toggle("hidden", list.length > 0);
}

// ---- data ----------------------------------------------------------------------------------
let refreshing = null;
function refresh() {
  refreshing ??= doRefresh().finally(() => { refreshing = null; }); // never two polls at once
  return refreshing;
}
async function doRefresh() {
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
  await Promise.all([fetchPending(), fetchRevokes(), fetchScans(), fetchAgents()]);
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

// ---- drawer --------------------------------------------------------------------------------
let deviceScene = null;
function openDrawer(id) {
  state.openId = id;
  state.tab = "overview";
  state.drawerVersion = null;
  buildDrawerShell();
  renderDrawer();
  syncScenes();
  $("#drawer").classList.add("open");
  $("#drawer").setAttribute("aria-hidden", "false");
  setTimeout(() => $("#drawerClose")?.focus(), 50);
}
function closeDrawer() {
  if (!state.openId) return;
  state.openId = null;
  syncScenes();
  $("#drawer").classList.remove("open");
  $("#drawer").setAttribute("aria-hidden", "true");
  const scene = deviceScene;
  deviceScene = null;
  setTimeout(() => scene?.dispose(), 600);
}

function buildDrawerShell() {
  const panel = $("#drawerPanel");
  deviceScene?.dispose();
  const canvas = h("canvas", { class: "scene", "aria-hidden": "true" });
  panel.replaceChildren(
    h("div", { class: "drawer-head" },
      h("div", { class: "device-3d" }, canvas),
      h("div", { class: "drawer-title" },
        h("h2", null, h("span", { class: "dot", id: "dTitleDot" }), h("span", { id: "dTitle" })),
        h("div", { id: "dSerial" }),
        h("div", { class: "badges", id: "dBadges", style: { marginTop: "8px" } }),
        h("form", { class: "owner-edit", id: "ownerForm", on: { submit: e => { e.preventDefault(); saveOwner(); } } },
          ...OWNER_FIELDS.map(([key, label]) => h("label", { class: "owner-field" }, h("span", null, label),
            h("input", { class: "input", name: key, maxlength: "100", autocomplete: "off" }))),
          h("button", { class: "btn primary small", type: "submit", id: "ownerSave" }, "บันทึก")),
        h("div", { class: "owner-meta", id: "ownerMeta" })),
      h("div", { class: "head-actions" },
        h("button", { class: "btn small primary", id: "drawerScan", type: "button", title: SCAN_HINT, on: { click: requestScan } },
          icon("refresh", 15), h("span", { id: "drawerScanText" }, SCAN_BUTTON.idle[0])),
        h("button", { class: "btn small", id: "drawerExport", type: "button", title: "ส่งออกเครื่องนี้เป็น Excel (รูปแบบเดียวกับ ITAssetChecker)",
          on: { click: () => (state.key && current()?.inv?.data ? exportMachines([state.openId]) : openExport([state.openId])) } },
          icon("download", 15), "ส่งออก Excel"),
        h("button", { class: "close", id: "drawerClose", type: "button", "aria-label": "ปิด", on: { click: closeDrawer } }, icon("close", 18)))),
    h("nav", { class: "tabs", id: "dTabs", role: "tablist" }),
    h("div", { class: "drawer-body", id: "dBody" }));
  requestAnimationFrame(() => { deviceScene = createDeviceScene(canvas, { compact: true, interactive: true, camera: [0, 2.4, 6.6], fov: 34 }); renderDrawerHead(); });
}

function current() { return machines().find(m => m.id === state.openId); }

function renderDrawerHead(m = current()) {
  if (!m) return;
  const st = usbStatus(m);
  $("#dTitleDot").className = "dot " + st.dot;
  $("#dTitle").textContent = m.hostname;
  $("#dSerial").replaceChildren(serialLine(m.id));
  const [agentLabel, agentTone] = AGENT_BADGE[agentOf(m)];
  $("#dBadges").replaceChildren(...[badge(st.label, st.tone), m.usb?.blocked_count > 0 ? badge(`บล็อกอยู่ ${m.usb.blocked_count} อุปกรณ์`, "bad") : null, badge(agentLabel, agentTone)].filter(Boolean)); // replaceChildren(null) would print "null"
  const form = $("#ownerForm");
  // Rows saved before the split have only owner_name: show it under ชื่อ so saving doesn't drop it.
  const legacy = m.info && !OWNER_FIELDS.some(([k]) => m.info[k]) ? { first_name: m.info.owner_name } : {};
  for (const [key] of OWNER_FIELDS) {
    const input = form.elements[key];
    if (!form.contains(document.activeElement)) input.value = m.info?.[key] ?? legacy[key] ?? "";
    input.disabled = !state.infoReady;
  }
  $("#ownerSave").disabled = !state.infoReady;
  $("#ownerMeta").textContent = !state.infoReady ? "ยังไม่ได้สร้างตาราง machine_info"
    : m.info ? `แก้ไขล่าสุดโดย ${m.info.updated_by || "—"} · ${fmtDate(m.info.updated_at)}` : "ยังไม่เคยบันทึกเจ้าของเครื่องนี้";
  const [scanText, scanBusy] = SCAN_BUTTON[scanOf(m)];
  $("#drawerScanText").textContent = state.scansReady ? scanText : "สแกนจากเว็บ (ยังไม่ได้ตั้งค่า)";
  $("#drawerScan").disabled = scanBusy || !state.scansReady;
  $("#drawerScan").title = state.scansReady ? SCAN_HINT : "ยังไม่ได้สร้างตาราง scan_requests (รัน supabase/schema.sql ใหม่)";
  deviceScene?.setScreen({ mode: "device", title: m.hostname.length > 18 ? m.hostname.slice(0, 17) + "…" : m.hostname,
    sub: m.info?.owner_name || st.short, color: st.color, locked: st.key === "locked" || st.key === "offline" });
}

async function saveOwner() {
  const m = current();
  if (!m) return;
  const form = $("#ownerForm");
  // owner_name null: the server trigger rebuilds it from the fields (all empty -> cleared).
  const row = { machine_id: m.id, owner_name: null };
  for (const [key] of OWNER_FIELDS) row[key] = form.elements[key].value.trim() || null;
  $("#ownerSave").disabled = true;
  const { error } = await client.from("machine_info").upsert(row, { onConflict: "machine_id" });
  $("#ownerSave").disabled = false;
  if (error) { toast("บันทึกไม่สำเร็จ: " + error.message, "bad"); return; }
  document.activeElement?.blur();
  const typed = OWNER_FIELDS.map(([k]) => row[k]).filter(Boolean).join(" · ");
  toast(typed ? `บันทึกเจ้าของเครื่อง: ${typed}` : "ล้างข้อมูลเจ้าของเครื่องแล้ว", "ok");
  await refresh();
}

// ---- change history (ประวัติการเปลี่ยนแปลง): fetched + decrypted on demand, cached per machine ----
const histCache = new Map(); // machine_id -> { timeline: [...], owners: [...] } | "loading" | "error"
async function loadHistory(machineId) {
  if (histCache.has(machineId) || !state.key) return;
  histCache.set(machineId, "loading");
  try {
    const key = state.key;
    const [{ data: snaps, error: e1 }, { data: owners, error: e2 }] = await Promise.all([
      client.from("computers_history").select("payload_enc,payload_iv,captured_at").eq("machine_id", machineId).order("captured_at"),
      client.from("machine_info_history").select("owner_name,department,changed_at,changed_by").eq("machine_id", machineId).order("changed_at"),
    ]);
    if (e1 || e2) throw e1 || e2;
    const inv = state.inv.get(machineId);
    const snapshots = [];
    for (const row of snaps) {
      let data = null;
      try { data = JSON.parse(await decryptPayload(key, row.payload_enc, row.payload_iv)); } catch { /* skip undecryptable snapshot */ }
      snapshots.push({ at: row.captured_at, data });
    }
    if (inv?.data) snapshots.push({ at: inv.version, data: inv.data });
    const ownerRows = owners.map(r => ({ owner_name: r.owner_name, department: r.department, updated_at: r.changed_at, updated_by: r.changed_by }));
    histCache.set(machineId, { timeline: buildTimeline(snapshots), owners: ownerTimeline(ownerRows, state.info.find(i => i.machine_id === machineId)) });
  } catch (e) { histCache.set(machineId, "error:" + e.message); }
  if (state.openId === machineId && state.tab === "history") { state.drawerVersion = null; renderDrawer(); }
}
function historyPane(m) {
  const cached = histCache.get(m.id);
  if (!state.key) return h("p", { class: "empty" }, "ข้อมูลเครื่องยังล็อคอยู่ กดปุ่มปลดล็อคด้านบนก่อน จึงจะเห็นประวัติ");
  if (cached === undefined || cached === "loading") { loadHistory(m.id); return h("p", { class: "empty" }, "กำลังโหลดประวัติ…"); }
  if (typeof cached === "string") return h("p", { class: "empty" }, "โหลดประวัติไม่สำเร็จ: " + cached.replace(/^error:/, ""));
  const { timeline, owners } = cached;
  if (!timeline.length && !owners.length) return h("p", { class: "empty" }, "ยังไม่พบการเปลี่ยนแปลงที่บันทึกไว้ (เริ่มเก็บประวัติตั้งแต่เปิดใช้ฟีเจอร์นี้)");
  const when = at => thaiShortDate(new Date(at)) + " " + thaiTime(new Date(at));
  const row = (k, v) => [h("div", { class: "k" }, k), h("div", null, v)];
  const ownerRow = o => row(when(o.at),
    `${o.from.owner || "ไม่มี"} (${o.from.department || "-"}) → ${o.to.owner || "ไม่มี"} (${o.to.department || "-"})` + (o.by ? ` · โดย ${o.by}` : ""));
  const changeRow = t => row(when(t.to), h("div", null, t.changes.map(c => h("div", null, c.text))));
  return h("div", { class: "section" },
    owners.length ? h("div", null, h("h3", null, icon("users", 16), "ประวัติเจ้าของเครื่อง"),
      h("div", { class: "kv", style: { marginBottom: "16px" } }, owners.slice().reverse().flatMap(ownerRow))) : null,
    timeline.length ? h("div", null, h("h3", null, icon("list", 16), "ประวัติเครื่อง (RAM / ดิสก์ / โปรแกรม)"),
      h("div", { class: "kv" }, timeline.slice().reverse().filter(t => t.changes.length).flatMap(changeRow))) : null);
}

function tabsFor(m) {
  const tabs = [{ key: "overview", label: "ภาพรวม", icon: "eye" }];
  if (!m.pc) return tabs;
  tabs.push({ key: "history", label: "ประวัติ", icon: "list" });
  const d = m.inv?.data;
  if (!d) return [...tabs, ...CATEGORIES.map(c => ({ ...c }))];
  const known = new Set(CATEGORIES.map(c => c.key));
  const extra = Object.keys(d).filter(k => !known.has(k)).map(k => ({ key: k, label: label(k), icon: "list" }));
  return [...tabs, ...CATEGORIES.filter(c => c.key in d), ...extra, { key: "raw", label: "ข้อมูลดิบ (JSON)", icon: "code" }]
    .map(t => ({ ...t, count: Array.isArray(d[t.key]) ? d[t.key].length : null }));
}

function renderDrawer() {
  const m = current();
  if (!m) { closeDrawer(); return; }
  renderDrawerHead(m);
  const version = JSON.stringify([m.pc?.updated_at, !!m.inv?.data, m.usb?.enabled, m.usb?.blocked_count, m.usb?.last_reason, usbStatus(m).key, m.info?.owner_name, m.info?.updated_at]);
  if (version === state.drawerVersion) return; // keep table search/sort while nothing changed
  state.drawerVersion = version;

  const tabs = tabsFor(m);
  if (!tabs.some(t => t.key === state.tab)) state.tab = "overview";
  const nav = $("#dTabs");
  nav.replaceChildren(...tabs.map(t => h("button", {
    class: "tab" + (t.key === state.tab ? " active" : ""), type: "button", role: "tab", "aria-selected": String(t.key === state.tab),
    dataset: { key: t.key }, on: { click: () => { state.tab = t.key; state.drawerVersion = null; renderDrawer(); } },
  }, icon(t.icon, 15), t.label, t.count != null ? h("span", { class: "count" + (t.alert && t.count ? " alert" : "") }, t.count) : null)),
  h("span", { class: "tab-ink" }));
  requestAnimationFrame(() => {
    const active = nav.querySelector(".tab.active"), ink = nav.querySelector(".tab-ink");
    if (active && ink) { ink.style.left = active.offsetLeft + "px"; ink.style.width = active.offsetWidth + "px"; active.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  });

  $("#dBody").replaceChildren(h("div", { class: "pane", role: "tabpanel" }, renderPane(m, state.tab)));
}

function renderPane(m, tab) {
  if (tab === "overview") return overviewPane(m);
  if (tab === "history") return historyPane(m);
  const d = m.inv?.data;
  if (!d) return lockedPane(m);
  if (tab === "raw") {
    const json = JSON.stringify(d, null, 2);
    return [h("div", { class: "table-tools" }, h("span", { class: "muted" }, "ข้อมูลทั้งหมดที่ ITAssetChecker ส่งมา ไม่มีการตัดหรือแปลง"),
      h("button", { class: "btn small", type: "button", style: { marginLeft: "auto" }, on: { click: () => copyText(json) } }, icon("copy", 14), "คัดลอก")),
      h("pre", { class: "log" }, json)];
  }
  const cat = CATEGORIES.find(c => c.key === tab);
  const value = d[tab];
  if (tab === "log") return h("pre", { class: "log" }, (value || []).join("\n") || "—");
  return h("div", { class: "section" }, h("h3", null, icon(cat?.icon || "list", 16), cat?.label || label(tab)), renderValue(value, tab, true));
}

function lockedPane(m) {
  if (m.inv?.error) return h("div", { class: "locked-pane" }, h("div", { class: "lock-icon" }, icon("alert", 30)),
    h("h3", null, "ถอดรหัสข้อมูลเครื่องนี้ไม่ได้"), h("p", { class: "muted" }, "ข้อมูลเครื่องนี้ถูกส่งมาด้วยรหัสถอดข้อมูลคนละตัวกับที่ใช้ปลดล็อคอยู่ ให้สแกนและส่งจากเครื่องนี้ใหม่ด้วยรหัสเดียวกับเครื่องอื่น"));
  const input = h("input", { class: "input", type: "password", placeholder: "รหัสถอดข้อมูลเครื่อง", autocomplete: "off" });
  return h("div", { class: "locked-pane" }, h("div", { class: "lock-icon" }, icon("lock", 30)),
    h("h3", null, "ข้อมูลเครื่องถูกเข้ารหัสไว้"),
    h("p", { class: "muted" }, "ใส่รหัสถอดข้อมูลเครื่อง (ตัวเดียวกับใน config.json ของ ITAssetChecker) เพื่อดูข้อมูลทุกหมวด รหัสนี้ไม่ถูกส่งออกไปไหน"),
    h("form", { on: { submit: async e => { e.preventDefault(); const p = input.value; input.value = ""; if (p) await unlock(p); } } },
      input, h("button", { class: "btn primary", type: "submit" }, icon("unlock", 16), "ปลดล็อค")));
}

const tile = (k, v, opts = {}) => h("div", { class: "tile" + (opts.onClick ? " link" : ""), style: { animationDelay: (opts.i || 0) * 40 + "ms" },
  on: opts.onClick ? { click: opts.onClick } : null }, h("div", { class: "k" }, k), h("div", { class: "v" }, v));

const CHECK_ICON = { pass: "✓", warn: "!", fail: "✕", unknown: "?" };
const CHECK_BADGE = { pass: ["ผ่าน", "ok"], warn: ["ควรตรวจ", "warn"], fail: ["ไม่ผ่าน", "bad"], unknown: ["ไม่มีข้อมูล", ""] };
function healthSection(d) {
  const r = securityChecklist(d);
  const color = { ok: "var(--neon-emerald)", warn: "var(--neon-amber)", bad: "var(--neon-rose)" }[r.grade.tone] || "var(--faint)";
  const ring = h("div", { class: "score-ring", style: { "--p": r.score ?? 0, "--c": color } },
    h("div", { class: "num" }, h("b", null, r.score ?? "—"), h("span", null, r.grade.label)));
  const row = i => h("div", { class: "check-row" },
    h("span", { class: "check-ico " + i.state, "aria-hidden": "true" }, CHECK_ICON[i.state]),
    h("div", null, h("div", { class: "check-title" }, i.label), i.detail ? h("div", { class: "check-detail" }, i.detail) : null),
    badge(...CHECK_BADGE[i.state]));
  return h("div", { class: "section" }, h("h3", null, icon("shield", 16), "สุขภาพระบบและการป้องกัน"),
    h("div", { class: "health-card" },
      h("div", { class: "score-box" }, ring, h("div", { class: "score-sub" }, `ผ่าน ${r.passed} จาก ${r.known} มาตรการ`)),
      h("div", { class: "check-list" }, r.items.map(row))));
}

function overviewPane(m) {
  const st = usbStatus(m);
  const out = [];
  out.push(h("div", { class: "section" }, h("h3", null, icon("usb", 16), "การล็อค USB (UsbGuard)"),
    m.usb ? h("div", { class: "tiles" },
      tile("สถานะ", badge(st.label, st.tone)),
      tile("อุปกรณ์ที่ถูกบล็อกตอนนี้", String(m.usb.blocked_count), { i: 1 }),
      tile("เหตุผลที่บล็อกล่าสุด", m.usb.last_reason || "—", { i: 2 }),
      tile("ส่งสัญญาณล่าสุด", h("span", null, liveTime(m.id, "usb"), h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400" } }, fmtDate(m.usb.last_seen))), { i: 3 }))
      : h("p", { class: "muted" }, "เครื่องนี้ยังไม่ได้ติดตั้ง UsbGuard หรือยังไม่เคยส่งสถานะเข้ามา")));

  if (!m.pc) {
    out.push(h("div", { class: "section" }, h("h3", null, icon("cpu", 16), "ข้อมูลเครื่อง (ITAssetChecker)"),
      h("p", { class: "muted" }, "ยังไม่มีข้อมูลเครื่องนี้ — เปิด ITAssetChecker บนเครื่อง กดสแกน แล้วกด ส่งขึ้นเว็บ")));
    return out;
  }
  const d = m.inv?.data;
  if (!d) { out.push(lockedPane(m)); return out; }

  out.push(healthSection(d));
  const x = d.hardware || {};
  out.push(h("div", { class: "section" }, h("h3", null, icon("cpu", 16), "สเปกเครื่อง"), h("div", { class: "tiles" },
    tile("ผู้ผลิต / รุ่น", [x.manufacturer, x.model].filter(Boolean).join(" ") || "—"),
    tile("CPU", h("span", null, x.cpuName || "—", h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400" } }, `${x.cpuCores ?? "?"} คอร์ · ${x.cpuThreads ?? "?"} เธรด`)), { i: 1 }),
    tile("RAM ทั้งหมด", x.totalRAM || "—", { i: 2 }),
    tile("ระบบปฏิบัติการ", h("span", null, x.osCaption || "—", h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400" } }, `เวอร์ชัน ${x.osVersion || "?"} · บิลด์ ${x.osBuild || "?"}`)), { i: 3 }),
    tile("การ์ดจอ", (x.gpUs || x.gpus || []).join(", ") || "—", { i: 4 }),
    tile("ซีเรียล BIOS", h("span", { class: "mono" }, x.biosSerial || "—"), { i: 5 }),
    tile("สแกนล่าสุด", h("span", null, liveTime(m.id, "pc"), h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400" } }, fmtDate(m.pc.last_seen))), { i: 6 }))));

  if (d.disks?.length) {
    out.push(h("div", { class: "section" }, h("h3", null, icon("disk", 16), "พื้นที่ดิสก์"), h("div", { class: "tiles" },
      d.disks.map((k, i) => tile(`${k.driveLetter || "?"} ${k.label || ""}`.trim(), h("div", null,
        usageBar(k.freePercent), h("div", { class: "muted", style: { fontSize: "12px", fontWeight: "400", marginTop: "4px" } },
          `ว่าง ${k.freeGB} GB จาก ${k.totalGB} GB (${k.fileSystem || "?"})`)), { i })))));
  }

  const s = d.security || {};
  const pill = (k, v, bad = false) => tile(k, badge(v === true ? "เปิด" : v === false ? "ปิด" : (v || "—"), bad ? (tone(v) === "ok" ? "warn" : tone(v) === "bad" ? "ok" : "") : tone(v)));
  out.push(h("div", { class: "section" }, h("h3", null, icon("shield", 16), "ความปลอดภัยโดยสรุป"), h("div", { class: "tiles" },
    pill("ไฟร์วอลล์ (Domain)", s.firewallDomain), pill("ไฟร์วอลล์ (Private)", s.firewallPrivate), pill("ไฟร์วอลล์ (Public)", s.firewallPublic),
    pill("Defender แบบเรียลไทม์", s.defenderRealTime), pill("UAC", s.uacEnabled), pill("Remote Desktop (RDP)", s.rdpEnabled, true),
    tile("BitLocker", h("div", { class: "pills" }, (s.bitLocker || []).length ? s.bitLocker.map(b => badge(`${b.driveLetter} ${b.protectionStatus}`, tone(b.protectionStatus))) : "—")),
    tile("อัปเดตล่าสุด", s.latestHotfix || "—"))));

  const counts = CATEGORIES.filter(c => Array.isArray(d[c.key]) && c.key !== "log");
  out.push(h("div", { class: "section" }, h("h3", null, icon("list", 16), "จำนวนรายการในแต่ละหมวด (คลิกเพื่อเปิด)"), h("div", { class: "tiles" },
    counts.map((c, i) => tile(c.label, h("span", { style: { fontSize: "22px", color: c.alert && d[c.key].length ? "#fca5a5" : null } }, String(d[c.key].length)),
      { i, onClick: () => { state.tab = c.key; state.drawerVersion = null; renderDrawer(); } })))));
  return out;
}

function usageBar(freePercent) {
  const free = Number(freePercent);
  const used = Number.isFinite(free) ? Math.max(0, Math.min(100, 100 - free)) : 0;
  const cls = free < 10 ? "bad" : free < 20 ? "warn" : "";
  return h("div", { class: "usage", title: `ว่าง ${freePercent}%` },
    h("div", { class: "track" }, h("div", { class: "fill " + cls, style: { width: used + "%" } })), h("span", { class: "num" }, `${used.toFixed(0)}%`));
}

// ---- generic rendering: shows every field, whatever its shape -------------------------------
function renderValue(v, key = "", top = false) {
  if (v == null || v === "") return h("span", { class: "muted" }, "—");
  if (typeof v === "boolean") return h("span", { class: "bool " + (v ? "yes" : "no") }, v ? "✓ ใช่" : "✗ ไม่ใช่");
  if (Array.isArray(v)) {
    if (!v.length) return h("span", { class: "muted" }, top ? "ไม่มีรายการ" : "—");
    if (v.every(x => x == null || typeof x !== "object")) return h("div", { class: "pills" }, v.map(x => badge(String(x ?? "—"))));
    return renderTable(v, { searchable: top || v.length > 8 });
  }
  if (typeof v === "object") return renderKV(v);
  return String(v);
}

function renderKV(obj) {
  return h("div", { class: "kv" }, Object.entries(obj).flatMap(([k, v]) => [
    h("div", { class: "k", title: k }, label(k)), h("div", null, renderValue(v, k)),
  ]));
}

function renderTable(rows, { searchable = true } = {}) {
  const cols = [];
  for (const r of rows) for (const k of Object.keys(r ?? {})) if (!cols.includes(k)) cols.push(k);
  let sortKey = null, sortDir = 1, query = "";
  const tbody = h("tbody");
  const countEl = h("span", { class: "count" });
  const headCells = cols.map(k => h("th", { title: `${k} — คลิกเพื่อเรียง`, on: { click: () => { sortDir = sortKey === k ? -sortDir : 1; sortKey = k; draw(); } } },
    label(k), h("span", { class: "arrow" }, "▲")));

  const cellText = v => v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  function draw() {
    let list = rows;
    if (query) { const q = query.toLowerCase(); list = list.filter(r => cols.some(k => cellText(r?.[k]).toLowerCase().includes(q))); }
    if (sortKey) {
      list = [...list].sort((a, b) => {
        const x = a?.[sortKey], y = b?.[sortKey];
        if (typeof x === "number" && typeof y === "number") return (x - y) * sortDir;
        return cellText(x).localeCompare(cellText(y), "th", { numeric: true }) * sortDir;
      });
    }
    headCells.forEach((th, i) => {
      th.classList.toggle("sorted", cols[i] === sortKey);
      th.querySelector(".arrow").textContent = cols[i] === sortKey && sortDir < 0 ? "▼" : "▲";
    });
    tbody.replaceChildren(...list.map(r => h("tr", null, cols.map(k => {
      const v = r?.[k];
      if (k.toLowerCase() === "freepercent" && v != null) return h("td", null, h("div", null, String(v)), usageBar(v));
      return h("td", { class: typeof v === "number" ? "num" : null }, renderValue(v, k));
    }))));
    countEl.textContent = query ? `แสดง ${list.length} จาก ${rows.length} รายการ` : `${rows.length} รายการ`;
  }
  draw();

  const tools = h("div", { class: "table-tools" },
    searchable ? h("input", { class: "input", type: "search", placeholder: "ค้นหาในตารางนี้…", on: { input: e => { query = e.target.value; draw(); } } }) : null,
    countEl);
  return h("div", null, tools, h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, headCells)), tbody)));
}

// ---- Excel export (same format as ITAssetChecker's "Export Excel") ---------------------------
function download(bytes, filename, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = h("a", { href: url, download: filename, style: { display: "none" } });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const safeName = s => String(s).replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").trim() || "unknown";
const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD

// File named after the machine's owner. Owner with several machines -> "<owner>_<computer>";
// no owner yet -> "ไม่ระบุเจ้าของ_<computer>" so it's obvious which still need one.
function exportFileName(m, ownerCount) {
  const computer = safeName(m.inv.data.hardware?.computerName || m.hostname);
  const owner = m.info?.owner_name?.trim();
  if (!owner) return `ไม่ระบุเจ้าของ_${computer}`;
  return ownerCount.get(owner.toLowerCase()) > 1 ? `${safeName(owner)}_${computer}` : safeName(owner);
}

// One .xlsx per machine; several machines -> one .zip of them.
async function exportMachines(ids, onProgress = () => {}) {
  const list = machines().filter(m => ids.includes(m.id));
  const ready = list.filter(m => m.inv?.data);
  const skipped = list.filter(m => !m.inv?.data).map(m => m.hostname);
  if (!ready.length) { toast("ไม่มีเครื่องที่ส่งออกได้ (ต้องมีข้อมูลเครื่องและปลดล็อคแล้ว)", "bad"); return false; }

  const ownerCount = new Map();
  for (const m of ready) {
    const o = m.info?.owner_name?.trim().toLowerCase();
    if (o) ownerCount.set(o, (ownerCount.get(o) || 0) + 1);
  }
  const all = ready.length === state.pcs.length;
  const root = `IT_Asset_${all ? "ทั้งหมด" : ready.length + "เครื่อง"}_${today()}`;
  const files = [], used = new Set();
  for (const [i, m] of ready.entries()) {
    onProgress(i + 1, ready.length);
    // zip layout: <root>/<แผนก>/<owner>.xlsx — extracting gives one folder per department
    const dept = m.info?.department?.trim() ? safeName(m.info.department) : "ไม่ระบุแผนก";
    let name = `${dept}/${exportFileName(m, ownerCount)}`;
    if (used.has(name.toLowerCase())) name += `_${safeName(m.id)}`; // still clashing (same owner + same hostname)
    used.add(name.toLowerCase());
    files.push({ name: `${root}/${name}.xlsx`, data: await assetXlsx(m.inv.data) });
    await yieldToUi();
  }

  if (files.length === 1) {
    download(files[0].data, files[0].name.split("/").pop(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  } else {
    download(await zip(files), `${root}.zip`, "application/zip");
  }
  toast(`ส่งออกแล้ว ${files.length} เครื่อง` + (skipped.length ? ` (ข้าม ${skipped.length} เครื่องที่ไม่มีข้อมูล)` : ""), "ok");
  return true;
}

function closeExport() { $("#exportModal").classList.add("hidden"); }

function openExport(preselect = []) {
  const modal = $("#exportModal"), panel = $("#exportPanel");
  modal.classList.remove("hidden");
  const heading = [h("h2", null, icon("sheet", 20), "ส่งออกข้อมูลเครื่องเป็น Excel"),
    h("p", { class: "muted" }, "รูปแบบเดียวกับปุ่ม Export Excel ของ ITAssetChecker · 1 ไฟล์ต่อ 1 เครื่อง · เลือกหลายเครื่องจะได้ไฟล์ .zip แตกออกมาเป็นโฟลเดอร์แยกตามแผนก")];

  if (!state.key) {
    const input = h("input", { class: "input", type: "password", placeholder: "รหัสถอดข้อมูลเครื่อง", autocomplete: "off" });
    panel.replaceChildren(...heading, h("div", { class: "locked-pane", style: { margin: "20px auto" } },
      h("div", { class: "lock-icon" }, icon("lock", 30)),
      h("p", { class: "muted" }, "ต้องปลดล็อคข้อมูลเครื่องก่อน ไฟล์ Excel สร้างจากข้อมูลที่ถอดรหัสในเบราว์เซอร์นี้เท่านั้น"),
      h("form", { on: { submit: async e => { e.preventDefault(); const p = input.value; input.value = ""; if (p && await unlock(p)) openExport(preselect); } } },
        input, h("button", { class: "btn primary", type: "submit" }, icon("unlock", 16), "ปลดล็อค"))),
      h("div", { class: "modal-foot" }, h("button", { class: "btn", type: "button", on: { click: closeExport } }, "ปิด")));
    setTimeout(() => input.focus(), 30);
    return;
  }

  const all = machines().sort(SORTS.name);
  const exportable = all.filter(m => m.inv?.data);
  const noData = all.length - exportable.length;
  const selected = new Set(preselect.filter(id => exportable.some(m => m.id === id)));
  let query = "";

  const listEl = h("div", { class: "pick-list" });
  const countEl = h("span", { class: "muted" });
  const goBtn = h("button", { class: "btn primary", type: "button" });
  const visible = () => exportable.filter(m => !query || cardEntry(m).text.includes(query));

  function update() {
    countEl.textContent = `เลือก ${selected.size} จาก ${exportable.length} เครื่อง`;
    goBtn.disabled = !selected.size;
    goBtn.replaceChildren(icon("download", 16), selected.size > 1 ? `ส่งออก ${selected.size} เครื่อง (.zip)` : "ส่งออก (.xlsx)");
  }
  function drawList() {
    const rows = visible();
    listEl.replaceChildren(...(rows.length ? rows.map(m => {
      const box = h("input", { type: "checkbox", on: { change: e => { e.target.checked ? selected.add(m.id) : selected.delete(m.id); update(); } } });
      box.checked = selected.has(m.id);
      return h("label", { class: "pick-row" }, box,
        h("span", { class: "pick-main" }, h("b", null, m.hostname), h("span", { class: "muted" }, m.info?.owner_name || "ยังไม่ระบุเจ้าของ")),
        h("span", { class: "mono muted" }, m.id),
        h("span", { class: "muted" }, "สแกน ", relTime(m.pc?.last_seen)));
    }) : [h("p", { class: "muted", style: { padding: "16px" } }, "ไม่พบเครื่องที่ตรงกับคำค้น")]));
  }

  goBtn.addEventListener("click", async () => {
    goBtn.disabled = true;
    const ok = await exportMachines([...selected], (i, n) => { goBtn.replaceChildren(icon("download", 16), `กำลังสร้างไฟล์ ${i}/${n}…`); });
    update();
    if (ok) closeExport();
  });

  panel.replaceChildren(...heading,
    h("div", { class: "table-tools" },
      h("input", { class: "input", type: "search", placeholder: "ค้นหาชื่อเครื่อง เจ้าของ ซีเรียล…",
        on: { input: e => { query = e.target.value.trim().toLowerCase(); drawList(); } } }),
      h("button", { class: "btn small", type: "button", on: { click: () => { visible().forEach(m => selected.add(m.id)); drawList(); update(); } } }, "เลือกทั้งหมด"),
      h("button", { class: "btn small ghost", type: "button", on: { click: () => { selected.clear(); drawList(); update(); } } }, "ล้าง")),
    listEl,
    noData ? h("p", { class: "muted", style: { fontSize: "12px", margin: "8px 0 0" } },
      `อีก ${noData} เครื่องยังไม่มีข้อมูลจาก ITAssetChecker หรือถอดรหัสไม่ได้ จึงไม่อยู่ในรายการ`) : null,
    h("div", { class: "modal-foot" }, countEl, h("button", { class: "btn ghost", type: "button", on: { click: closeExport } }, "ยกเลิก"), goBtn));
  drawList();
  update();
}

// ---- Import: historical machines from a filled-in .xlsx template ---------------------------
// Serial-number collision rule (explicit, not guessed): if a machine_id already has a row in
// `computers`, ask per file whether to overwrite it or skip — never silently overwrite real data.
function closeImport() { $("#importModal").classList.add("hidden"); }

function openImport() {
  const modal = $("#importModal"), panel = $("#importPanel");
  modal.classList.remove("hidden");
  const heading = [h("h2", null, icon("upload", 20), "นำเข้าข้อมูลเครื่องเก่า"),
    h("p", { class: "muted" }, "1 ไฟล์ Excel ต่อ 1 เครื่อง รูปแบบเดียวกับที่ ITAssetChecker ส่งออก (เพิ่มชีท Owner) · เลือกได้หลายไฟล์พร้อมกัน")];

  const rows = []; // { file, status, machineId, hostname, owner, data, error, existing, decision }
  const listEl = h("div", { class: "pick-list" });
  const goBtn = h("button", { class: "btn primary", type: "button", disabled: true }, icon("upload", 16), "นำเข้า");
  const fileInput = h("input", { class: "input", type: "file", accept: ".xlsx", multiple: true });

  function rowReady(r) { return r.status === "ready" || (r.status === "conflict" && r.decision === "overwrite"); }
  function updateGoBtn() {
    const n = rows.filter(rowReady).length;
    goBtn.disabled = !n || rows.some(r => r.status === "checking" || r.status === "parsing" || r.status === "uploading");
    goBtn.replaceChildren(icon("upload", 16), n ? `นำเข้า ${n} เครื่อง` : "นำเข้า");
  }

  function drawRows() {
    listEl.replaceChildren(...(rows.length ? rows.map(r => {
      const sub = r.status === "error" ? h("span", { style: { color: C.bad } }, r.error)
        : r.status === "conflict" ? h("span", { style: { color: C.warn } },
            `มีข้อมูลสแกนจริงอยู่แล้ว (อัปเดตล่าสุด ${relTime(r.existing.updated_at)}) — `,
            h("button", { class: "btn small", type: "button", on: { click: () => { r.decision = "overwrite"; drawRows(); updateGoBtn(); } } }, r.decision === "overwrite" ? "✓ ทับข้อมูลเดิม" : "ทับข้อมูลเดิม"),
            " ",
            h("button", { class: "btn small ghost", type: "button", on: { click: () => { r.decision = "skip"; drawRows(); updateGoBtn(); } } }, r.decision === "skip" ? "✓ ข้ามเครื่องนี้" : "ข้ามเครื่องนี้"))
        : h("span", { class: "muted" }, { parsing: "กำลังอ่านไฟล์…", checking: "กำลังตรวจสอบซีเรียล…", ready: "พร้อมนำเข้า", uploading: "กำลังอัปโหลด…", done: "นำเข้าแล้ว" }[r.status] || "");
      return h("div", { class: "pick-row" },
        h("span", { class: "pick-main" }, h("b", null, r.hostname || r.file.name), h("span", { class: "muted" }, [r.owner?.firstName, r.owner?.lastName].filter(Boolean).join(" ") || "ยังไม่ระบุเจ้าของ")),
        h("span", { class: "mono muted" }, r.machineId || ""), sub);
    }) : [h("p", { class: "muted", style: { padding: "16px" } }, "ยังไม่ได้เลือกไฟล์")]));
  }

  fileInput.addEventListener("change", async () => {
    const files = [...fileInput.files];
    fileInput.value = "";
    for (const file of files) {
      const r = { file, status: "parsing", hostname: file.name, machineId: "", owner: null, data: null, error: null, existing: null, decision: null };
      rows.push(r);
      drawRows(); updateGoBtn();
      try {
        const parsed = await parseImportFile(file);
        Object.assign(r, parsed, { status: "checking" });
        drawRows();
        const { data: existing } = await client.from("computers").select("machine_id,updated_at").eq("machine_id", r.machineId);
        r.existing = existing && existing[0] ? existing[0] : null;
        r.status = r.existing ? "conflict" : "ready";
      } catch (e) {
        r.status = "error"; r.error = e.message || String(e);
      }
      drawRows(); updateGoBtn();
    }
  });

  goBtn.addEventListener("click", async () => {
    goBtn.disabled = true;
    const toUpload = rows.filter(rowReady);
    let ok = 0, fail = 0;
    for (const r of toUpload) {
      r.status = "uploading"; drawRows();
      try {
        await uploadMachine(r, { supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY });
        r.status = "done"; ok++;
      } catch (e) {
        r.status = "error"; r.error = e.message || String(e); fail++;
      }
      drawRows(); updateGoBtn();
    }
    toast(`นำเข้าสำเร็จ ${ok} เครื่อง` + (fail ? ` (ล้มเหลว ${fail} เครื่อง)` : ""), fail && !ok ? "bad" : "ok");
    if (ok) refresh();
  });

  panel.replaceChildren(...heading,
    h("div", { class: "table-tools" },
      h("button", { class: "btn small", type: "button", on: { click: async () => download(await templateXlsx(), "เทมเพลตนำเข้าเครื่องเก่า.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") } },
        icon("download", 16), "ดาวน์โหลดเทมเพลต"),
      fileInput),
    listEl,
    h("div", { class: "modal-foot" }, h("button", { class: "btn ghost", type: "button", on: { click: closeImport } }, "ปิด"), goBtn));
  drawRows();
  updateGoBtn();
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
  const r = $("#lockChip").getBoundingClientRect();
  pop.style.top = r.bottom + 10 + "px";
  pop.style.left = Math.max(12, Math.min(window.innerWidth - 332, r.right - 320)) + "px";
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
}

// ---- views ---------------------------------------------------------------------------------
let loginScene = null;
function showLogin() {
  $("#appView").classList.add("hidden");
  $("#loginView").classList.remove("hidden");
  loginScene?.dispose();
  loginScene = null; // the sign-in screen is a quiet brand panel: nothing should render behind the form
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
  syncScenes(); // builds whichever of the two (state.page defaults to "fleet") is actually on screen
  state.sig = null;
  await loadCheckupSettings();
  await refresh();
  subscribeEvents();
  state.timers.forEach(clearInterval);
  // No polling while the tab is in the background; catch up as soon as it's visible again.
  state.timers = [setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS), setInterval(updateRelTimes, 10000)];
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
  state.key = null; state.inv.clear(); state.sig = null; checkupNotified = false; checkupStore = {};
  cardCache.clear();
  heroScene?.dispose(); heroScene = null;
  scanScene?.dispose(); scanScene = null;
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
$("#checkupPrintAll").addEventListener("click", () => printCheckup(checkupSchedule(machines()).visits));
$("#emailsPrint").addEventListener("click", printEmails);
$("#licensesPrint").addEventListener("click", printLicenses);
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

if (["localhost", "127.0.0.1"].includes(location.hostname)) window.__fleet = { client, state, refresh }; // test hook, local only

const { data } = await client.auth.getSession();
if (data.session) showApp(); else showLogin();
