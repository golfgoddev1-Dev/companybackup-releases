// Run: node test/test-checkup.mjs
import assert from "node:assert/strict";
import { buildSchedule, thaiDate, thaiTime } from "../checkup-schedule.js";

// Fri 27 Nov 2026, 10:00 Thai time
const now = Date.parse("2026-11-27T10:00:00+07:00");
const scan = s => new Date(Date.parse(s + "T12:00:00+07:00")).toISOString();
const S = { cycleDays: 90, aheadDays: 30, groupDays: 7, startTime: "09:00", endTime: "10:00", slotMin: 30 };

const { due, visits } = buildSchedule([
  { id: "a", hostname: "PC-A", owner: "เอ", lastScan: scan("2026-08-01") }, // due 30 Oct -> overdue
  { id: "b", hostname: "PC-B", owner: "บี", lastScan: null },               // never scanned -> overdue
  { id: "c", hostname: "PC-C", owner: "ซี", lastScan: scan("2026-09-01") }, // due 30 Nov -> soon, same group
  { id: "d", hostname: "PC-D", owner: "ดี", lastScan: scan("2026-09-20") }, // due 19 Dec -> soon, own group
  { id: "e", hostname: "PC-E", owner: "อี", lastScan: scan("2026-11-01") }, // due Jan -> not listed
], S, now);

assert.deepEqual(due.map(m => [m.id, m.status]), [["a", "overdue"], ["b", "overdue"], ["c", "soon"], ["d", "soon"]]);
// Group a,b,c: earliest visit is the next workday (Mon 30 Nov). 2 slots per day -> c spills to Tuesday.
assert.equal(visits.length, 3);
assert.equal(thaiDate(visits[0].date), "วันจันทร์ที่ 30 พฤศจิกายน 2569");
assert.deepEqual(visits[0].items.map(i => [i.id, thaiTime(i.at)]), [["a", "09:00 น."], ["b", "09:30 น."]]);
assert.equal(thaiDate(visits[1].date), "วันอังคารที่ 1 ธันวาคม 2569");
assert.deepEqual(visits[1].items.map(i => i.id), ["c"]);
// d due Sat 19 Dec -> moved to Mon 21 Dec
assert.equal(thaiDate(visits[2].date), "วันจันทร์ที่ 21 ธันวาคม 2569");
console.log("checkup ok");
