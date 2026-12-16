// Run: node test/test-admin-status.mjs
import assert from "node:assert/strict";
import { adminIssues } from "../admin-status.js";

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
assert.deepEqual(keys({ ...good, security: { uacEnableLua: "Disabled" } }), ["uac-off"]);
const np = { uacEnableLua: "Enabled", uacAdminPrompt: "0 (ElevateWithoutPrompt)" };
assert.deepEqual(adminIssues({ ...good, security: np }).map(i => i.sev), ["warn"], "admin accounts only: standard users still get a prompt");
assert.deepEqual(adminIssues({ ...good, security: { ...np, currentUserIsAdmin: "Yes" } }).map(i => i.sev), ["bad"]);
console.log("admin-status ok");
