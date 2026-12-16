// Fleet health alerts: pure logic, no DOM, so it can be tested with node (test/test-health.mjs).
import { adminIssues } from "./admin-status.js";
import { APPROVED_ADMINS } from "./config.js";
// Reads one machine's decrypted inventory (`inv.data`) and flags what needs attention.
const isOn = v => v === true || /^(on|enabled|true|yes|protected|protection on|1)$/i.test(String(v)) || String(v).includes("เปิด");
const isOff = v => v === false || /^(off|disabled|false|no|unprotected|protection off|0)$/i.test(String(v)) || String(v).includes("ปิด");

// One UAC rule for both the card badge and the drawer checklist.
const isAdminUser = v => /^yes$/i.test(String(v));
function uacIssue(s) {
  if (isOff(s.uacEnabled)) return { sev: "warn", label: "UAC ปิดอยู่" };
  if (/disabled/i.test(String(s.uacEnableLua))) return { sev: "bad", label: "UAC ปิด (EnableLUA = 0) ไม่มี prompt ยืนยันรหัส" };
  if (/ElevateWithoutPrompt/i.test(String(s.uacAdminPrompt))) {
    const admin = isAdminUser(s.currentUserIsAdmin);
    return { sev: admin ? "bad" : "warn", label: admin
      ? "ผู้ใช้ประจำเป็น admin และ UAC ยกสิทธิ์โดยไม่ถามรหัส"
      : "บัญชี admin ยกสิทธิ์โดยไม่ถาม (ผู้ใช้ทั่วไปยังถูกถามรหัสตามปกติ)" };
  }
  return null;
}

/** data: AssetData payload (`m.inv.data`). Returns [{ key, sev: "bad"|"warn", label }], worst first. */
export function healthIssues(data) {
  const out = [];
  if (!data) return out;
  for (const d of data.disks || []) {
    const free = Number(d.freePercent);
    if (!Number.isFinite(free)) continue;
    if (free < 10) out.push({ key: "disk", sev: "bad", label: `ดิสก์ ${d.driveLetter || "?"} เหลือ ${free}%` });
    else if (free < 20) out.push({ key: "disk", sev: "warn", label: `ดิสก์ ${d.driveLetter || "?"} เหลือ ${free}%` });
  }
  const s = data.security || {};
  // ITAssetChecker leaves DefenderRealTime=false when the Defender query fails; the fleet uses Defender only,
  // so that means the service is stopped/broken, but it is not proof of "off" -> warn with its own wording.
  if (isOff(s.defenderRealTime)) {
    if (/unable to query/i.test(s.defenderLastFullScan || "")) out.push({ key: "defender", sev: "warn", label: "ตรวจสถานะ Defender ไม่ได้ (บริการอาจถูกปิดหรือเสีย)" });
    else out.push({ key: "defender", sev: "bad", label: "Defender แบบเรียลไทม์ปิดอยู่" });
  }
  const fw = [s.firewallDomain, s.firewallPrivate, s.firewallPublic];
  const fwOff = fw.filter(isOff).length;
  if (fwOff === 3) out.push({ key: "firewall", sev: "bad", label: "ไฟร์วอลล์ปิดทุกโปรไฟล์" });
  else if (fwOff > 0) out.push({ key: "firewall", sev: "warn", label: `ไฟร์วอลล์ปิด ${fwOff}/3 โปรไฟล์` });
  const uac = uacIssue(s);
  if (uac) out.push({ key: "uac", ...uac });
  if (isOn(s.rdpEnabled)) out.push({ key: "rdp", sev: "warn", label: "เปิด Remote Desktop (RDP)" });
  const blOff = (s.bitLocker || []).filter(b => isOff(b.protectionStatus)); // "Unknown" (locked/unreadable volume) is not "off"
  if (blOff.length) out.push({ key: "bitlocker", sev: "warn", label: `BitLocker ไม่ได้เปิด ${blOff.length}/${s.bitLocker.length} ไดรฟ์` });

  out.push(...adminIssues(data, APPROVED_ADMINS));

  const rank = { bad: 0, warn: 1 };
  return out.sort((a, b) => rank[a.sev] - rank[b.sev]);
}

/** Worst severity across a machine's issues, or null if healthy. */
export function healthSeverity(data) {
  const issues = healthIssues(data);
  return issues.some(i => i.sev === "bad") ? "bad" : issues.length ? "warn" : null;
}

const WEIGHTS = { defender: 25, firewall: 20, bitlocker: 20, admin: 20, disk: 15, uac: 10, rdp: 10 };
const POINTS = { pass: 1, warn: 0.5, fail: 0 };

