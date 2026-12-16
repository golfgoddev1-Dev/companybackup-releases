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
// UAC alerts: one item per machine, combining EnableLUA and the prompt policy
const uacOf = sec => healthIssues({ localUsers: [{ name: "itadmin", enabled: true, isAdmin: true }], security: sec }).filter(i => i.key === "uac");
assert.equal(uacOf({ uacEnabled: false, uacEnableLua: "Disabled" }).length, 1, "UAC off is reported once");
assert.deepEqual(uacOf({ uacEnableLua: "Disabled" }).map(i => [i.sev, /EnableLUA/.test(i.label)]), [["bad", true]]);
assert.deepEqual(uacOf({ uacEnableLua: "Enabled", uacAdminPrompt: "0 (ElevateWithoutPrompt)" }).map(i => i.sev), ["warn"], "admin accounts only: standard users still get a prompt");
assert.deepEqual(uacOf({ uacEnableLua: "Enabled", uacAdminPrompt: "0 (ElevateWithoutPrompt)", currentUserIsAdmin: "Yes" }).map(i => i.sev), ["bad"]);
console.log("test-health: all passed");

// ---- securityChecklist ----
import { securityChecklist } from "../health.js";
import { APPROVED_ADMINS } from "../config.js";
const good = securityChecklist({
  disks: [{ driveLetter: "C:", freePercent: 65, freeGB: 332 }],
  security: { firewallDomain: "Enabled", firewallPrivate: "Enabled", firewallPublic: "Enabled", defenderRealTime: true, defenderSignatureVersion: "1.419", uacEnabled: "Enabled", rdpEnabled: "Disabled", bitLocker: [{ driveLetter: "C:", protectionStatus: "On" }] },
});
assert.equal(good.score, 100);
assert.equal(good.grade.label, "ดีเยี่ยม");
assert.equal(good.items.length, 7);
assert.ok(good.items.filter(i => i.key !== "admin").every(i => i.state === "pass"));
assert.equal(good.items.find(i => i.key === "admin").state, "unknown", "no Windows users -> admin check is unknown, not a pass");
assert.equal(good.passed, 6);
assert.equal(good.known, 6, "unknown admin check is left out of the score");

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
const uacBad = securityChecklist({ localUsers: [{ name: "itadmin", enabled: true, isAdmin: true }], security: { uacEnableLua: "Disabled" } }).items.find(i => i.key === "uac");
assert.equal(uacBad.state, "fail");
assert.match(uacBad.detail, /EnableLUA/);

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

// ---- securityChecklist: admin-rights checks match healthIssues ----
const users = [
  { name: "itadmin", enabled: true, isAdmin: true, passwordRequired: true, currentUserIsAdmin: "No" },
  { name: "somchai", enabled: true, isAdmin: false, passwordRequired: true, currentUserIsAdmin: "Yes" },
];
const baseSec = { firewallDomain: "Enabled", firewallPrivate: "Enabled", firewallPublic: "Enabled", defenderRealTime: true, uacEnabled: "Enabled", rdpEnabled: "Disabled", bitLocker: [{ driveLetter: "C:", protectionStatus: "On" }] };
const baseDisks = [{ driveLetter: "C:", freePercent: 60 }];
const adminItem = items => items.find(i => i.key === "admin");
const adminGood = securityChecklist({ localUsers: users, disks: baseDisks, security: baseSec });
assert.equal(adminItem(adminGood.items).state, "pass");
assert.equal(adminGood.passed, 7);
assert.equal(adminGood.known, 7);
assert.equal(adminGood.score, 100);
assert.deepEqual(healthIssues({ localUsers: users, disks: baseDisks, security: baseSec }), [], "healthy admins raise no card badge");

const adminExtraData = { localUsers: [users[0], { ...users[1], isAdmin: true }], disks: baseDisks, security: baseSec };
const adminFail = securityChecklist(adminExtraData);
assert.equal(adminItem(adminFail.items).state, "fail");
assert.match(adminItem(adminFail.items).detail, /admin นอกรายการอนุมัติ: somchai/);
assert.equal(adminFail.score, Math.round(100 * 100 / 120), "admin fail lowers the score the same way other fail items do");
assert.equal(healthIssues(adminExtraData).find(i => i.key === "admin-extra").sev, "bad", "badge and checklist agree on severity");

const adminBuiltinData = { localUsers: [users[0], { name: "Administrator", enabled: true, isAdmin: true, passwordRequired: true }], disks: baseDisks, security: baseSec };
const adminWarn = securityChecklist(adminBuiltinData);
assert.equal(adminItem(adminWarn.items).state, "warn");
assert.match(adminItem(adminWarn.items).detail, /built-in Administrator/);
assert.equal(healthIssues(adminBuiltinData).find(i => i.key === "admin-builtin").sev, "warn");
assert.equal(securityChecklist({ localUsers: [] }).items.find(i => i.key === "admin").state, "unknown");

// health.js passes APPROVED_ADMINS from config.js into adminIssues
const cfgApproved = APPROVED_ADMINS[0];
if (cfgApproved) {
  const approvedData = { localUsers: [{ name: cfgApproved.toUpperCase(), enabled: true, isAdmin: true, passwordRequired: true }], disks: baseDisks, security: baseSec };
  assert.equal(adminItem(securityChecklist(approvedData).items).state, "pass", "names in APPROVED_ADMINS match regardless of case");
  assert.deepEqual(healthIssues(approvedData), []);
}
// a built-in Administrator account must not count as an extra admin when the list is set
const builtinOnly = { localUsers: [{ name: "Administrator", enabled: true, isAdmin: true, passwordRequired: true }], disks: baseDisks, security: baseSec };
assert.ok(!healthIssues(builtinOnly).some(i => i.key === "admin-extra"), "built-in Administrator is not admin-extra");
assert.ok(healthIssues(builtinOnly).some(i => i.key === "admin-builtin"));
console.log("test-health (checklist): all passed");
