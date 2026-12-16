// Admin-rights findings for one machine: pure logic, no DOM, tested by test/test-admin-status.mjs.
// Reads `inv.data` (localUsers + security) and returns the same { key, sev, label } items as health.js.
const yes = v => v === true || /^yes$/i.test(String(v));
const lower = s => String(s ?? "").trim().toLowerCase();

/**
 * data: `inv.data`. approved: names of the admin accounts IT allows (case-insensitive). Empty list = the
 * "not on the approved list" check is skipped. Returns [] when there is no user data at all.
 */
export function adminIssues(data, approved = []) {
  const users = data?.localUsers;
  if (!Array.isArray(users) || !users.length) return [];
  const ok = new Set(approved.map(lower));
  const sec = data.security || {};
  const out = [];
  const add = (key, sev, label) => out.push({ key, sev, label });

  const builtin = u => lower(u.name) === "administrator";
  const admins = users.filter(u => u.enabled && u.isAdmin);
  const names = list => list.map(u => u.name).join(", ");

  if (!admins.length) add("admin-none", "bad", "ไม่มีบัญชี admin ที่เปิดใช้งานเลย");
  else if (ok.size ? !admins.some(u => ok.has(lower(u.name))) : yes(sec.currentUserIsAdmin) && admins.every(u => yes(u.isCurrentUser)))
    add("admin-daily", "bad", "ไม่มีบัญชี admin แยก ผู้ใช้ประจำเป็น admin เอง");

  if (ok.size) {
    const extra = admins.filter(u => !ok.has(lower(u.name)) && !builtin(u));
    if (extra.length) add("admin-extra", "bad", `admin นอกรายการอนุมัติ: ${names(extra)}`);
  }

  // passwordRequired=false only means Windows would ALLOW a blank password (common default, even on accounts that have one).
  // Flag only when the password was also never set; a removed password cannot be seen from this data.
  const neverSet = u => !String(u.passwordLastSet ?? "").trim() || /^unknown$/i.test(String(u.passwordLastSet));
  const noPwd = admins.filter(u => u.passwordRequired === false && neverSet(u));
  if (noPwd.length) add("admin-nopwd", "bad", `admin ยังไม่เคยตั้งรหัสผ่าน: ${names(noPwd)}`);

  const bi = users.find(u => builtin(u) && u.enabled);
  if (bi) add("admin-builtin", "warn", "built-in Administrator เปิดอยู่");

  if (/disabled/i.test(String(sec.uacEnableLua))) add("uac-off", "bad", "UAC ปิด (EnableLUA = 0) ไม่มี prompt ยืนยันรหัส");
  else if (/ElevateWithoutPrompt/i.test(String(sec.uacAdminPrompt)))
    add("uac-noprompt", yes(sec.currentUserIsAdmin) ? "bad" : "warn", yes(sec.currentUserIsAdmin)
      ? "ผู้ใช้ประจำเป็น admin และ UAC ยกสิทธิ์โดยไม่ถามรหัส"
      : "บัญชี admin ยกสิทธิ์โดยไม่ถาม (ผู้ใช้ทั่วไปยังถูกถามรหัสตามปกติ)");

  return out;
}
