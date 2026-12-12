// "Scan now" (remote scan) state for one machine: pure logic, tested by test/test-scan.mjs.

// The PC polls every minute and a scan takes a few minutes; longer than this after pickup means it failed.
export const SCAN_GIVE_UP_MS = 10 * 60 * 1000;
// A failed scan is only news for a day; after that the machine shows as normal again.
export const FAILED_SHOWN_MS = 24 * 60 * 60 * 1000;

/**
 * req = scan_requests row ({ requested_at, claimed_at }) or undefined; updatedAt = computers.updated_at.
 * idle: nothing pending (or the new scan arrived) · waiting: PC hasn't picked it up yet
 * scanning: picked up, upload not in yet · failed: picked up but nothing arrived in time.
 */
// The PC heartbeats every minute; a few missed beats means asleep or off (can't tell which from here).
export const AGENT_OFFLINE_MS = 3 * 60 * 1000;

/**
 * lastSeen = scan_agents.last_seen, or undefined if remote scan was never turned on for this PC.
 */
export function agentState(lastSeen, now = Date.now()) {
  if (!lastSeen) return "unknown";
  return now - Date.parse(lastSeen) > AGENT_OFFLINE_MS ? "offline" : "online";
}

export function scanState(req, updatedAt, now = Date.now()) {
  if (!req) return "idle";
  if (!req.claimed_at) return "waiting";
  const claimed = Date.parse(req.claimed_at);
  if (updatedAt && Date.parse(updatedAt) >= claimed) return "idle";
  const age = now - claimed;
  return age > FAILED_SHOWN_MS ? "idle" : age > SCAN_GIVE_UP_MS ? "failed" : "scanning";
}
