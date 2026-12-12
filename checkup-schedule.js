// Check-up schedule: pure logic, no DOM, so it can be tested with node (test/test-checkup.mjs).
// All dates are Thai time (UTC+7, no daylight saving), handled as whole "day numbers".
const TZ_MS = 7 * 3600_000, DAY_MS = 86400_000;
export const DEFAULTS = { cycleDays: 90, aheadDays: 30, groupDays: 7, startTime: "09:00", endTime: "16:30", slotMin: 30 };

const dayOf = ms => Math.floor((ms + TZ_MS) / DAY_MS);
const weekday = day => (day + 4) % 7; // 1970-01-01 was a Thursday; 0 = Sunday
const workday = day => { while (weekday(day) === 0 || weekday(day) === 6) day++; return day; };
const minutes = hhmm => { const [h, m] = String(hhmm).split(":").map(Number); return h * 60 + (m || 0); };
export const atTime = (day, min) => new Date(day * DAY_MS - TZ_MS + min * 60_000);

/**
 * machines: [{ id, hostname, owner, lastScan (ISO or null) }]
 * Returns { due: [...machines with dueAt/status], visits: [{ date: Date, items: [{ ...m, at: Date }] }] }.
 * status: "overdue" (past due or never scanned), "soon" (due within aheadDays). Others are left out.
 * Machines whose due dates fall within groupDays of the first one share one visit day,
 * on the earliest of them (moved to Monday if it is a weekend, never before tomorrow).
 */
export function buildSchedule(machines, settings, now = Date.now()) {
  const s = { ...DEFAULTS, ...settings };
  const today = dayOf(now);
  const due = machines.map(m => {
    const dueDay = m.lastScan ? dayOf(new Date(m.lastScan).getTime()) + s.cycleDays : today;
    return { ...m, dueAt: atTime(dueDay, 0), dueDay, status: dueDay <= today ? "overdue" : dueDay - today <= s.aheadDays ? "soon" : "ok" };
  }).filter(m => m.status !== "ok")
    .sort((a, b) => a.dueDay - b.dueDay || a.hostname.localeCompare(b.hostname, "th"));

  const start = minutes(s.startTime), end = Math.max(minutes(s.endTime), start + s.slotMin);
  const perDay = Math.max(1, Math.floor((end - start) / s.slotMin));
  const visits = [];
  let group = [], groupStart = null;
  const flush = () => {
    // A group bigger than one day's slots spills onto the following workdays.
    let day = workday(Math.max(groupStart, today + 1)); // earliest visit: next workday, so a printed plan is never already late
    for (let i = 0; i < group.length; i += perDay, day = workday(day + 1))
      visits.push({ date: atTime(day, 0), items: group.slice(i, i + perDay).map((m, j) => ({ ...m, at: atTime(day, start + j * s.slotMin) })) });
  };
  for (const m of due) {
    const d = Math.max(m.dueDay, today);
    if (group.length && d - groupStart > s.groupDays) { flush(); group = []; }
    if (!group.length) groupStart = d;
    group.push(m);
  }
  if (group.length) flush();
  return { due, visits };
}

const fmt = (d, opts) => d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", ...opts });
export const thaiDate = d => fmt(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" }); // วันจันทร์ที่ 7 ธันวาคม 2569 (Buddhist year)
export const thaiShortDate = d => fmt(d, { day: "numeric", month: "short", year: "numeric" });
export const thaiTime = d => fmt(d, { hour: "2-digit", minute: "2-digit", hour12: false }) + " น.";
