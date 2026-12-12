// Email accounts grouped by domain: pure logic, no DOM, tested by test/test-emails.mjs.

/** Owner display name: first + last name, else nickname (flagged), else the legacy owner_name. */
export function ownerName(info) {
  const full = [info?.first_name, info?.last_name].map(s => s?.trim()).filter(Boolean).join(" ");
  if (full) return { name: full, nickname: false };
  if (info?.nickname?.trim()) return { name: info.nickname.trim(), nickname: true };
  return { name: info?.owner_name?.trim() || "", nickname: false };
}

// Company domains (.co.th) first, then the big free providers, then the rest by size.
const FIXED = ["gmail.com", "hotmail.com"];
const rank = d => d.endsWith(".co.th") ? 0 : FIXED.includes(d) ? 1 + FIXED.indexOf(d) : 9;

/**
 * machines: [{ id, hostname, info, lastScan, emails: [{ email, source, windowsUser }] }]
 * Returns [{ domain, rows: [{ email, id, hostname, name, nickname, department, jobTitle, sources, windowsUsers, lastScan }] }].
 * One row per (email, machine); entries without a real address (e.g. "PC\\user" profile names) are skipped.
 */
export function groupEmails(machines) {
  const rows = new Map();
  for (const m of machines) for (const e of m.emails || []) {
    const email = String(e?.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) continue;
    const key = email + "|" + m.id;
    if (!rows.has(key)) {
      const o = ownerName(m.info);
      rows.set(key, { email, domain: email.split("@")[1], id: m.id, hostname: m.hostname, name: o.name, nickname: o.nickname,
        department: m.info?.department?.trim() || "", jobTitle: m.info?.job_title?.trim() || "",
        sources: new Set(), windowsUsers: new Set(), lastScan: m.lastScan || null });
    }
    const r = rows.get(key);
    if (e.source) r.sources.add(e.source);
    if (e.windowsUser) r.windowsUsers.add(e.windowsUser);
  }
  const groups = new Map();
  for (const r of rows.values()) {
    r.sources = [...r.sources]; r.windowsUsers = [...r.windowsUsers];
    if (!groups.has(r.domain)) groups.set(r.domain, []);
    groups.get(r.domain).push(r);
  }
  const by = (...keys) => (a, b) => { for (const k of keys) { const c = String(a[k]).localeCompare(String(b[k]), "th"); if (c) return c; } return 0; };
  return [...groups].map(([domain, rows]) => ({ domain, rows: rows.sort(by("department", "name", "email", "hostname")) }))
    .sort((a, b) => rank(a.domain) - rank(b.domain) || b.rows.length - a.rows.length || a.domain.localeCompare(b.domain));
}

/** Per-group counts for the summary: distinct emails, machines, departments. */
export function groupStats(g) {
  return {
    emails: new Set(g.rows.map(r => r.email)).size,
    machines: new Set(g.rows.map(r => r.id)).size,
    departments: new Set(g.rows.map(r => r.department || "-")).size,
  };
}
