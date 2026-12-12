// Licence & Windows-support report: pure logic, no DOM, tested by test/test-licenses.mjs.
// Reads decrypted ITAssetChecker inventories (`inv.data`).

// shortcut: Windows 11 cut-off is hard-coded (24H2 = build 26100 is the oldest still serviced, as of 2026-11), update when 24H2 ends.
const WIN11_MIN_BUILD = 26100;
const OLD_WINDOWS = /windows\s*(xp|vista|7|8(\.1)?)\b|server\s*(2003|2008|2012)/i;

/** hw = data.hardware. Returns { sev, label } or null when supported / unknown. */
export function windowsSupport(hw) {
  const caption = String(hw?.osCaption || "");
  if (!caption) return null;
  if (OLD_WINDOWS.test(caption)) return { sev: "bad", label: `${caption.replace(/^Microsoft\s+/i, "")} หมดซัพพอร์ตแล้ว` };
  if (/windows\s*10\b/i.test(caption) && !/ltsc|ltsb/i.test(caption)) return { sev: "bad", label: "Windows 10 หมดซัพพอร์ตแล้ว (14 ต.ค. 2568) ควรอัปเกรดเป็น Windows 11" };
  if (/windows\s*11\b/i.test(caption)) {
    const build = Number(/(\d{5})/.exec(String(hw.osBuild || hw.osVersion || ""))?.[1]);
    if (build && build < WIN11_MIN_BUILD) return { sev: "warn", label: `Windows 11 รุ่นเก่า (build ${build}) หมดซัพพอร์ต ควรอัปเดตเป็น 24H2 ขึ้นไป` };
  }
  return null;
}

// Trial/Grace Office is not flagged: ITAssetChecker has no expiry date, and Microsoft 365 always reads as "Grace".
const NO_LICENSE = /no\s*licen[sc]e|unlicensed|ไม่มีลิขสิทธิ์/i;

/** data = `inv.data`. Returns [{ key: "windows"|"license", sev, label }], worst first. */
export function licenseIssues(data) {
  if (!data) return [];
  const out = [];
  const win = windowsSupport(data.hardware);
  if (win) out.push({ key: "windows", ...win });
  const seen = new Set();
  for (const l of data.licenses || []) {
    const name = l.humanReadableName || l.productName || "ไม่ทราบชื่อ";
    if (!NO_LICENSE.test(l.licenseStatus || "") && !NO_LICENSE.test(l.licenseCategory || "")) continue;
    // ITAssetChecker adds a placeholder row when it finds no Office licence at all; only meaningful if Office is installed.
    if (l.productName === "Office" && !l.partialProductKey && !(data.installedSoftware || []).some(a => /microsoft (office|365)/i.test(a.name))) continue;
    const label = `${name}: ไม่มีลิขสิทธิ์`;
    if (!seen.has(label)) { seen.add(label); out.push({ key: "license", sev: "bad", label }); }
  }
  return out.sort((a, b) => (a.sev === "bad" ? 0 : 1) - (b.sev === "bad" ? 0 : 1));
}

export const appKey = name => String(name || "").trim().toLowerCase();

/**
 * machines: [{ id, hostname, owner, data }]; confirmed: Map "machineId|appKey" -> true (has licence) / false (no licence).
 * Apps flagged RequiresLicenseVerification, grouped by name. Each machine gets status "licensed" | "unlicensed" | "unchecked";
 * `open` = machines not confirmed licensed. Apps with open machines first, most open first.
 */
export function appsToVerify(machines, confirmed = new Map()) {
  const apps = new Map();
  for (const m of machines) for (const a of m.data?.installedSoftware || []) {
    if (!a.requiresLicenseVerification || !a.name) continue;
    const key = appKey(a.name);
    if (!apps.has(key)) apps.set(key, { key, name: a.name.trim(), publisher: a.publisher || "", machines: new Map() });
    const c = confirmed.get(`${m.id}|${key}`);
    apps.get(key).machines.set(m.id, { id: m.id, hostname: m.hostname, owner: m.owner || "", status: c === true ? "licensed" : c === false ? "unlicensed" : "unchecked" });
  }
  return [...apps.values()].map(a => {
    const list = [...a.machines.values()].sort((x, y) => x.hostname.localeCompare(y.hostname, "th"));
    return { ...a, machines: list, open: list.filter(x => x.status !== "licensed") };
  }).sort((a, b) => b.open.length - a.open.length || a.name.localeCompare(b.name, "th"));
}
