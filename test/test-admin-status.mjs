// Run: node test/test-admin-status.mjs
import assert from "node:assert/strict";
import { adminIssues } from "../admin-status.js";
import { APPROVED_ADMINS } from "../config.js";

const keys = (d, a) => adminIssues(d, a).map(i => i.key);
const u = (name, o = {}) => ({ name, enabled: true, isAdmin: false, passwordRequired: true, isCurrentUser: "No", ...o });

assert.deepEqual(adminIssues(undefined), []);
assert.deepEqual(adminIssues({ localUsers: [] }), []);

const good = { localUsers: [u("itadmin", { isAdmin: true }), u("somchai")], security: { uacEnableLua: "Enabled", uacAdminPrompt: "1 (CredentialPrompt)" } };
assert.deepEqual(keys(good, ["itadmin"]), []);
assert.deepEqual(keys(good), []);

assert.deepEqual(keys({ localUsers: [u("somchai")], security: {} }), ["admin-none"]);

const daily = { localUsers: [u("somchai", { isAdmin: true, isCurrentUser: "Yes" })], security: { currentUserIsAdmin: "Yes" } };
assert.deepEqual(keys(daily), ["admin-daily"]);
assert.deepEqual(keys(daily, ["itadmin"]), ["admin-daily", "admin-extra"]);

const sneaky = { localUsers: [u("itadmin", { isAdmin: true }), u("somchai", { isAdmin: true })], security: {} };
assert.deepEqual(keys(sneaky, ["ITAdmin"]), ["admin-extra"]);
assert.deepEqual(keys(sneaky), []);

assert.deepEqual(keys({ localUsers: [u("itadmin", { isAdmin: true, passwordRequired: false, passwordLastSet: "2026-10-10 09:00" })], security: {} }, ["itadmin"]), [], "flag alone is not proof of a blank password");
assert.deepEqual(keys({ localUsers: [u("itadmin", { isAdmin: true, passwordRequired: false, passwordLastSet: "Unknown" })], security: {} }, ["itadmin"]), ["admin-nopwd"]);
assert.deepEqual(keys({ localUsers: [u("itadmin", { isAdmin: true }), u("Administrator", { isAdmin: true })], security: {} }, ["itadmin"]), ["admin-builtin"]);
assert.deepEqual(keys({ ...good, security: { uacEnableLua: "Disabled", uacAdminPrompt: "0 (ElevateWithoutPrompt)" } }), [], "UAC alerts live in health.js only");

// ---- APPROVED_ADMINS from config.js ----
assert.ok(Array.isArray(APPROVED_ADMINS), "APPROVED_ADMINS is a list");
const approvedName = APPROVED_ADMINS[0];
if (approvedName) {
  const flipped = approvedName.toUpperCase();
  assert.deepEqual(keys({ localUsers: [u(flipped, { isAdmin: true })], security: {} }, APPROVED_ADMINS), [], "approved name matches regardless of letter case");
  assert.deepEqual(keys({ localUsers: [u(flipped, { isAdmin: true }), u("somchai", { isAdmin: true })], security: {} }, APPROVED_ADMINS), ["admin-extra"], "only the name outside APPROVED_ADMINS is flagged");
  assert.deepEqual(keys({ localUsers: [u(approvedName, { isAdmin: true }), u("Administrator", { isAdmin: true })], security: {} }, APPROVED_ADMINS), ["admin-builtin"], "built-in Administrator is not an admin outside the list");
}
const twoAdmins = { localUsers: [u("itadmin", { isAdmin: true }), u("somchai", { isAdmin: true })], security: {} };
assert.deepEqual(keys(twoAdmins, []), [], "empty list skips the admin-extra check");
assert.deepEqual(keys({ localUsers: [u("Administrator", { isAdmin: true })], security: {} }, []), ["admin-builtin"], "empty list still reports the built-in Administrator");
console.log("admin-status ok");
