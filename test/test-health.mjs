// Run: node test/test-health.mjs
import assert from "node:assert/strict";
import { healthIssues, healthSeverity } from "../health.js";

assert.deepEqual(healthIssues(undefined), []);
assert.deepEqual(healthIssues({}), []);
assert.equal(healthSeverity({ disks: [{ driveLetter: "C:", freePercent: 55 }], security: { firewallDomain: true, firewallPrivate: true, firewallPublic: true, defenderRealTime: true, uacEnabled: true, rdpEnabled: false } }), null);

const bad = healthIssues({
  disks: [{ driveLetter: "C:", freePercent: 4 }, { driveLetter: "D:", freePercent: 15 }],
  security: {
    firewallDomain: false, firewallPrivate: false, firewallPublic: false,
    defenderRealTime: false, uacEnabled: false, rdpEnabled: true,
    bitLocker: [{ driveLetter: "C:", protectionStatus: "Off" }, { driveLetter: "D:", protectionStatus: "On" }],
  },
});
const find = key => bad.find(i => i.key === key);
assert.equal(find("disk").sev, "bad");
assert.ok(bad.some(i => i.key === "disk" && i.sev === "warn"), "second disk is only low, not critical");
assert.equal(find("defender").sev, "bad");
assert.equal(find("firewall").sev, "bad");
assert.equal(find("uac").sev, "warn");
assert.equal(find("rdp").sev, "warn");
assert.equal(find("bitlocker").label, "BitLocker ไม่ได้เปิด 1/2 ไดรฟ์");
assert.equal(healthSeverity({ disks: [], security: {} }), null);
assert.equal(healthSeverity({ disks: [{ freePercent: 15 }] }), "warn");
assert.equal(healthSeverity({ disks: [{ freePercent: 4 }] }), "bad");
assert.equal(bad[0].sev, "bad", "worst issues sort first");
const unq = healthIssues({ security: { defenderRealTime: false, defenderLastFullScan: "Unable to query" } });
assert.deepEqual(unq.map(i => [i.key, i.sev]), [["defender", "warn"]], "failed Defender query is flagged, but as a warning");
assert.match(unq[0].label, /ตรวจสถานะ Defender ไม่ได้/);
assert.equal(healthIssues({ security: { defenderRealTime: false, defenderLastFullScan: "Never" } })[0].key, "defender");
assert.deepEqual(healthIssues({ security: { bitLocker: [{ driveLetter: "C:", protectionStatus: "Unknown" }, { driveLetter: "D:", protectionStatus: "On" }] } }), [], "Unknown BitLocker status is not 'off'");
console.log("test-health: all passed");

// ---- securityChecklist ----
import { securityChecklist } from "../health.js";
const good = securityChecklist({
  disks: [{ driveLetter: "C:", freePercent: 65, freeGB: 332 }],
  security: { firewallDomain: "Enabled", firewallPrivate: "Enabled", firewallPublic: "Enabled", defenderRealTime: true, defenderSignatureVersion: "1.419", uacEnabled: "Enabled", rdpEnabled: "Disabled", bitLocker: [{ driveLetter: "C:", protectionStatus: "On" }] },
});
assert.equal(good.score, 100);
assert.equal(good.grade.label, "ดีเยี่ยม");
assert.equal(good.items.length, 6);
assert.ok(good.items.every(i => i.state === "pass"));
assert.equal(good.passed, 6);

const bad2 = securityChecklist({
  disks: [{ driveLetter: "C:", freePercent: 4 }],
  security: { firewallDomain: "Disabled", firewallPrivate: "Enabled", firewallPublic: "Enabled", defenderRealTime: false, uacEnabled: "Disabled", rdpEnabled: "Enabled", bitLocker: [{ driveLetter: "C:", protectionStatus: "Off" }] },
});
const st = k => bad2.items.find(i => i.key === k).state;
assert.deepEqual(["defender", "bitlocker", "firewall", "disk", "uac", "rdp"].map(st), ["fail", "fail", "warn", "fail", "warn", "warn"]);
assert.equal(bad2.score, Math.round((20 * 0.5 + 10 * 0.5 + 10 * 0.5) / 100 * 100));
assert.equal(bad2.grade.tone, "bad");

const part = securityChecklist({ security: { defenderRealTime: false, defenderLastFullScan: "Unable to query", firewallDomain: "Enabled", firewallPrivate: "Enabled", firewallPublic: "Enabled" } });
assert.equal(part.items.find(i => i.key === "defender").state, "unknown", "failed query is not a failure");
assert.equal(part.score, 100, "unknown items are left out of the score");
assert.equal(securityChecklist(undefined).score, null);
assert.equal(securityChecklist({}).grade.label, "ไม่มีข้อมูล");

// card badge (healthIssues) and drawer checklist agree on what is wrong
const samples = [
  { disks: [{ driveLetter: "C:", freePercent: 15 }], security: { defenderRealTime: true, firewallDomain: "Enabled", firewallPrivate: "Enabled", firewallPublic: "Enabled" } },
  { disks: [{ driveLetter: "C:", freePercent: 4 }], security: { defenderRealTime: false, rdpEnabled: true, bitLocker: [{ protectionStatus: "Off" }] } },
  { security: { firewallDomain: "Disabled", firewallPrivate: "Disabled", firewallPublic: "Disabled", uacEnabled: false } },
];
for (const d of samples) {
  const keys = new Set(healthIssues(d).map(i => i.key));
  const nonPass = new Set(securityChecklist(d).items.filter(i => i.state === "warn" || i.state === "fail").map(i => i.key));
  assert.deepEqual([...keys].sort(), [...nonPass].sort(), JSON.stringify(d));
}
console.log("test-health (checklist): all passed");
