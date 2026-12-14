// Check-up appointments page: settings (kept in the admin's user metadata), the schedule and the
// list of visits. Split out of app.js; the print slip itself is built by print-pages.js.
export function createCheckupPage(deps) {
  const {
    $, CHECKUP_DEFAULTS, badge, buildSchedule, client, h, machines, state, thaiDate, thaiShortDate,
    thaiTime, toast, printCheckup,
  } = deps;

// ---- check-up appointments: due = last ITAssetChecker scan + cycle, printed as a PDF ----------
// Settings are kept in the admin's Supabase account (auth user_metadata.checkup), so every browser
// that logs in with that account sees the same values. No table or schema change needed.
// shortcut: one shared set per login account; if several admins ever need their own, move it to a table.
let checkupStore = {};
const checkupSettings = () => ({ ...CHECKUP_DEFAULTS, ...checkupStore });
async function loadCheckupSettings() {
  const { data, error } = await client.auth.getUser(); // fresh from the server, not this browser's cached session
  if (error) { toast("โหลดค่าตั้งนัดตรวจเช็คไม่สำเร็จ ใช้ค่าเริ่มต้นไปก่อน", "bad"); return; }
  checkupStore = data.user?.user_metadata?.checkup || {};
  fillCheckupForm();
}
let checkupSaveTimer = 0;
let checkupNotified = false;
function checkupSchedule(list) {
  return buildSchedule(list.map(m => ({ id: m.id, hostname: m.hostname, owner: m.info?.owner_name || "", lastScan: m.pc?.last_seen || null })), checkupSettings());
}
function renderCheckup(list) {
  const { due, visits } = checkupSchedule(list);
  const overdue = due.filter(m => m.status === "overdue").length;
  const count = $("#checkupCount");
  count.textContent = due.length;
  count.classList.toggle("count-off", !due.length);
  count.style.background = overdue ? "rgba(239, 68, 68, 0.35)" : "";
  if (!checkupNotified && due.length) {
    checkupNotified = true;
    toast(`ถึงกำหนดตรวจเช็ค ${due.length} เครื่อง` + (overdue ? ` (เลยกำหนดแล้ว ${overdue})` : "") + " · ดูที่หน้า นัดตรวจเช็ค", overdue ? "bad" : "");
  }
  if (state.page !== "checkup") return;
  $("#checkupSummary").textContent = due.length
    ? `เลยกำหนด/ยังไม่เคยสแกน ${overdue} เครื่อง · ใกล้ถึงกำหนด ${due.length - overdue} เครื่อง · ${visits.length} วันนัด`
    : "";
  $("#checkupEmpty").classList.toggle("hidden", visits.length > 0);
  $("#checkupList").replaceChildren(...visits.map(v => h("section", { class: "usb-machine glass " + (v.items.some(m => m.status === "overdue") ? "is-overdue" : "is-soon") },
    h("div", { class: "checkup-day" },
      h("h3", null, thaiDate(v.date)),
      h("span", { class: "muted" }, `${v.items.length} เครื่อง · ${thaiTime(v.items[0].at)} – ${thaiTime(v.items.at(-1).at)}`),
      h("button", { class: "btn small", type: "button", on: { click: () => printCheckup([v]) } }, "พิมพ์ / PDF วันนี้")),
    h("div", { class: "table-wrap" }, h("table", null,
      h("thead", null, h("tr", null, ...["เวลา", "เจ้าของเครื่อง", "ชื่อเครื่อง", "ซีเรียล", "สแกนล่าสุด", "ครบกำหนด", "สถานะ"].map(t => h("th", null, t)))),
      h("tbody", null, ...v.items.map(m => h("tr", null,
        h("td", null, thaiTime(m.at)),
        h("td", null, m.owner || "ยังไม่ระบุเจ้าของ"),
        h("td", null, m.hostname),
        h("td", { class: "mono" }, m.id),
        h("td", null, m.lastScan ? thaiShortDate(new Date(m.lastScan)) : "ยังไม่เคยสแกน"),
        h("td", null, thaiShortDate(m.dueAt)),
        h("td", null, m.status === "overdue" ? badge("เลยกำหนด", "bad") : badge("ใกล้ถึง", "warn"))))))))));
}
function fillCheckupForm() {
  const s = checkupSettings(), form = $("#checkupSettings");
  for (const [k, v] of Object.entries(s)) if (form.elements[k]) form.elements[k].value = v;
}
function saveCheckupForm() {
  const form = $("#checkupSettings");
  if (!form.checkValidity()) return; // keep the last good settings while a field is half-typed
  const s = {};
  for (const k of Object.keys(CHECKUP_DEFAULTS)) s[k] = form.elements[k].type === "number" ? Number(form.elements[k].value) : form.elements[k].value;
  checkupStore = s;
  renderCheckup(machines());
  clearTimeout(checkupSaveTimer);
  checkupSaveTimer = setTimeout(async () => { // one save per pause in typing
    const { error } = await client.auth.updateUser({ data: { checkup: s } });
    toast(error ? "บันทึกค่าตั้งนัดตรวจเช็คไม่สำเร็จ: " + error.message : "บันทึกค่าตั้งนัดตรวจเช็คแล้ว", error ? "bad" : "ok");
  }, 800);
}

  // Signing out drops the cached settings and the "already told you" flag.
  function reset() { checkupStore = {}; checkupNotified = false; clearTimeout(checkupSaveTimer); }

  return { checkupSettings, loadCheckupSettings, checkupSchedule, renderCheckup, fillCheckupForm, saveCheckupForm, reset };
}
