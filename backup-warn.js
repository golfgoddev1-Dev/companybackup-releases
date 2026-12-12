// Pure helpers for the backup page: the "needs attention" flag, its thresholds, and the Thai
// wording for agent outcomes and schedules. No DOM, no Supabase client, so the test can import
// this file directly instead of slicing functions out of backup.js source text.
// backup.js keeps the rendering; it imports these.
const STORAGE_KEY = "cb_warn_settings";

/** Per-browser display thresholds. Bad or missing values fall back to the defaults. */
export function getWarnSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}"); } catch { s = {}; }
  return {
    staleDays: Number(s.staleDays) > 0 ? Number(s.staleDays) : 3,
    offlineDays: Number(s.offlineDays) > 0 ? Number(s.offlineDays) : 7,
    externalDays: Number(s.externalDays) > 0 ? Number(s.externalDays) : 30,
  };
}

export function saveWarnSettings(s) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
}

// The agent reports PascalCase (Done/Partial/Failed/...), command completion reports lowercase; compare case-insensitively.
const OUTCOME_TH = { done: "สำเร็จ", success: "สำเร็จ", partial: "สำเร็จบางส่วน", failed: "ล้มเหลว", insufficientspace: "พื้นที่ไม่พอ", cancelled: "ยกเลิก" };
export function outcomeTh(o) { return OUTCOME_TH[String(o).toLowerCase()] || o; }

// What the machine itself reports it runs (pcs.config_snapshot, same keys as the set_schedule payload). null = old agent, nothing reported yet.
const DAY_TH = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
export function scheduleTh(c) {
  if (!c) return "ยังไม่รายงาน";
  if (c.enabled === false) return "ปิดตารางอัตโนมัติ";
  const hhmm = Number.isInteger(c.time_of_day_minutes)
    ? String(Math.floor(c.time_of_day_minutes / 60)).padStart(2, "0") + ":" + String(c.time_of_day_minutes % 60).padStart(2, "0") : "";
  const when = {
    daily: "ทุกวัน",
    weekly: "ทุกสัปดาห์ " + (c.days_of_week || []).map((d) => DAY_TH[d]).join(" "),
    monthly: "ทุกเดือนวันที่ " + c.day_of_month,
    yearly: "ทุกปี " + c.day_of_month + "/" + c.month,
  }[c.frequency] || "ตามตาราง";
  const keep = c.history_retention_days === 0 ? "เก็บประวัติไม่จำกัด" : c.history_retention_days > 0 ? "เก็บประวัติ " + c.history_retention_days + " วัน" : "";
  return [when + (hhmm ? " " + hhmm : ""), keep, c.vss_enabled ? "VSS เปิด" : ""].filter(Boolean).join(" · ");
}

/** Why this PC needs a look, or null when it is healthy. Revoked PCs never get a flag. */
export function flagPc(pc, warn, now = Date.now()) {
  if (pc.revoked_at) return null;
  if (pc.low_space) return "พื้นที่เหลือน้อย";
  if (pc.last_restore_check_problems > 0) return `ตรวจ restore พบปัญหา ${pc.last_restore_check_problems} ไฟล์`;
  const staleMs = warn.staleDays * 86400000, offlineMs = warn.offlineDays * 86400000;
  if (!pc.online && pc.last_seen_at && now - new Date(pc.last_seen_at).getTime() > offlineMs) return `ออฟไลน์เกิน ${warn.offlineDays} วัน`;
  if (!pc.last_backup_at) return "ยังไม่เคยสำรองข้อมูล";
  const outcome = String(pc.last_backup_outcome || "").toLowerCase();
  if (outcome && outcome !== "done" && outcome !== "success") return `สำรองล่าสุดไม่สมบูรณ์ (${outcomeTh(pc.last_backup_outcome)})`;
  if (now - new Date(pc.last_backup_at).getTime() > staleMs) return `ไม่สำรองข้อมูลเกิน ${warn.staleDays} วัน`;
  if (pc.config_snapshot && pc.config_snapshot.enabled === false) return "ปิดตารางสำรองอัตโนมัติ";
  if (!pc.last_external_copy_at) return "ยังไม่เคยคัดลอกไปไดรฟ์นอก";
  if (now - new Date(pc.last_external_copy_at).getTime() > warn.externalDays * 86400000) return `ไม่ได้คัดลอกไปไดรฟ์นอกเกิน ${warn.externalDays} วัน`;
  return null;
}

/** pc_status columns the backup page reads. Keeps the poll small and the schema explicit. */
export const PC_COLUMNS = [
  "id", "name", "group_name", "agent_version", "online", "last_seen_at", "revoked_at",
  "low_space", "free_space_bytes", "total_space_bytes",
  "last_backup_at", "last_backup_outcome", "last_external_copy_at",
  "last_restore_check_at", "last_restore_check_outcome", "last_restore_check_problems", "last_restore_check_checked",
  "config_snapshot",
].join(",");
