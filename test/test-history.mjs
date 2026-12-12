// Run: node test/test-history.mjs
import assert from "node:assert/strict";
import { diffSnapshots, buildTimeline, ownerTimeline } from "../history.js";

assert.deepEqual(diffSnapshots(undefined, undefined), []);
assert.deepEqual(diffSnapshots({ hardware: { totalRAM: "16 GB" } }, { hardware: { totalRAM: "16 GB" } }), []);

const a = {
  hardware: { totalRAM: "8 GB" },
  disks: [{ driveLetter: "C:", totalGB: 237 }, { driveLetter: "D:", totalGB: 931 }],
  installedSoftware: [{ name: "7-Zip", version: "22.0" }, { name: "Old App", version: "1.0" }],
};
const b = {
  hardware: { totalRAM: "16 GB" },
  disks: [{ driveLetter: "C:", totalGB: 475 }, { driveLetter: "E:", totalGB: 500 }],
  installedSoftware: [{ name: "7-Zip", version: "22.0" }, { name: "New App", version: "1.0" }],
};
const d = diffSnapshots(a, b);
const find = k => d.filter(x => x.key === k).map(x => x.text);
assert.deepEqual(find("ram"), ["RAM เปลี่ยนจาก 8 GB เป็น 16 GB"]);
assert.ok(find("disk").some(t => t.includes("D: (931 GB) หายไป")));
assert.ok(find("disk").some(t => t.includes("พบดิสก์ใหม่ E: (500 GB)")));
assert.ok(find("disk").some(t => t.includes("C: ขนาดเปลี่ยนจาก 237 GB เป็น 475 GB")));
assert.deepEqual(find("software"), ["ลงโปรแกรมใหม่ 1 รายการ: New App", "ถอดโปรแกรม 1 รายการ: Old App"]);

assert.deepEqual(diffSnapshots({ disks: [{ driveLetter: "C:", totalGB: 237 }] }, { disks: [{ driveLetter: "C:", totalGB: 240 }] }), [], "small size drift (<5GB) is not a change");

const timeline = buildTimeline([
  { at: "2026-01-01", data: a },
  { at: "2026-06-01", data: null }, // failed to decrypt: skipped
  { at: "2026-11-01", data: b },
]);
assert.equal(timeline.length, 1);
assert.deepEqual([timeline[0].from, timeline[0].to], ["2026-01-01", "2026-11-01"]);
assert.ok(timeline[0].changes.length > 0);

const owners = ownerTimeline(
  [{ owner_name: "สมชาย", department: "บัญชี", updated_at: "2026-01-01", updated_by: "a@co.th" }],
  { owner_name: "สมหญิง", department: "บัญชี", updated_at: "2026-06-01", updated_by: "b@co.th" },
);
assert.equal(owners.length, 1);
assert.deepEqual(owners[0], { at: "2026-06-01", by: "b@co.th", from: { owner: "สมชาย", department: "บัญชี" }, to: { owner: "สมหญิง", department: "บัญชี" } });
assert.deepEqual(ownerTimeline([{ owner_name: "x", department: "d", updated_at: "1", updated_by: "u" }], { owner_name: "x", department: "d" }), [], "no real change -> empty");
console.log("test-history: all passed");
