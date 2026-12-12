// Change history between two decrypted inventory snapshots: pure logic, no DOM, tested by test/test-history.mjs.

const norm = s => String(s ?? "").trim();
const diskKey = d => norm(d.driveLetter) || norm(d.label);
const swKey = s => `${norm(s.name).toLowerCase()}|${norm(s.version)}`;

/**
 * a, b = `inv.data` of the older and newer snapshot. Returns a list of plain-language change lines,
 * empty if nothing tracked changed. Only RAM, disks and installed software are compared.
 */
export function diffSnapshots(a, b) {
  const out = [];
  const hwA = a?.hardware || {}, hwB = b?.hardware || {};
  if (norm(hwA.totalRAM) && norm(hwB.totalRAM) && norm(hwA.totalRAM) !== norm(hwB.totalRAM))
    out.push({ key: "ram", text: `RAM เปลี่ยนจาก ${hwA.totalRAM} เป็น ${hwB.totalRAM}` });

  const disksA = new Map((a?.disks || []).map(d => [diskKey(d), d]));
  const disksB = new Map((b?.disks || []).map(d => [diskKey(d), d]));
  for (const [key, d] of disksB) if (!disksA.has(key) && key) out.push({ key: "disk", text: `พบดิสก์ใหม่ ${key} (${d.totalGB ?? "?"} GB)` });
  for (const [key, d] of disksA) if (!disksB.has(key) && key) out.push({ key: "disk", text: `ดิสก์ ${key} (${d.totalGB ?? "?"} GB) หายไป` });
  for (const [key, dA] of disksA) {
    const dB = disksB.get(key);
    if (!dB || !key) continue;
    const gA = Math.round(dA.totalGB ?? 0), gB = Math.round(dB.totalGB ?? 0);
    if (gA && gB && Math.abs(gA - gB) >= 5) out.push({ key: "disk", text: `ดิสก์ ${key} ขนาดเปลี่ยนจาก ${gA} GB เป็น ${gB} GB` });
  }

  const swA = new Map((a?.installedSoftware || []).map(s => [swKey(s), s]));
  const swB = new Map((b?.installedSoftware || []).map(s => [swKey(s), s]));
  const added = [...swB.values()].filter(s => !swA.has(swKey(s)));
  const removed = [...swA.values()].filter(s => !swB.has(swKey(s)));
  if (added.length) out.push({ key: "software", text: `ลงโปรแกรมใหม่ ${added.length} รายการ: ${added.slice(0, 5).map(s => s.name).join(", ")}${added.length > 5 ? "…" : ""}` });
  if (removed.length) out.push({ key: "software", text: `ถอดโปรแกรม ${removed.length} รายการ: ${removed.slice(0, 5).map(s => s.name).join(", ")}${removed.length > 5 ? "…" : ""}` });
  return out;
}

/** snapshots: [{ at, data }] oldest first (data = decrypted `inv.data`, or null if it failed to decrypt). Newest pair first. */
export function buildTimeline(snapshots) {
  const ok = snapshots.filter(s => s.data);
  const out = [];
  for (let i = ok.length - 1; i > 0; i--) out.push({ from: ok[i - 1].at, to: ok[i].at, changes: diffSnapshots(ok[i - 1].data, ok[i].data) });
  return out;
}

/** rows: machine_info_history rows, oldest first: [{ owner_name, department, updated_at, updated_by }]. Newest change first. */
export function ownerTimeline(rows, currentOwner) {
  const all = [...rows, { owner_name: currentOwner?.owner_name, department: currentOwner?.department, updated_at: currentOwner?.updated_at, updated_by: currentOwner?.updated_by }];
  const out = [];
  for (let i = all.length - 1; i > 0; i--) {
    const from = all[i - 1], to = all[i];
    if (norm(from.owner_name) === norm(to.owner_name) && norm(from.department) === norm(to.department)) continue;
    out.push({ at: to.updated_at, by: to.updated_by, from: { owner: from.owner_name || "", department: from.department || "" }, to: { owner: to.owner_name || "", department: to.department || "" } });
  }
  return out;
}
