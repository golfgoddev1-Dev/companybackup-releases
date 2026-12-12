// Licence / Windows support page: what each machine is missing, and the per-app check list.
// Split out of app.js. licenseData() is also used by the PDF report.
export function createLicensesPage(deps) {
  const {
    $, appsToVerify, badge, client, h, licenseIssues, machines, openDrawer, searchText, showBanner, state, toast,
  } = deps;

// ---- licences & Windows support (from the decrypted ITAssetChecker scan) ----------------------
const LIC_STATUS = { licensed: ["มีลิขสิทธิ์", "ok"], unlicensed: ["ไม่มีลิขสิทธิ์", "bad"], unchecked: ["ยังไม่ตรวจ", "warn"] };
async function fetchLicenses() {
  const { data, error } = await client.from("software_licenses").select("machine_id,app_key,licensed");
  state.swLicReady = !error;
  state.swLic = new Map((data || []).map(r => [`${r.machine_id}|${r.app_key}`, r.licensed]));
}
// licensed: true / false, or null to clear back to "not checked".
async function saveLicense(machineId, app, licensed) {
  const q = licensed === null
    ? client.from("software_licenses").delete().eq("machine_id", machineId).eq("app_key", app.key)
    : client.from("software_licenses").upsert({ machine_id: machineId, app_key: app.key, app_name: app.name, licensed }, { onConflict: "machine_id,app_key" });
  const { error } = await q;
  if (error) { toast("บันทึกไม่สำเร็จ: " + error.message, "bad"); return; }
  if (licensed === null) state.swLic.delete(`${machineId}|${app.key}`); else state.swLic.set(`${machineId}|${app.key}`, licensed);
  renderLicenses(machines());
}
function licenseData(list) {
  const scanned = list.filter(m => m.inv?.data);
  const rows = scanned.map(m => ({ m, issues: licenseIssues(m.inv.data) })).filter(r => r.issues.length)
    .sort((a, b) => b.issues.filter(i => i.sev === "bad").length - a.issues.filter(i => i.sev === "bad").length || a.m.hostname.localeCompare(b.m.hostname, "th"));
  const apps = appsToVerify(scanned.map(m => ({ id: m.id, hostname: m.hostname, owner: m.info?.owner_name, data: m.inv.data })), state.swLic);
  return { scanned, rows, apps };
}
function renderLicenses(list) {
  if (state.page !== "licenses") return;
  const q = state.query.trim().toLowerCase();
  const d = licenseData(list);
  const rows = d.rows.filter(r => !q || searchText(r.m).includes(q));
  const apps = d.apps.filter(a => a.open.length || state.openApp === a.key)
    .filter(a => !q || a.name.toLowerCase().includes(q) || a.machines.some(m => m.hostname.toLowerCase().includes(q)));
  const eol = rows.filter(r => r.issues.some(i => i.key === "windows")).length;
  $("#licensesSummary").textContent = `${rows.length} เครื่องมีปัญหา · Windows หมดซัพพอร์ต ${eol} เครื่อง · โปรแกรมที่ยังต้องตรวจลิขสิทธิ์ ${d.apps.filter(a => a.open.length).length} รายการ` +
    (list.length > d.scanned.length ? ` · ยังไม่มีข้อมูล/ยังล็อค ${list.length - d.scanned.length} เครื่อง` : "");
  if (!state.swLicReady) showBanner("ยังไม่ได้สร้างตาราง software_licenses (รัน supabase/schema.sql ใหม่) — ปุ่มยืนยันลิขสิทธิ์จะยังบันทึกไม่ได้", "warn");
  const empty = $("#licensesEmpty");
  empty.textContent = !state.key ? "ข้อมูลเครื่องยังล็อคอยู่ กดปุ่มปลดล็อคด้านบนก่อน จึงจะเห็นรายงาน" : "ไม่พบปัญหาลิขสิทธิ์หรือ Windows หมดซัพพอร์ต";
  empty.classList.toggle("hidden", rows.length > 0 || apps.length > 0);
  const head = (title, sub) => h("div", { class: "checkup-day" }, h("h3", null, title), h("span", { class: "muted" }, sub));
  const tbl = (cols, body) => h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, ...cols.map(t => h("th", null, t)))), h("tbody", null, ...body)));
  const btn = (text, onClick, cls = "ghost") => h("button", { class: `btn ${cls} small`, type: "button", on: { click: onClick } }, text);
  const appSection = a => {
    const open = state.openApp === a.key;
    const licensed = a.machines.length - a.open.length;
    const shown = state.showLicensed ? a.machines : a.open;
    return h("section", { class: "usb-machine glass" },
      h("button", { class: "checkup-day", type: "button", "aria-expanded": String(open),
        style: { width: "100%", textAlign: "left", background: "none", border: "0", color: "inherit", cursor: "pointer" },
        on: { click: () => { state.openApp = open ? null : a.key; renderLicenses(machines()); } } },
        h("h3", null, (open ? "▾ " : "▸ ") + a.name),
        h("span", { class: "muted" }, `${a.publisher || "-"} · ยังต้องตรวจ ${a.open.length} จาก ${a.machines.length} เครื่อง` + (licensed ? ` · ยืนยันมีลิขสิทธิ์แล้ว ${licensed}` : ""))),
      open ? h("div", null,
        licensed ? h("label", { class: "muted" },
          h("input", { type: "checkbox", checked: state.showLicensed, on: { change: e => { state.showLicensed = e.target.checked; renderLicenses(machines()); } } }),
          ` แสดงเครื่องที่ยืนยันมีลิขสิทธิ์แล้ว (${licensed})`) : null,
        tbl(["ชื่อเครื่อง", "เจ้าของ", "สถานะ", "ยืนยัน"], shown.map(m => h("tr", null,
          h("td", null, btn(m.hostname, () => openDrawer(m.id))), h("td", null, m.owner || "-"),
          h("td", null, badge(...LIC_STATUS[m.status])),
          h("td", null, h("div", { class: "pills" },
            m.status !== "licensed" ? btn("มีลิขสิทธิ์", () => saveLicense(m.id, a, true), "primary") : null,
            m.status !== "unlicensed" ? btn("ไม่มีลิขสิทธิ์", () => saveLicense(m.id, a, false)) : null,
            m.status !== "unchecked" ? btn("ล้าง", () => saveLicense(m.id, a, null)) : null)))))) : null);
  };
  $("#licensesList").replaceChildren(
    ...(rows.length ? [h("section", { class: "usb-machine glass" }, head("เครื่องที่มีปัญหา", `${rows.length} เครื่อง`),
      tbl(["ชื่อเครื่อง", "เจ้าของ", "ปัญหา"], rows.map(r => h("tr", null, h("td", null, r.m.hostname), h("td", null, r.m.info?.owner_name || "-"),
        h("td", null, h("div", { class: "pills" }, r.issues.map(i => badge(i.label, i.sev))))))))] : []),
    ...(apps.length ? [h("h3", null, "โปรแกรมที่ต้องตรวจลิขสิทธิ์ (กดชื่อโปรแกรมเพื่อดูเครื่องและยืนยัน)"), ...apps.map(appSection)] : []));
}

  return { LIC_STATUS, fetchLicenses, saveLicense, licenseData, renderLicenses };
}
