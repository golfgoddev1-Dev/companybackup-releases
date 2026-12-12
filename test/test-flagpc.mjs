// Run: node test/test-flagpc.mjs   (or npm test)
// The warn helpers now live in backup-warn.js as real exports, so this imports them directly
// instead of slicing functions out of backup.js source text.
import assert from "node:assert/strict";
import { getWarnSettings, saveWarnSettings, flagPc, outcomeTh, scheduleTh } from "../backup-warn.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
};

const day = 86400000, ago = (d) => new Date(Date.now() - d * day).toISOString();
const warn = getWarnSettings();
assert.equal(warn.externalDays, 30, "defaults when storage is empty");

saveWarnSettings({ staleDays: 5, offlineDays: 0, externalDays: 10 });
const saved = getWarnSettings();
assert.equal(saved.staleDays, 5);
assert.equal(saved.offlineDays, 7, "0 falls back to the default");
assert.equal(saved.externalDays, 10);

const ok = { online: true, last_seen_at: ago(0), last_backup_at: ago(0), last_backup_outcome: "Done", last_external_copy_at: ago(2) };
assert.equal(flagPc(ok, warn), null, "healthy PC is not flagged");
assert.equal(flagPc({ ...ok, last_backup_outcome: "success" }, warn), null, "lowercase success is ok");
assert.match(flagPc({ ...ok, last_backup_outcome: "Failed" }, warn), /ล้มเหลว/);
assert.match(flagPc({ ...ok, last_backup_outcome: "Partial" }, warn), /สำเร็จบางส่วน/);
assert.match(flagPc({ ...ok, last_backup_outcome: "InsufficientSpace" }, warn), /พื้นที่ไม่พอ/);
assert.match(flagPc({ ...ok, last_external_copy_at: ago(40) }, warn), /ไดรฟ์นอกเกิน 30 วัน/);
assert.match(flagPc({ ...ok, last_external_copy_at: null }, warn), /ยังไม่เคยคัดลอกไปไดรฟ์นอก/);
assert.equal(flagPc({ ...ok, revoked_at: ago(1), last_backup_outcome: "Failed" }, warn), null, "revoked PC never flagged");
assert.match(flagPc({ ...ok, last_backup_at: null }, warn), /ยังไม่เคยสำรอง/, "never backed up keeps its own message");
assert.match(flagPc({ ...ok, last_backup_outcome: "Failed", last_backup_at: ago(10) }, warn), /ล้มเหลว/, "failure reason wins over stale");
assert.equal(outcomeTh("Weird"), "Weird", "unknown outcome shown raw");
assert.equal(outcomeTh("DONE"), "สำเร็จ", "case does not matter");
assert.equal(flagPc(ok, warn, Date.parse(ok.last_backup_at)), null, "a passed clock is used as-is");

// config read-back (migration 0006)
const cfg = { enabled: true, frequency: "weekly", time_of_day_minutes: 125, days_of_week: [1, 3], history_retention_days: 90, vss_enabled: true };
assert.equal(scheduleTh(null), "ยังไม่รายงาน", "old agent: nothing reported");
assert.equal(scheduleTh({ enabled: false }), "ปิดตารางอัตโนมัติ");
assert.equal(scheduleTh(cfg), "ทุกสัปดาห์ จ พ 02:05 · เก็บประวัติ 90 วัน · VSS เปิด");
assert.equal(scheduleTh({ enabled: true, frequency: "daily", time_of_day_minutes: 120, history_retention_days: 0 }), "ทุกวัน 02:00 · เก็บประวัติไม่จำกัด");
assert.equal(scheduleTh({ enabled: true, frequency: "yearly", day_of_month: 5, month: 3 }), "ทุกปี 5/3");
assert.equal(scheduleTh({ enabled: true }), "ตามตาราง", "partial/garbage snapshot never throws");
assert.equal(flagPc({ ...ok, config_snapshot: cfg }, warn), null, "schedule on: no flag");
assert.equal(flagPc({ ...ok, config_snapshot: null }, warn), null, "old agent: no flag");
assert.match(flagPc({ ...ok, config_snapshot: { enabled: false } }, warn), /ปิดตารางสำรอง/);
console.log("test-flagpc: all passed");
