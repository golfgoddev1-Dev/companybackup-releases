// Run: node test/test-scan.mjs
import assert from "node:assert/strict";
import { scanState, SCAN_GIVE_UP_MS, FAILED_SHOWN_MS, agentState, AGENT_OFFLINE_MS } from "../scan-state.js";

const t0 = Date.parse("2026-11-30T10:00:00Z");
const iso = ms => new Date(ms).toISOString();

assert.equal(scanState(undefined, iso(t0)), "idle");
assert.equal(scanState({ requested_at: iso(t0), claimed_at: null }, iso(t0 - 1000), t0 + 3600e3), "waiting"); // PC off: wait forever
assert.equal(scanState({ requested_at: iso(t0), claimed_at: iso(t0 + 60e3) }, iso(t0 - 1000), t0 + 120e3), "scanning");
assert.equal(scanState({ requested_at: iso(t0), claimed_at: iso(t0 + 60e3) }, null, t0 + 120e3), "scanning"); // first ever upload
assert.equal(scanState({ requested_at: iso(t0), claimed_at: iso(t0 + 60e3) }, iso(t0 + 150e3), t0 + 160e3), "idle");
assert.equal(scanState({ requested_at: iso(t0), claimed_at: iso(t0 + 60e3) }, iso(t0 - 1000), t0 + 60e3 + SCAN_GIVE_UP_MS + 1), "failed");
assert.equal(scanState({ requested_at: iso(t0), claimed_at: iso(t0 + 60e3) }, iso(t0 - 1000), t0 + 60e3 + FAILED_SHOWN_MS + 1), "idle");
assert.equal(agentState(undefined, t0), "unknown"); // remote scan never turned on here
assert.equal(agentState(iso(t0), t0 + 30e3), "online");
assert.equal(agentState(iso(t0), t0 + AGENT_OFFLINE_MS - 1), "online");
assert.equal(agentState(iso(t0), t0 + AGENT_OFFLINE_MS + 1), "offline");

console.log("test-scan: ok");
