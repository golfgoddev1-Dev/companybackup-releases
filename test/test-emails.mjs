// Run: node test/test-emails.mjs
import assert from "node:assert/strict";
import { groupEmails, groupStats, ownerName } from "../email-groups.js";

assert.deepEqual(ownerName({ first_name: "สมชาย", last_name: "ใจดี", nickname: "ชาย" }), { name: "สมชาย ใจดี", nickname: false });
assert.deepEqual(ownerName({ first_name: " ", nickname: "ชาย" }), { name: "ชาย", nickname: true });
assert.deepEqual(ownerName({ owner_name: "เก่า" }), { name: "เก่า", nickname: false });
assert.deepEqual(ownerName(undefined), { name: "", nickname: false });

const groups = groupEmails([
  { id: "s1", hostname: "PC-1", info: { nickname: "บอย", department: "บัญชี" }, lastScan: "2026-11-01", emails: [
    { email: "Boy@Gmail.com", source: "Chrome Profile", windowsUser: "boy" },
    { email: "boy@gmail.com", source: "Office 16.0 Identity", windowsUser: "boy" }, // same email, merged
    { email: "PC-1\\boy", source: "Windows Profile (SID)" },                     // not an email, skipped
    { email: "boy@kcasting.co.th", source: "Office 16.0 Identity" },
  ] },
  { id: "s2", hostname: "PC-2", info: { first_name: "แอน", last_name: "ดี", department: "ขาย" }, emails: [
    { email: "ann@hotmail.com" }, { email: "ann@yahoo.com" }, { email: "x@kcasting.co.th" }, { email: "boy@gmail.com" },
  ] },
  { id: "s3", hostname: "PC-3", emails: undefined }, // locked / never scanned
]);

assert.deepEqual(groups.map(g => g.domain), ["kcasting.co.th", "gmail.com", "hotmail.com", "yahoo.com"]);
const gmail = groups[1];
assert.equal(gmail.rows.length, 2); // boy on PC-1 and PC-2
assert.deepEqual(gmail.rows[1].sources, ["Chrome Profile", "Office 16.0 Identity"]);
assert.equal(gmail.rows[0].name, "แอน ดี"); // sorted by department: ขาย before บัญชี
assert.equal(gmail.rows[1].nickname, true);
assert.deepEqual(groupStats(gmail), { emails: 1, machines: 2, departments: 2 });
console.log("test-emails: all passed");