/**
 * Drawer checklist + 0-100 score from one machine's `inv.data`. Items: { key, label, detail, state: pass|warn|fail|unknown }.
 * "unknown" (no data / query failed) is left out of the score instead of counting as a failure.
 * Thresholds match healthIssues() so the card badge and the drawer never disagree.
 */
export function securityChecklist(data) {
  const s = data?.security || {};
  const items = [];
  const add = (key, label, state, detail = "") => items.push({ key, label, state, detail });

  const defQueryFailed = /unable to query/i.test(s.defenderLastFullScan || "");
  const defOff = isOff(s.defenderRealTime), defOn = isOn(s.defenderRealTime);
  add("defender", "Windows Defender (Real-time)", defQueryFailed ? "unknown" : defOn ? "pass" : defOff ? "fail" : "unknown",
    defQueryFailed ? "ตรวจสถานะไม่ได้ (บริการอาจถูกปิดหรือเสีย)" : s.defenderSignatureVersion ? `ฐานข้อมูลไวรัส ${s.defenderSignatureVersion}` : "");

  const bl = s.bitLocker || [];
  if (!bl.length) add("bitlocker", "BitLocker (เข้ารหัสไดรฟ์)", "unknown", "ไม่พบไดรฟ์ที่รองรับ");
  else {
    const on = bl.filter(b => isOn(b.protectionStatus)).length, off = bl.filter(b => isOff(b.protectionStatus)).length;
    add("bitlocker", "BitLocker (เข้ารหัสไดรฟ์)", off === 0 ? (on ? "pass" : "unknown") : on === 0 ? "fail" : "warn", bl.map(b => `${b.driveLetter} ${b.protectionStatus}`).join(" · "));
  }

  const fw = [["Domain", s.firewallDomain], ["Private", s.firewallPrivate], ["Public", s.firewallPublic]];
  if (fw.every(([, v]) => !isOn(v) && !isOff(v))) add("firewall", "Windows Firewall", "unknown");
  else {
    const off = fw.filter(([, v]) => isOff(v));
    add("firewall", "Windows Firewall", off.length === 0 ? "pass" : off.length === 3 ? "fail" : "warn",
      off.length ? `ปิด: ${off.map(([n]) => n).join(", ")}` : "เปิดครบทั้ง 3 โปรไฟล์ (Domain, Private, Public)");
  }

  const disks = (data?.disks || []).filter(d => Number.isFinite(Number(d.freePercent)));
  if (!disks.length) add("disk", "พื้นที่ดิสก์", "unknown");
  else {
    const low = disks.reduce((a, d) => (Number(d.freePercent) < Number(a.freePercent) ? d : a));
    const free = Number(low.freePercent);
    add("disk", "พื้นที่ดิสก์", free < 10 ? "fail" : free < 20 ? "warn" : "pass", `${low.driveLetter || "?"} ว่าง ${free}%${low.freeGB != null ? ` (${low.freeGB} GB)` : ""}`);
  }

  const uac = uacIssue(s);
  add("uac", "UAC (User Account Control)", uac ? (uac.sev === "bad" ? "fail" : "warn") : isOn(s.uacEnabled) ? "pass" : "unknown", uac ? uac.label : "");

  // Admin-rights rules are the same ones behind the card badge (adminIssues), so the two never disagree.
  const users = data?.localUsers;
  const admin = adminIssues(data, APPROVED_ADMINS);
  if (!Array.isArray(users) || !users.length) add("admin", "สิทธิ์บัญชี admin", "unknown", "ไม่มีข้อมูลผู้ใช้ Windows");
  else if (admin.length) add("admin", "สิทธิ์บัญชี admin", admin.some(i => i.sev === "bad") ? "fail" : "warn", admin.map(i => i.label).join(" · "));
  else add("admin", "สิทธิ์บัญชี admin", "pass", "บัญชี admin ตรงตามรายการที่อนุมัติ");
  add("rdp", "Remote Desktop (RDP)", isOff(s.rdpEnabled) ? "pass" : isOn(s.rdpEnabled) ? "warn" : "unknown", isOn(s.rdpEnabled) ? "เปิดรับการเชื่อมต่อจากภายนอก" : "");

  const known = items.filter(i => i.state !== "unknown");
  const max = known.reduce((a, i) => a + WEIGHTS[i.key], 0);
  const score = max ? Math.round(known.reduce((a, i) => a + WEIGHTS[i.key] * POINTS[i.state], 0) / max * 100) : null;
  const grade = score == null ? { label: "ไม่มีข้อมูล", tone: "" } : score >= 90 ? { label: "ดีเยี่ยม", tone: "ok" } : score >= 75 ? { label: "ดี", tone: "ok" } : score >= 60 ? { label: "พอใช้", tone: "warn" } : { label: "เสี่ยง", tone: "bad" };
  return { items, score, grade, passed: known.filter(i => i.state === "pass").length, known: known.length };
}
